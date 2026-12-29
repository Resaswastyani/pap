// Info Harga Bahan Baku (menu Produksi): harga penawaran biji plastik HD / PP / PE per supplier, dicatat per tanggal.
// Berbeda dari Harga Bahan (Purchasing) yang berisi harga beli dari PO Accurate.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { fail, int, str } from '@/lib/api'
import type { ActivityChange } from '@/lib/activity-types'
import { db } from '@/lib/db'
import type { UserProfile } from '@/lib/users'

const MENU = 'info-harga-bahan'
export const RESINS = ['hd', 'pp', 'pe'] as const
export type Resin = (typeof RESINS)[number]
type Prices = Record<Resin, number | null>
export type ResinRow = { supplier: string; harga: Prices; selisih: Prices; keterangan: string | null }
export type ResinUpdate = {
  id: number; tanggal: string; catatan: string | null; rows: ResinRow[]
  created_at: string; updated_at: string; created_by_name: string | null; updated_by_name: string | null
}
type Row = RowDataPacket & Record<string, unknown>
type InputRow = { supplier: string; harga: Prices; keterangan: string | null }

export function requireResinPrices(user: UserProfile) {
  if (!user.menus.includes(MENU)) fail(403, 'Anda tidak punya akses ke menu Info Harga Bahan Baku.')
}
// Semua user boleh melihat; tambah / ubah / hapus hanya PPIC, Purchasing, Admin & Super Admin
const isWriter = (user: UserProfile) => user.role.isAdmin || user.role.isSuperAdmin || ['ppic', 'purchasing'].includes(user.division.code)
export function requireResinWriter(user: UserProfile) {
  requireResinPrices(user)
  if (!isWriter(user)) fail(403, 'Info harga hanya bisa ditambah atau diubah PPIC, Purchasing, Admin, dan Super Admin.')
}
// Tombol juga mengikuti matriks aksi per role (Manajemen Role); penegakan matriksnya di handle()
export const resinCan = (user: UserProfile) => {
  const allow = (action: string) => user.role.isSuperAdmin || (isWriter(user) && !user.denied.includes(`${MENU}:${action}`))
  return { create: allow('create'), update: allow('update'), delete: allow('delete') }
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const text = (v: unknown) => (v ? String(v) : null)
const each = (value: (resin: Resin) => number | null): Prices => ({ hd: value('hd'), pp: value('pp'), pe: value('pe') })

// Semua info harga, terbaru dulu. Selisih = dibanding harga terakhir supplier itu sebelum tanggal tersebut.
export async function listResinPrices(): Promise<ResinUpdate[]> {
  const [[updates], [rows]] = await Promise.all([
    db.query<Row[]>(
      `SELECT u.id, DATE_FORMAT(u.tanggal, '%Y-%m-%d') AS tanggal, u.catatan, u.created_at, u.updated_at, c.name AS created_by_name, e.name AS updated_by_name
       FROM resin_price_updates u LEFT JOIN users c ON c.id = u.created_by LEFT JOIN users e ON e.id = u.updated_by ORDER BY u.tanggal`,
    ),
    db.query<Row[]>('SELECT * FROM resin_price_rows ORDER BY update_id, urutan, id'),
  ])
  const byUpdate = new Map<number, Row[]>()
  for (const r of rows) byUpdate.set(Number(r.update_id), [...(byUpdate.get(Number(r.update_id)) ?? []), r])
  const last = new Map<string, number>()
  const items = updates.map((u) => ({
    id: Number(u.id), tanggal: String(u.tanggal), catatan: text(u.catatan), created_at: String(u.created_at), updated_at: String(u.updated_at),
    created_by_name: text(u.created_by_name), updated_by_name: text(u.updated_by_name),
    rows: (byUpdate.get(Number(u.id)) ?? []).map((r) => {
      const supplier = String(r.supplier)
      const harga = each((resin) => num(r[resin]))
      const selisih = each((resin) => {
        const price = harga[resin]
        if (price === null) return null
        const key = `${supplier.toLowerCase()}:${resin}`
        const before = last.get(key)
        last.set(key, price)
        return before === undefined ? num(r[`${resin}_awal`]) : price - before
      })
      return { supplier, harga, selisih, keterangan: text(r.keterangan) }
    }),
  }))
  return items.reverse()
}

export async function loadResinPrice(id: number) {
  return (await listResinPrices()).find((u) => u.id === id) ?? fail(404, 'Info harga tidak ditemukan.')
}

const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
function readDate(value: unknown) {
  const tanggal = str(value, 10)
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? new Date(`${tanggal}T00:00:00Z`) : null
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== tanggal) fail(400, 'Tanggal tidak valid.')
  if (tanggal > todayWib()) fail(400, 'Tanggal tidak boleh melewati hari ini.')
  return tanggal
}
function readRow(raw: Record<string, unknown>): InputRow {
  const supplier = str(raw.supplier, 80) || fail(400, 'Isi nama supplier di setiap baris.')
  const harga = each((resin) => {
    const value = (raw.harga as Record<string, unknown> | undefined)?.[resin]
    if (value === null || value === undefined || value === '') return null
    const price = int(value)
    return price !== null && price >= 1000 && price <= 1_000_000 ? price : fail(400, `Harga ${resin.toUpperCase()} ${supplier} tidak wajar. Isi rupiah per kg, mis. 26000.`)
  })
  if (RESINS.every((resin) => harga[resin] === null)) fail(400, `Isi minimal satu harga untuk ${supplier}.`)
  return { supplier, harga, keterangan: str(raw.keterangan, 255) || null }
}
export function readResinInput(body: Record<string, unknown>) {
  const raw = Array.isArray(body.rows) ? body.rows : []
  if (!raw.length || raw.length > 30) fail(400, 'Isi 1 sampai 30 supplier.')
  const rows = raw.map((r) => readRow((r ?? {}) as Record<string, unknown>))
  if (new Set(rows.map((r) => r.supplier.toLowerCase())).size !== rows.length) fail(400, 'Ada supplier yang diisi dua kali.')
  return { tanggal: readDate(body.tanggal), catatan: str(body.catatan, 500) || null, rows }
}
export type ResinInput = ReturnType<typeof readResinInput>

async function insertRows(conn: PoolConnection, id: number, rows: InputRow[], previous: Row[]) {
  // Selisih awal ikut dipertahankan selama harga supplier itu tidak diubah
  const old = new Map(previous.map((r) => [String(r.supplier).toLowerCase(), r]))
  const values = rows.map((r, i) => {
    const before = old.get(r.supplier.toLowerCase())
    const awal = RESINS.map((resin) => (before && num(before[resin]) === r.harga[resin] ? num(before[`${resin}_awal`]) : null))
    return [id, i, r.supplier, ...RESINS.map((resin) => r.harga[resin]), ...awal, r.keterangan]
  })
  await conn.query('INSERT INTO resin_price_rows (update_id, urutan, supplier, hd, pp, pe, hd_awal, pp_awal, pe_awal, keterangan) VALUES ?', [values])
}

// id null = tambah. Satu tanggal hanya punya satu info harga.
export async function saveResinPrice(id: number | null, v: ResinInput, userId: number) {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()
    const [[same]] = await conn.query<Row[]>('SELECT id FROM resin_price_updates WHERE tanggal = ? AND id <> ?', [v.tanggal, id ?? 0])
    if (same) fail(409, 'Info harga untuk tanggal itu sudah ada. Buka data tersebut lalu klik Ubah.')
    let previous: Row[] = []
    let target = id
    if (target === null) {
      const [res] = await conn.query('INSERT INTO resin_price_updates (tanggal, catatan, created_by) VALUES (?, ?, ?)', [v.tanggal, v.catatan, userId])
      target = (res as { insertId: number }).insertId
    } else {
      await conn.query('UPDATE resin_price_updates SET tanggal = ?, catatan = ?, updated_by = ?, updated_at = NOW() WHERE id = ?', [v.tanggal, v.catatan, userId, target])
      ;[previous] = await conn.query<Row[]>('SELECT * FROM resin_price_rows WHERE update_id = ? FOR UPDATE', [target])
      await conn.query('DELETE FROM resin_price_rows WHERE update_id = ?', [target])
    }
    await insertRows(conn, target, v.rows, previous)
    await conn.commit()
    return target
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
}

const rupiah = (v: number | null | undefined) => (v === null || v === undefined ? null : `Rp ${v.toLocaleString('id-ID')}`)
// Perubahan per sel (supplier + jenis) untuk log aktivitas
export function resinChanges(before: ResinUpdate, after: ResinInput): ActivityChange[] {
  const changes: ActivityChange[] = []
  const add = (field: string, from: string | null, to: string | null) => { if (from !== to) changes.push({ field, from, to }) }
  add('Tanggal', before.tanggal, after.tanggal)
  add('Catatan', before.catatan, after.catatan)
  const suppliers = new Map([...before.rows, ...after.rows].map((r) => [r.supplier.toLowerCase(), r.supplier]))
  for (const [key, supplier] of suppliers) {
    const old = before.rows.find((r) => r.supplier.toLowerCase() === key)
    const now = after.rows.find((r) => r.supplier.toLowerCase() === key)
    for (const resin of RESINS) add(`${supplier} ${resin.toUpperCase()}`, rupiah(old?.harga[resin]), rupiah(now?.harga[resin]))
    add(`${supplier} keterangan`, old?.keterangan ?? null, now?.keterangan ?? null)
  }
  return changes
}
