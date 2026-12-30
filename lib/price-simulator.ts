// Simulator Kalkulator Harga Jual: acuan (Super Admin), harga biji dari Info Harga Bahan Baku, simulasi & persetujuan Direksi
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import type { ActivityChange } from '@/lib/activity-types'
import { fail, int, str } from '@/lib/api'
import { db } from '@/lib/db'
import { prospectScope } from '@/lib/marketing'
import { notify } from '@/lib/notifications'
import { BAHAN, CETAK, denganPpn, formatIndeks, hitung, KHUSUS, type Acuan, type Bahan, type HargaBiji, type Isian, type Khusus, type SimStatus } from '@/lib/price-simulator-calc'
import { pushToUsers } from '@/lib/push'
import { readTarget } from '@/lib/requests'
import type { UserProfile } from '@/lib/users'

const MENU = 'simulator-harga'
export const SIM_PAGE = 'Simulator Kalkulator Harga Jual'
type Row = RowDataPacket & Record<string, unknown>
export type Simulasi = Isian & {
  id: number; nomor: string; bahan: Bahan; prospect_id: number | null; customer_id: number | null; nama_customer: string; nama_produk: string | null
  acuan: Acuan; khusus: Khusus; biji: HargaBiji; indeks_min: number; catatan: string | null; status: SimStatus; versi: number
  approval_note: string | null; approved_name: string | null; approved_at: string | null
  created_by: number | null; created_name: string | null; created_at: string; updated_at: string
}
export type SimData = {
  items: Simulasi[]; acuan: Record<Bahan, Acuan>; biji: Record<Bahan, HargaBiji | null>; suppliers: string[]; approvers: string[]
  can: { create: boolean; update: boolean; delete: boolean; acuan: boolean; approve: boolean; semua: boolean }
}

export function requireSimulator(user: UserProfile) {
  if (!user.menus.includes(MENU)) fail(403, 'Anda tidak punya akses ke menu Simulator Kalkulator Harga Jual.')
}
const isMarketing = (user: UserProfile) => user.role.isSuperAdmin || user.division.code.startsWith('marketing')
export function requireWriter(user: UserProfile) {
  requireSimulator(user)
  if (!isMarketing(user)) fail(403, 'Simulasi harga hanya diisi oleh Marketing.')
}
export function requireOwner(user: UserProfile, sim: Simulasi) {
  requireWriter(user)
  if (!user.role.isSuperAdmin && sim.created_by !== user.id) fail(403, 'Hanya pembuat simulasi atau Super Admin yang dapat mengubahnya.')
}

async function approvers() {
  const [rows] = await db.query<Row[]>('SELECT u.id, u.name FROM price_sim_approvers a JOIN users u ON u.id = a.user_id WHERE u.is_active = 1 ORDER BY u.name')
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name) }))
}
// Direksi yang ditunjuk, atau Super Admin
export const isApprover = async (user: UserProfile) => user.role.isSuperAdmin || (await approvers()).some((a) => a.id === user.id)

const toAcuan = (r: Row): Acuan => ({
  judul: String(r.judul), nama_order: String(r.nama_order), supplier: String(r.supplier), lebar: Number(r.lebar), tebal: Number(r.tebal), kec_blow: Number(r.kec_blow),
  per_warna: Number(r.per_warna), tinta_persen: Number(r.tinta_persen), gpf_polos: Number(r.gpf_polos), waste_persen: Number(r.waste_persen), jumlah_order: Number(r.jumlah_order),
})
async function loadAcuan() {
  const [rows] = await db.query<Row[]>('SELECT * FROM price_sim_settings')
  const find = (kode: Bahan) => toAcuan(rows.find((r) => r.kode === kode) ?? fail(500, 'Acuan kalkulator belum ada.'))
  return { hd: find('hd'), pe: find('pe'), pp: find('pp') }
}

// Harga biji selalu harga terakhir supplier acuan di Info Harga Bahan Baku, jadi ikut berubah begitu PPIC memperbaruinya
async function loadHargaBiji(acuan: Record<Bahan, Acuan>) {
  const [rows] = await db.query<Row[]>(
    `SELECT r.supplier, r.hd, r.pe, r.pp, DATE_FORMAT(u.tanggal, '%Y-%m-%d') AS tanggal
     FROM resin_price_rows r JOIN resin_price_updates u ON u.id = r.update_id ORDER BY u.tanggal DESC, r.urutan`,
  )
  const latest = (bahan: Bahan): HargaBiji | null => {
    const supplier = acuan[bahan].supplier.toLowerCase()
    const row = rows.find((r) => String(r.supplier).toLowerCase() === supplier && r[bahan] !== null)
    return row ? { harga: Number(row[bahan]), tanggal: String(row.tanggal), supplier: String(row.supplier) } : null
  }
  const suppliers = [...new Map(rows.map((r) => [String(r.supplier).toLowerCase(), String(r.supplier)])).values()]
  return { biji: { hd: latest('hd'), pe: latest('pe'), pp: latest('pp') }, suppliers }
}

const SELECT = `SELECT s.*, COALESCE(p.nama_usaha, c.name, s.nama_customer) AS nama_customer, ua.name AS approved_name, uc.name AS created_name
  FROM price_simulations s LEFT JOIN prospects p ON p.id = s.prospect_id LEFT JOIN customers c ON c.id = s.customer_id
  LEFT JOIN users ua ON ua.id = s.approved_by LEFT JOIN users uc ON uc.id = s.created_by`
const text = (v: unknown) => (v ? String(v) : null)
const id = (v: unknown) => (v ? Number(v) : null)
function toSimulasi(r: Row): Simulasi {
  const { biji, khusus = {}, ...acuan } = JSON.parse(String(r.acuan)) as Acuan & { biji: HargaBiji; khusus?: Khusus }
  const jumlah = r.jumlah_order === null ? acuan.jumlah_order : Number(r.jumlah_order)
  return {
    id: Number(r.id), nomor: `SHJ-${String(r.id).padStart(4, '0')}`, bahan: r.bahan as Bahan, prospect_id: id(r.prospect_id), customer_id: id(r.customer_id),
    nama_customer: String(r.nama_customer), nama_produk: text(r.nama_produk), lebar: Number(r.lebar), tebal: Number(r.tebal), jumlah_order: jumlah, include_ppn: !!r.include_ppn, harga: JSON.parse(String(r.harga)) as (number | null)[],
    acuan, khusus, biji, indeks_min: Number(r.indeks_min), catatan: text(r.catatan), status: r.status as SimStatus, versi: Number(r.versi),
    approval_note: text(r.approval_note), approved_name: text(r.approved_name), approved_at: text(r.approved_at),
    created_by: id(r.created_by), created_name: text(r.created_name), created_at: String(r.created_at), updated_at: String(r.updated_at),
  }
}
export async function loadSimulasi(value: unknown) {
  const [[row]] = await db.query<Row[]>(`${SELECT} WHERE s.id = ?`, [int(value) ?? 0])
  return row ? toSimulasi(row) : fail(404, 'Simulasi harga tidak ditemukan.')
}

// Nama customer di kalkulator: gabungan prospek dan customer. Prospek yang sudah terhubung ke customer cukup muncul sekali sebagai customer
export type NamaCustomer = { sumber: 'prospek' | 'customer'; id: number; nama: string; info: string }
export async function cariNamaCustomer(q: string, user: UserProfile): Promise<NamaCustomer[]> {
  const scope = prospectScope(user)
  const cari = `%${q}%`
  const [[prospek], [customer]] = await Promise.all([
    // aislop-ignore-next-line security/sql-injection -- scope.sql dari konstanta; semua nilai lewat parameter
    db.query<Row[]>(`SELECT p.id, p.nama_usaha AS nama, p.kota FROM prospects p WHERE ${scope.sql} AND p.customer_id IS NULL AND p.status <> 'gagal' AND p.nama_usaha LIKE ? ORDER BY p.nama_usaha LIKE ? DESC, p.nama_usaha LIMIT 20`, [...scope.params, cari, `${q}%`]),
    db.query<Row[]>('SELECT c.id, c.name AS nama, c.bill_city AS kota, c.customer_no FROM customers c WHERE c.suspended = 0 AND (c.name LIKE ? OR c.customer_no LIKE ?) ORDER BY c.name LIKE ? DESC, c.name LIMIT 30', [cari, cari, `${q}%`]),
  ])
  const daftar = (sumber: NamaCustomer['sumber'], label: string, rows: Row[]) =>
    rows.map((r) => ({ sumber, id: Number(r.id), nama: String(r.nama), info: [label, r.customer_no, r.kota].filter(Boolean).join(' · ') }))
  const awal = (n: NamaCustomer) => (n.nama.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1)
  return [...daftar('prospek', 'Prospek', prospek), ...daftar('customer', 'Customer', customer)].sort((a, b) => awal(a) - awal(b) || a.nama.localeCompare(b.nama, 'id'))
}

export async function loadSimData(user: UserProfile): Promise<SimData> {
  const acuan = await loadAcuan()
  const [[rows], harga, direksi] = await Promise.all([db.query<Row[]>(`${SELECT} ORDER BY s.status = 'menunggu' DESC, s.updated_at DESC, s.id DESC`), loadHargaBiji(acuan), approvers()])
  const allow = (action: string) => isMarketing(user) && (user.role.isSuperAdmin || !user.denied.includes(`${MENU}:${action}`))
  return {
    items: rows.map(toSimulasi), acuan, ...harga, approvers: direksi.map((a) => a.name),
    can: { create: allow('create'), update: allow('update'), delete: allow('delete'), acuan: user.role.isSuperAdmin, approve: user.role.isSuperAdmin || direksi.some((a) => a.id === user.id), semua: user.role.isSuperAdmin },
  }
}

function angka(value: unknown, label: string, min: number, max: number) {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim().replace(',', '.') || NaN)
  return Number.isFinite(n) && n >= min && n <= max ? n : fail(400, `${label} harus antara ${min.toLocaleString('id-ID')} dan ${max.toLocaleString('id-ID')}.`)
}
const bulat = (value: unknown, label: string, min: number, max: number) => Math.round(angka(value, label, min, max))

function readIsian(body: Record<string, unknown>): Isian {
  const raw = Array.isArray(body.harga) ? body.harga : []
  const ketik = CETAK.map((cetak, i) => (raw[i] === null || raw[i] === undefined || raw[i] === '' ? null : bulat(raw[i], `Harga ${cetak}`, 1000, 10_000_000)))
  // Halaman versi lama yang belum dimuat ulang masih bisa mengirim harga belum termasuk PPN
  const harga = body.include_ppn === true ? ketik.map((h) => (h === null ? null : Math.round(denganPpn(h)))) : ketik
  if (harga.every((h) => h === null)) fail(400, 'Isi minimal satu harga ke customer.')
  return {
    lebar: Math.round(angka(body.lebar, 'Lebar (cm)', 1, 500) * 100) / 100, tebal: Math.round(angka(body.tebal, 'Tebal (mm)', 0.005, 1) * 1e4) / 1e4,
    jumlah_order: bulat(body.jumlah_order, 'Jml order (kg)', 1, 100_000_000), include_ppn: false, harga,
  }
}

// Acuan khusus satu simulasi hanya dari Super Admin. Bila marketing mengubah simulasinya sendiri, nilai dari Super Admin tetap dipakai
// selama jenis bahannya sama.
function readKhusus(old: Simulasi | null, bahan: Bahan, awal: Acuan, value: unknown, user: UserProfile): Khusus {
  if (!user.role.isSuperAdmin) return old?.bahan === bahan ? old.khusus : {}
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const khusus: Khusus = {}
  for (const { key, label, min, max, rupiah } of KHUSUS) {
    if (raw[key] === undefined || raw[key] === null) continue
    const n = rupiah ? bulat(raw[key], label, min, max) : Math.round(angka(raw[key], label, min, max) * 100) / 100
    if (n !== awal[key]) khusus[key] = n
  }
  return khusus
}

// Dihitung ulang di server dengan acuan & harga biji terbaru. Setiap simpan menilai ulang: indeks < 1 selalu kembali menunggu Direksi.
export async function saveSimulasi(old: Simulasi | null, body: Record<string, unknown>, user: UserProfile) {
  const bahan = BAHAN.find((b) => b === body.bahan) ?? fail(400, 'Pilih jenis bahan.')
  const produk = str(body.nama_produk, 160) || fail(400, 'Isi nama produk.')
  const isian = readIsian(body)
  const target = await readTarget({ prospect_id: body.prospect_id, customer_id: body.customer_id }, user)
  const semua = await loadAcuan()
  const khusus = readKhusus(old, bahan, semua[bahan], body.khusus, user)
  const acuan = { ...semua[bahan], ...khusus }
  const biji = (await loadHargaBiji(semua)).biji[bahan] ?? fail(400, `Harga biji ${bahan.toUpperCase()} dari ${acuan.supplier} belum ada di Info Harga Bahan Baku.`)
  const hasil = hitung(acuan, biji.harga, isian, bahan)
  const status: SimStatus = hasil.perluPersetujuan ? 'menunggu' : 'aman'
  const [[nama]] = await db.query<Row[]>('SELECT COALESCE((SELECT nama_usaha FROM prospects WHERE id = ?), (SELECT name FROM customers WHERE id = ?)) AS nama', [target.prospectId, target.customerId])
  const values = [
    bahan, target.prospectId, target.customerId, String(nama.nama).slice(0, 200), produk, isian.lebar, isian.tebal, isian.jumlah_order, isian.include_ppn ? 1 : 0,
    JSON.stringify(isian.harga), JSON.stringify({ ...acuan, biji, khusus }), Math.min(hasil.indeksMin!, 99999), str(body.catatan, 500) || null, status,
  ]
  let simId = old?.id
  if (old) {
    await db.query(
      `UPDATE price_simulations SET bahan = ?, prospect_id = ?, customer_id = ?, nama_customer = ?, nama_produk = ?, lebar = ?, tebal = ?, jumlah_order = ?, include_ppn = ?, harga = ?, acuan = ?, indeks_min = ?, catatan = ?, status = ?,
       versi = versi + 1, approval_note = NULL, approved_by = NULL, approved_at = NULL, updated_by = ?, updated_at = NOW() WHERE id = ?`, [...values, user.id, old.id],
    )
  } else {
    const [res] = await db.query<ResultSetHeader>(
      `INSERT INTO price_simulations (bahan, prospect_id, customer_id, nama_customer, nama_produk, lebar, tebal, jumlah_order, include_ppn, harga, acuan, indeks_min, catatan, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...values, user.id],
    )
    simId = res.insertId
  }
  const sim = await loadSimulasi(simId)
  if (status === 'menunggu') {
    const direksi = (await approvers()).map((a) => a.id).filter((a) => a !== user.id)
    await kirim(direksi, sim, `Persetujuan harga jual: ${sim.nama_customer}`, `Indeks profit ${formatIndeks(sim.indeks_min)} (di bawah 1) · dari ${user.name}`)
  }
  return sim
}

async function kirim(users: number[], sim: Simulasi, title: string, body: string) {
  await pushToUsers(await notify(users, { type: 'quotation', title, body: [sim.nomor, sim.nama_produk, body].filter(Boolean).join(' · '), page: SIM_PAGE, pageId: sim.id, refKey: `simharga:${sim.id}:${sim.versi}:${sim.status}` }))
}

// versi: mencegah Direksi menyetujui harga yang baru saja diubah marketing
export async function putuskan(sim: Simulasi, setuju: boolean, catatan: string | null, versi: number | null, user: UserProfile) {
  const status: SimStatus = setuju ? 'disetujui' : 'ditolak'
  const [res] = await db.query<ResultSetHeader>(
    "UPDATE price_simulations SET status = ?, approval_note = ?, approved_by = ?, approved_at = NOW() WHERE id = ? AND versi = ? AND status = 'menunggu'", [status, catatan, user.id, sim.id, versi],
  )
  if (!res.affectedRows) fail(409, 'Simulasi ini sudah diputuskan atau baru saja diubah. Muat ulang lalu periksa lagi.')
  if (sim.created_by && sim.created_by !== user.id) {
    await kirim([sim.created_by], { ...sim, status }, `Harga jual ${sim.nama_customer} ${setuju ? 'disetujui' : 'ditolak'}`, [`oleh ${user.name}`, catatan].filter(Boolean).join(' · '))
  }
}

const LABEL: Record<keyof Acuan, string> = {
  judul: 'Judul acuan', nama_order: 'Nama order', supplier: 'Supplier acuan', lebar: 'Lebar acuan', tebal: 'Tebal acuan', kec_blow: 'Kec blow',
  per_warna: 'Per warna', tinta_persen: 'HPP tinta solvent (%)', gpf_polos: 'GPF polos', waste_persen: 'Waste & BS (%)', jumlah_order: 'Jml order awal (kg)',
}
export async function saveAcuan(body: Record<string, unknown>, user: UserProfile): Promise<{ kode: Bahan; changes: ActivityChange[] }> {
  if (!user.role.isSuperAdmin) fail(403, 'Acuan kalkulator hanya bisa diubah Super Admin.')
  const kode = BAHAN.find((b) => b === body.kode) ?? fail(400, 'Jenis bahan tidak valid.')
  const acuan = await loadAcuan()
  const old = acuan[kode]
  const { suppliers } = await loadHargaBiji(acuan)
  const next: Acuan = {
    judul: str(body.judul, 160) || fail(400, 'Isi judul acuan.'), nama_order: str(body.nama_order, 80) || fail(400, 'Isi nama order.'),
    supplier: suppliers.find((s) => s.toLowerCase() === str(body.supplier, 80).toLowerCase()) ?? fail(400, 'Pilih supplier dari Info Harga Bahan Baku.'),
    lebar: Math.round(angka(body.lebar, 'Lebar (cm)', 1, 500) * 100) / 100, tebal: Math.round(angka(body.tebal, 'Tebal (mm)', 0.005, 1) * 1e4) / 1e4,
    kec_blow: Math.round(angka(body.kec_blow, 'Kec blow', 1, 1000) * 100) / 100,
    per_warna: bulat(body.per_warna, 'Per warna', 0, 1_000_000), tinta_persen: Math.round(angka(body.tinta_persen, 'HPP tinta solvent (%)', 0, 100) * 100) / 100, gpf_polos: bulat(body.gpf_polos, 'GPF polos', 0, 1_000_000),
    waste_persen: Math.round(angka(body.waste_persen, 'Waste & BS (%)', 0, 100) * 100) / 100, jumlah_order: bulat(body.jumlah_order, 'Jml order', 1, 100_000_000),
  }
  const keys = Object.keys(LABEL) as (keyof Acuan)[]
  // aislop-ignore-next-line security/sql-injection -- nama kolom dari konstanta LABEL; semua nilai lewat parameter
  await db.query(`UPDATE price_sim_settings SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_by = ? WHERE kode = ?`, [...keys.map((k) => next[k]), user.id, kode])
  return { kode, changes: keys.filter((k) => old[k] !== next[k]).map((k) => ({ field: LABEL[k], from: String(old[k]), to: String(next[k]) })) }
}
