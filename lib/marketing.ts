import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { fail, int, str } from '@/lib/api'
import { db } from '@/lib/db'
import { KOTA_PROVINSI } from '@/lib/kota'
import { parseDestination } from '@/lib/logistik'
import type { UserProfile } from '@/lib/users'

// Divisi marketing sesuai Guidance PT PAP (divisi "marketing" lama = kepala / marketing umum)
export const MARKETING_DIVISIONS = ['marketing', 'marketing_digital', 'marketing_development', 'marketing_maintenance'] as const
export const isMarketing = (user: UserProfile) => (MARKETING_DIVISIONS as readonly string[]).includes(user.division.code)

// Pipeline prospek: Marketing Digital mencari lead -> Marketing Development follow-up, visit, penawaran
// -> order pertama -> diserahkan (handover) ke Marketing Maintenance
export const PROSPECT_STATUS = {
  baru: 'Lead baru',
  dihubungi: 'Dihubungi',
  janji_temu: 'Janji temu',
  visit: 'Sudah visit',
  penawaran: 'Penawaran',
  order_pertama: 'Order pertama',
  handover: 'Handover',
  gagal: 'Gagal',
} as const
export type ProspectStatus = keyof typeof PROSPECT_STATUS
export const PIPELINE: ProspectStatus[] = ['baru', 'dihubungi', 'janji_temu', 'visit', 'penawaran', 'order_pertama', 'handover']
export const CLOSED_STATUS: ProspectStatus[] = ['handover', 'gagal']

export const PROSPECT_SOURCES = ['Instagram', 'Facebook', 'TikTok', 'Google Maps', 'Website', 'Marketplace', 'WhatsApp', 'Referensi', 'Pameran', 'Kunjungan langsung', 'Lainnya']

export const ACTIVITY_TYPES = { whatsapp: 'WhatsApp', telepon: 'Telepon', email: 'Email', visit: 'Visit', meeting: 'Meeting', catatan: 'Catatan' } as const
export type ActivityType = keyof typeof ACTIVITY_TYPES

export const VISIT_STATUS = { terjadwal: 'Terjadwal', selesai: 'Selesai', tidak_bertemu: 'Tidak bertemu', batal: 'Batal' } as const
export const VISIT_TYPES = { visit: 'Visit lokasi', janji_temu: 'Janji temu di kantor', online: 'Meeting online' } as const
export type VisitStatus = keyof typeof VISIT_STATUS

// Foto check-in dikompres di browser (JPEG ±1280px); batas tetap di bawah limit request Vercel 4,5 MB
export const VISIT_PHOTO_MAX_BYTES = 2 * 1024 * 1024

// Supervisor melihat & membagi semua prospek/visit: admin, GM, Lead divisi marketing,
// dan Marketing Digital (yang mencari lead lalu membagikannya ke sales)
export const canSupervise = (user: UserProfile) =>
  user.role.isAdmin || user.division.code === 'general_manager' || user.division.code === 'marketing_digital' || (isMarketing(user) && user.role.code === 'lead')

// Menu Prospek: semua Marketing Development & Marketing Maintenance boleh melakukan semua aksi (ubah, bagikan ke
// beberapa sales, hapus, impor) untuk prospek mana pun, sama seperti supervisor
export const isProspectTeam = (user: UserProfile) => user.division.code === 'marketing_development' || user.division.code === 'marketing_maintenance'
export const canActProspect = (user: UserProfile) => canSupervise(user) || isProspectTeam(user)

export function requireMarketing(user: UserProfile, menu: 'prospek' | 'visit') {
  if (!user.menus.includes(menu)) fail(403, 'Anda tidak punya akses ke menu ini.')
}

// Prospek yang boleh dilihat staff: miliknya (sales / maintenance / pembuat)
// Semua marketing melihat seluruh prospek (dan bisa follow-up); di luar marketing hanya prospek yang terkait dirinya
export function prospectScope(user: UserProfile, alias = 'p') {
  if (canSupervise(user) || isMarketing(user)) return { sql: '1 = 1', params: [] as number[] }
  return { sql: `(${alias}.assigned_to = ? OR ${alias}.maintenance_to = ? OR ${alias}.created_by = ? OR ${salesOf(alias)})`, params: [user.id, user.id, user.id, user.id] }
}

// Prospek bisa dipegang lebih dari satu sales (prospect_sales); assigned_to = sales utama (urutan pertama)
export const salesOf = (alias = 'p') => `EXISTS (SELECT 1 FROM prospect_sales ps WHERE ps.prospect_id = ${alias}.id AND ps.user_id = ?)`
const SALES_COLUMNS = `(SELECT GROUP_CONCAT(ps.user_id ORDER BY ps.urut, ps.created_at) FROM prospect_sales ps WHERE ps.prospect_id = p.id) AS sales_ids,
  (SELECT GROUP_CONCAT(us.name ORDER BY ps.urut, ps.created_at SEPARATOR ', ') FROM prospect_sales ps JOIN users us ON us.id = ps.user_id WHERE ps.prospect_id = p.id) AS sales_names`
// sales_ids "3,7" -> [3, 7]; prospek lama tanpa baris prospect_sales memakai assigned_to
export function withSales<T extends RowDataPacket>(r: T) {
  const ids = String(r.sales_ids ?? '').split(',').map(Number).filter(Boolean)
  return { ...r, sales_ids: ids.length ? ids : r.assigned_to ? [Number(r.assigned_to)] : [], sales_names: r.sales_names ?? r.assigned_name ?? null } as T & { sales_ids: number[]; sales_names: string | null }
}

// Simpan daftar sales prospek (urutan pertama = sales utama di assigned_to)
export async function saveProspectSales(prospectId: number, ids: number[], conn: { query: typeof db.query } = db) {
  await conn.query('DELETE FROM prospect_sales WHERE prospect_id = ?', [prospectId])
  if (ids.length) await conn.query('INSERT INTO prospect_sales (prospect_id, user_id, urut) VALUES ?', [ids.map((id, i) => [prospectId, id, i])])
  await conn.query('UPDATE prospects SET assigned_to = ? WHERE id = ?', [ids[0] ?? null, prospectId])
}

// sales_ids dari body (array / "3,7"); tiap id harus user aktif divisi Marketing. undefined = tidak dikirim.
export async function readSalesIds(value: unknown) {
  if (value === undefined) return undefined
  const raw = Array.isArray(value) ? value : String(value ?? '').split(',')
  const ids = [...new Set(raw.map((v) => int(v)).filter((v): v is number => !!v))].slice(0, 10)
  const users: { id: number; name: string }[] = []
  for (const id of ids) users.push((await requireMarketingUser(id, 'Sales'))!)
  return users
}

export const PROSPECT_SELECT = `SELECT p.*, ua.name AS assigned_name, um.name AS maintenance_name, uc.name AS created_name, ${SALES_COLUMNS},
  c.name AS customer_name, c.customer_no,
  (SELECT COUNT(*) FROM marketing_activities a WHERE a.prospect_id = p.id) AS activity_count,
  (SELECT MIN(v.jadwal) FROM visits v WHERE v.prospect_id = p.id AND v.status = 'terjadwal' AND v.jadwal >= NOW() - INTERVAL 1 DAY) AS next_visit
  FROM prospects p
  LEFT JOIN users ua ON ua.id = p.assigned_to
  LEFT JOIN users um ON um.id = p.maintenance_to
  LEFT JOIN users uc ON uc.id = p.created_by
  LEFT JOIN customers c ON c.id = p.customer_id`

export async function loadProspect(id: number, user: UserProfile) {
  const scope = prospectScope(user)
  const [rows] = await db.query<RowDataPacket[]>(`${PROSPECT_SELECT} WHERE p.id = ? AND ${scope.sql} LIMIT 1`, [id, ...scope.params])
  return withSales(rows[0] ?? fail(404, 'Prospek tidak ditemukan atau bukan milik Anda.'))
}

// Supervisor & tim Marketing Development / Maintenance: semua prospek; staff lain hanya prospek miliknya
export const canEditProspect = (user: UserProfile, p: { assigned_to: number | null; maintenance_to: number | null; created_by: number; sales_ids?: number[] }) =>
  canActProspect(user) || [p.assigned_to, p.maintenance_to, p.created_by].includes(user.id) || !!p.sales_ids?.includes(user.id)

// Follow-up boleh dicatat semua marketing untuk prospek mana pun (mengubah data prospek tetap pemilik / supervisor)
export const canFollowUpProspect = (user: UserProfile, p: { assigned_to: number | null; maintenance_to: number | null; created_by: number; sales_ids?: number[] }) =>
  isMarketing(user) || canEditProspect(user, p)

// "2026-10-15T09:30" / "2026-10-15 09:30" -> "2026-10-15 09:30:00" (WIB, sama dengan zona sesi DB)
export function parseDateTime(value: unknown, label: string, required = false) {
  const text = str(value, 30).replace('T', ' ')
  if (!text) return required ? fail(400, `${label} wajib diisi.`) : null
  const m = text.match(/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2})(?::\d{2})?)?$/)
  if (!m) fail(400, `Format ${label.toLowerCase()} tidak valid.`)
  return `${m![1]} ${m![2] ?? '09:00'}:00`
}

// Nomor WA dinormalisasi ke 62xxx agar bisa dibuka lewat wa.me dan dicek duplikat
export function normalizePhone(value: unknown) {
  let digits = str(value, 40).replace(/[^\d+]/g, '').replace(/^\+/, '')
  if (!digits) return null
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  else if (digits.startsWith('8')) digits = `62${digits}`
  return digits.slice(0, 20)
}

export type ProspectInput = {
  nama_usaha: string
  sektor: string | null
  kontak_nama: string | null
  kontak_jabatan: string | null
  telepon: string | null
  email: string | null
  alamat: string | null
  kota: string | null
  sumber: string | null
  kebutuhan: string | null
  estimasi_order: string | null
  kompetitor: string | null
  payment: string | null
  catatan: string | null
}

export function readProspectInput(body: Record<string, unknown>): ProspectInput {
  const nama_usaha = str(body.nama_usaha, 200)
  if (!nama_usaha) fail(400, 'Nama usaha wajib diisi.')
  const email = str(body.email, 200)
  if (email && !/^\S+@\S+\.\S+$/.test(email)) fail(400, `Format email tidak valid (${nama_usaha}).`)
  const opt = (key: string, max = 255) => str(body[key], max) || null
  return {
    nama_usaha,
    sektor: opt('sektor', 120),
    kontak_nama: opt('kontak_nama', 150),
    kontak_jabatan: opt('kontak_jabatan', 120),
    telepon: normalizePhone(body.telepon),
    email: email || null,
    alamat: opt('alamat', 500),
    kota: opt('kota', 120),
    sumber: opt('sumber', 60),
    kebutuhan: opt('kebutuhan', 500),
    estimasi_order: opt('estimasi_order', 150),
    kompetitor: opt('kompetitor', 2000),
    payment: opt('payment', 255),
    catatan: opt('catatan', 5000),
  }
}

// Jenis prospek: 'baru' = customer baru dan produknya; 'lama' = produk / item baru dari customer lama (nama mengikuti data customer)
export type ProspectJenis = 'baru' | 'lama'
export async function readProspectJenis(body: Record<string, unknown>): Promise<{ jenis: ProspectJenis; customer: { id: number; name: string } | null }> {
  if (body.jenis_prospek !== 'lama') return { jenis: 'baru', customer: null }
  const [[c]] = await db.query<(RowDataPacket & { id: number; name: string })[]>('SELECT id, name FROM customers WHERE id = ?', [int(body.customer_id) ?? 0])
  return { jenis: 'lama', customer: c ?? fail(400, 'Pilih customer lama dari daftar.') }
}

// User aktif yang boleh menerima prospek/visit (divisi marketing)
export async function requireMarketingUser(value: unknown, label: string) {
  const id = int(value)
  if (!id) return null
  const [[row]] = await db.query<(RowDataPacket & { id: number; name: string })[]>(
    `SELECT u.id, u.name FROM users u JOIN divisions d ON d.id = u.division_id
     WHERE u.id = ? AND u.is_active = 1 AND d.code IN (?)`,
    [id, [...MARKETING_DIVISIONS, 'general_manager']],
  )
  return row ?? fail(400, `${label} harus user aktif dari divisi Marketing.`)
}

export const VISIT_SELECT = `SELECT v.id, v.prospect_id, v.customer_id, v.sales_id, v.jenis, v.jadwal, v.tujuan, v.alamat, v.status,
  v.checkin_at, v.checkin_lat, v.checkin_lng, v.checkin_accuracy, (v.foto IS NOT NULL) AS has_foto, v.hasil, v.next_followup_at,
  v.created_by, v.created_at, v.updated_at, uc.name AS created_name,
  (SELECT GROUP_CONCAT(su.name ORDER BY su.id = v.sales_id DESC, su.name SEPARATOR ', ') FROM visit_sales vs JOIN users su ON su.id = vs.user_id WHERE vs.visit_id = v.id) AS sales_name,
  (SELECT GROUP_CONCAT(vs.user_id ORDER BY vs.user_id = v.sales_id DESC, vs.user_id) FROM visit_sales vs WHERE vs.visit_id = v.id) AS sales_ids,
  COALESCE(p.nama_usaha, c.name) AS target_name, COALESCE(p.telepon, c.mobile_phone) AS target_phone,
  p.kontak_nama, p.status AS prospect_status, c.customer_no
  FROM visits v
  JOIN users uc ON uc.id = v.created_by
  LEFT JOIN prospects p ON p.id = v.prospect_id
  LEFT JOIN customers c ON c.id = v.customer_id`

export function visitScope(user: UserProfile) {
  if (canSupervise(user)) return { sql: '1 = 1', params: [] as number[] }
  return { sql: '(v.created_by = ? OR EXISTS (SELECT 1 FROM visit_sales vs WHERE vs.visit_id = v.id AND vs.user_id = ?))', params: [user.id, user.id] }
}

export async function loadVisit(id: number, user: UserProfile) {
  const scope = visitScope(user)
  const [rows] = await db.query<RowDataPacket[]>(`${VISIT_SELECT} WHERE v.id = ? AND ${scope.sql} LIMIT 1`, [id, ...scope.params])
  const row = rows[0] ?? fail(404, 'Jadwal visit tidak ditemukan.')
  return serializeVisit(row)
}

export type VisitRow = {
  id: number; prospect_id: number | null; customer_id: number | null; sales_id: number; jenis: string; jadwal: string; tujuan: string | null
  alamat: string | null; status: VisitStatus; checkin_at: string | null; checkin_lat: number | null; checkin_lng: number | null
  checkin_accuracy: number | null; has_foto: boolean; hasil: string | null; next_followup_at: string | null; created_by: number
  sales_name: string; sales_ids: number[]; target_name: string | null; prospect_status: string | null
}

export const serializeVisit = (v: RowDataPacket): VisitRow => ({
  ...v,
  has_foto: !!Number(v.has_foto),
  sales_ids: String(v.sales_ids ?? v.sales_id).split(',').map(Number).filter(Boolean),
  sales_name: v.sales_name ?? '',
  checkin_lat: v.checkin_lat === null ? null : Number(v.checkin_lat),
  checkin_lng: v.checkin_lng === null ? null : Number(v.checkin_lng),
}) as VisitRow

type Queryable = { query: typeof db.query }

// Catat aktivitas + perbarui waktu aktivitas terakhir / follow-up berikutnya di prospek
export async function logActivity(
  conn: Queryable,
  input: { prospectId?: number | null; customerId?: number | null; visitId?: number | null; userId: number; jenis: string; hasil?: string | null; statusFrom?: string | null; statusTo?: string | null },
) {
  const [result] = await conn.query<ResultSetHeader>(
    'INSERT INTO marketing_activities (prospect_id, customer_id, visit_id, user_id, jenis, hasil, status_from, status_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [input.prospectId ?? null, input.customerId ?? null, input.visitId ?? null, input.userId, input.jenis, input.hasil ?? null, input.statusFrom ?? null, input.statusTo ?? null],
  )
  if (input.prospectId) await conn.query('UPDATE prospects SET last_activity_at = NOW() WHERE id = ?', [input.prospectId])
  return result.insertId
}

// ---- Lampiran laporan visit: semua format file (maks 2 MB, diunggah satu per satu) dan link ----
export const VISIT_FILE_MAX_BYTES = 2 * 1024 * 1024

export function validVisitFile(value: unknown) {
  if (!(value instanceof File) || !value.size) return fail(400, 'File wajib dipilih.')
  if (value.size > VISIT_FILE_MAX_BYTES) fail(400, `${value.name}: ukuran maksimal 2 MB.`)
  return value
}

// Link laporan (Google Drive, katalog, foto online, ...): hanya http/https
export function readLink(url: unknown, name?: unknown) {
  const text = str(url, 1000)
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return fail(400, `Link tidak valid: ${text || '(kosong)'}`)
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) fail(400, 'Link harus diawali http:// atau https://')
  return { url: parsed.toString(), name: str(name, 255) || parsed.hostname + parsed.pathname.replace(/\/$/, '') }
}

export async function loadVisitAttachments(visitId: number) {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.id, a.kind, a.name, a.url, a.mime, a.size, a.uploaded_by, a.created_at, u.name AS uploaded_by_name
     FROM visit_attachments a JOIN users u ON u.id = a.uploaded_by WHERE a.visit_id = ? ORDER BY a.id`,
    [visitId],
  )
  return rows
}

// ---- Sales yang ikut visit (bisa lebih dari satu; sales pertama = PIC utama) ----
export const MAX_VISIT_SALES = 10

// Staff otomatis ikut sebagai PIC utama dan boleh mengajak sales lain; Lead/GM/admin bebas memilih.
export async function readVisitSales(body: Record<string, unknown>, user: UserProfile) {
  const raw = Array.isArray(body.sales_ids) ? body.sales_ids : body.sales_id !== undefined && body.sales_id !== '' ? [body.sales_id] : []
  const ids: number[] = []
  for (const value of raw.slice(0, MAX_VISIT_SALES)) {
    const sales = await requireMarketingUser(value, 'Sales')
    if (sales && !ids.includes(sales.id)) ids.push(sales.id)
  }
  if (!canSupervise(user)) return [user.id, ...ids.filter((id) => id !== user.id)].slice(0, MAX_VISIT_SALES)
  if (!ids.length) {
    if (isMarketing(user) || user.division.code === 'general_manager') return [user.id]
    fail(400, 'Pilih sales yang akan melakukan visit.')
  }
  return ids
}

export async function saveVisitSales(visitId: number, ids: number[]) {
  await db.query('DELETE FROM visit_sales WHERE visit_id = ?', [visitId])
  await db.query('INSERT INTO visit_sales (visit_id, user_id) VALUES ?', [ids.map((id) => [visitId, id])])
  await db.query('UPDATE visits SET sales_id = ? WHERE id = ?', [ids[0], visitId])
}

// ---- Produk diminati prospek (format tabel Program Mkt Dev): dari Data Produk (product_id) atau teks bebas ----
export type ProspectProduct = {
  product_id: number | null; label: string; estimasi: string | null
  jenis_plastik: string | null; qty_kg: number | null; harga: number | null; satuan_harga: string | null; gpf: number | null
  cycle_nilai: number | null; cycle_satuan: 'Hari' | 'Bulan' | null; catatan: string | null
}

// Angka gaya Indonesia: "Rp 50.000/kg", "2.000", "45,5", 11500 -> number
export function parseIdNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  let t = String(value).replace(/rp\.?/i, '').split('/')[0].replace(/\s+/g, '')
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else t = t.replace(',', '.')
  const n = Number(t.replace(/[^\d.-]/g, ''))
  return t && Number.isFinite(n) && /\d/.test(t) ? Math.round(n * 100) / 100 : null
}
const capital = (v: string) => (v ? v[0].toUpperCase() + v.slice(1).toLowerCase() : null)
// Satuan dari teks harga ("Rp 350/pcs" -> Pcs)
const satuanOf = (value: unknown) => {
  const m = String(value ?? '').match(/\/\s*([a-z]+)/i)
  return m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : null
}

// Cycle kebutuhan: { cycle_nilai: 15, cycle_satuan: 'Hari' } atau teks impor "1 Bulan" / "tiap 15 hari" / "2 minggu"
export function readCycle(raw: Record<string, unknown> | undefined) {
  let nilai = parseIdNumber(raw?.cycle_nilai)
  let satuan = str(raw?.cycle_satuan, 10).toLowerCase()
  const text = str(raw?.cycle, 40).toLowerCase()
  if (nilai === null && text) {
    const m = text.match(/(\d+(?:[.,]\d+)?)\s*(hari|bulan|minggu|day|month|week)?/)
    if (m) {
      nilai = parseIdNumber(m[1])
      satuan = m[2] ?? ''
    } else if (/bulan|month/.test(text)) nilai = 1, satuan = 'bulan'
    else if (/hari|day/.test(text)) nilai = 1, satuan = 'hari'
  }
  if (/minggu|week/.test(satuan) && nilai) nilai *= 7, satuan = 'hari'
  const n = nilai && nilai > 0 ? Math.min(Math.round(nilai), 999) : null
  return { cycle_nilai: n, cycle_satuan: n ? (/hari|day/.test(satuan) ? 'Hari' as const : 'Bulan' as const) : null }
}
export const cycleText = (p: { cycle_nilai: number | null; cycle_satuan: string | null }) => (p.cycle_nilai ? `${p.cycle_nilai} ${p.cycle_satuan ?? 'Bulan'}` : null)

// body.products = [{ product_id, label, jenis_plastik, qty_kg, harga, satuan_harga, gpf, cycle_nilai, cycle_satuan, catatan, estimasi? }] (null = tidak dikirim, data lama tidak diubah)
export function readProspectProducts(body: Record<string, unknown>): ProspectProduct[] | null {
  if (!Array.isArray(body.products)) return null
  const list: ProspectProduct[] = []
  for (const raw of body.products.slice(0, 60) as Record<string, unknown>[]) {
    const label = str(raw?.label, 255)
    if (!label || list.some((p) => p.label.toLowerCase() === label.toLowerCase())) continue
    list.push({
      product_id: int(raw?.product_id), label, estimasi: str(raw?.estimasi, 150) || null,
      jenis_plastik: str(raw?.jenis_plastik, 40) || null, qty_kg: parseIdNumber(raw?.qty_kg), harga: parseIdNumber(raw?.harga),
      satuan_harga: capital(str(raw?.satuan_harga, 20)) || satuanOf(raw?.harga), gpf: parseIdNumber(raw?.gpf),
      ...readCycle(raw), catatan: str(raw?.catatan ?? raw?.spek_khusus, 500) || null,
    })
  }
  return list
}

export async function saveProspectProducts(prospectId: number, products: ProspectProduct[]) {
  await db.query('DELETE FROM prospect_products WHERE prospect_id = ?', [prospectId])
  if (!products.length) return
  // product_id yang tidak ada di Data Produk disimpan sebagai teks bebas
  const ids = products.map((p) => p.product_id).filter((id): id is number => !!id)
  const valid = new Set<number>()
  if (ids.length) {
    const [rows] = await db.query<(RowDataPacket & { id: number })[]>('SELECT id FROM customer_products WHERE id IN (?)', [ids])
    for (const r of rows) valid.add(r.id)
  }
  await db.query('INSERT INTO prospect_products (prospect_id, product_id, label, estimasi, jenis_plastik, qty_kg, harga, satuan_harga, gpf, cycle_nilai, cycle_satuan, catatan, sort_order) VALUES ?', [
    products.map((p, i) => [prospectId, p.product_id && valid.has(p.product_id) ? p.product_id : null, p.label, p.estimasi, p.jenis_plastik, p.qty_kg, p.harga, p.satuan_harga, p.gpf, p.cycle_nilai, p.cycle_satuan, p.catatan, i + 1]),
  ])
}

export async function loadProspectProducts(prospectId: number) {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT pp.product_id, pp.label, pp.estimasi, pp.jenis_plastik, pp.qty_kg, pp.harga, pp.satuan_harga, pp.gpf, pp.cycle_nilai, pp.cycle_satuan, pp.catatan, cp.nama, cp.jenis, cp.spesifikasi, cp.bahan
     FROM prospect_products pp LEFT JOIN customer_products cp ON cp.id = pp.product_id
     WHERE pp.prospect_id = ? ORDER BY pp.sort_order, pp.id`,
    [prospectId],
  )
  return rows.map((r) => ({ ...r, qty_kg: r.qty_kg === null ? null : Number(r.qty_kg), harga: r.harga === null ? null : Number(r.harga), gpf: r.gpf === null ? null : Number(r.gpf), cycle_nilai: r.cycle_nilai === null ? null : Number(r.cycle_nilai) }))
}

// ---- Area prospek: provinsi dari alamat / kota (pakai daftar kota yang sama dengan ekspedisi) ----
const AREA_SHORT: Record<string, string> = {
  'Jawa Tengah': 'Jateng', 'Jawa Timur': 'Jatim', 'Jawa Barat': 'Jabar', 'Daerah Istimewa Yogyakarta': 'DIY', 'DKI Jakarta': 'DKI', 'Nusa Tenggara Barat': 'NTB', 'Nusa Tenggara Timur': 'NTT',
}
export const areaLabel = (provinsi: string) => (AREA_SHORT[provinsi] ? `${provinsi} (${AREA_SHORT[provinsi]})` : provinsi)
export function prospectArea(p: { alamat?: string | null; kota?: string | null }) {
  const kota = p.kota?.trim()
  if (kota) {
    const known = Object.keys(KOTA_PROVINSI).find((k) => k.toLowerCase() === kota.toLowerCase().replace(/^(kab(upaten)?\.?|kota)\s+/i, ''))
    if (known) return KOTA_PROVINSI[known]
  }
  return parseDestination([p.alamat, p.kota].filter(Boolean).join(', ') || null).provinsi
}
// Prospek (dalam cakupan user) per area: { provinsi -> id[] }, "-" = area belum terbaca
async function prospectAreas(user: UserProfile) {
  const scope = prospectScope(user)
  const [rows] = await db.query<(RowDataPacket & { id: number; alamat: string | null; kota: string | null })[]>(`SELECT p.id, p.alamat, p.kota FROM prospects p WHERE ${scope.sql}`, scope.params)
  const map = new Map<string, number[]>()
  for (const r of rows) {
    const area = prospectArea(r) ?? '-'
    map.set(area, [...(map.get(area) ?? []), r.id])
  }
  return map
}
export async function areaOptions(user: UserProfile) {
  const map = await prospectAreas(user)
  return [...map.entries()].filter(([a]) => a !== '-').sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([value, ids]) => ({ value, label: areaLabel(value), count: ids.length })).concat(map.has('-') ? [{ value: '-', label: 'Area belum terbaca', count: map.get('-')!.length }] : [])
}
// Jenis plastik dikelompokkan per kata pertama: "PP KW" ikut "PP"
const PLASTIK_GROUP = "UPPER(SUBSTRING_INDEX(TRIM(pp.jenis_plastik), ' ', 1))"
export async function plasticOptions(user: UserProfile) {
  const scope = prospectScope(user)
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${PLASTIK_GROUP} AS jenis, COUNT(DISTINCT p.id) AS n FROM prospect_products pp JOIN prospects p ON p.id = pp.prospect_id
     WHERE ${scope.sql} AND TRIM(COALESCE(pp.jenis_plastik, '')) <> '' GROUP BY jenis ORDER BY n DESC, jenis`,
    scope.params,
  )
  return rows.map((r) => ({ value: String(r.jenis), count: Number(r.n) }))
}
// Total kebutuhan (kg) per jenis plastik untuk prospek yang lolos filter
export async function plasticTotals(where: string[], params: (string | number)[], plastik: string | null) {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT ${PLASTIK_GROUP} AS jenis, COALESCE(SUM(pp.qty_kg), 0) AS kg, COUNT(DISTINCT p.id) AS n
     FROM prospects p JOIN prospect_products pp ON pp.prospect_id = p.id
     WHERE ${where.join(' AND ')} AND TRIM(COALESCE(pp.jenis_plastik, '')) <> ''${plastik ? ` AND ${PLASTIK_GROUP} = ?` : ''}
     GROUP BY jenis ORDER BY kg DESC`,
    plastik ? [...params, plastik] : params,
  )
  const [[all]] = await db.query<RowDataPacket[]>(
    `SELECT COUNT(DISTINCT p.id) AS n FROM prospects p JOIN prospect_products pp ON pp.prospect_id = p.id
     WHERE ${where.join(' AND ')} AND TRIM(COALESCE(pp.jenis_plastik, '')) <> ''${plastik ? ` AND ${PLASTIK_GROUP} = ?` : ''}`,
    plastik ? [...params, plastik] : params,
  )
  return { rows: rows.map((r) => ({ jenis: String(r.jenis), kg: Number(r.kg), prospek: Number(r.n) })), prospek: Number(all?.n ?? 0) }
}

// ---- Filter daftar prospek (dipakai daftar, ekspor Excel/CSV & cetak PDF) ----
export async function prospectFilter(user: UserProfile, sp: URLSearchParams) {
  const scope = prospectScope(user)
  const where = [scope.sql]
  const params: (string | number)[] = [...scope.params]
  const q = str(sp.get('q'), 100)
  if (q) {
    where.push('(p.nama_usaha LIKE ? OR p.kontak_nama LIKE ? OR p.telepon LIKE ? OR p.kota LIKE ? OR p.kebutuhan LIKE ?)')
    params.push(...Array(5).fill(`%${q}%`))
  }
  const sumber = str(sp.get('sumber'), 60)
  if (sumber) {
    where.push('p.sumber = ?')
    params.push(sumber)
  }
  // Bidang usaha: "-" = belum diisi
  const sektor = str(sp.get('sektor'), 120)
  if (sektor === '-') where.push("COALESCE(TRIM(p.sektor), '') = ''")
  else if (sektor) {
    where.push('p.sektor = ?')
    params.push(sektor)
  }
  const jenis = sp.get('jenis')
  if (jenis === 'baru' || jenis === 'lama') {
    where.push('p.jenis_prospek = ?')
    params.push(jenis)
  }
  const owner = sp.get('owner')
  if (owner === 'me') {
    where.push(`(p.assigned_to = ? OR p.maintenance_to = ? OR ${salesOf('p')})`)
    params.push(user.id, user.id, user.id)
  } else if (owner === 'none') {
    where.push('p.assigned_to IS NULL')
  } else if (int(owner)) {
    where.push(`(p.assigned_to = ? OR p.maintenance_to = ? OR ${salesOf('p')})`)
    params.push(int(owner)!, int(owner)!, int(owner)!)
  }
  const followup = sp.get('followup')
  if (followup === 'overdue') where.push("p.next_followup_at < CURDATE() AND p.status NOT IN ('gagal')")
  else if (followup === 'today') where.push("DATE(p.next_followup_at) = CURDATE() AND p.status NOT IN ('gagal')")
  // Jenis plastik (HD / PP / PE ...): prospek yang punya produk dengan jenis itu
  const plastik = str(sp.get('plastik'), 40)?.toUpperCase() || null
  if (plastik) {
    where.push(`EXISTS (SELECT 1 FROM prospect_products pp WHERE pp.prospect_id = p.id AND ${PLASTIK_GROUP} = ?)`)
    params.push(plastik)
  }
  // Area (provinsi) dari alamat / kota
  const area = str(sp.get('area'), 80)
  if (area) {
    const ids = (await prospectAreas(user)).get(area) ?? []
    where.push(ids.length ? `p.id IN (${ids.map(Number).join(',')})` : '0 = 1')
  }
  return { where, params, plastik }
}

export function applyStatusFilter(where: string[], params: (string | number)[], status: string | null) {
  if (status && status in PROSPECT_STATUS) {
    where.push('p.status = ?')
    params.push(status)
  } else if (status === 'aktif') {
    where.push("p.status NOT IN ('handover', 'gagal')")
  }
}

export type ProspectExportRow = RowDataPacket & {
  id: number; nama_usaha: string; sektor: string | null; alamat: string | null; kota: string | null; kontak_nama: string | null; kontak_jabatan: string | null
  telepon: string | null; kebutuhan: string | null; payment: string | null; kompetitor: string | null; catatan: string | null; status: string
  assigned_name: string | null; next_followup_at: string | null
  products: { label: string; jenis_plastik: string | null; qty_kg: number | null; harga: number | null; satuan_harga: string | null; gpf: number | null; cycle_nilai: number | null; cycle_satuan: string | null; catatan: string | null }[]
}

// Semua prospek sesuai filter daftar (maks 3000) beserta produknya, urut nama
export async function prospectExport(user: UserProfile, sp: URLSearchParams) {
  const { where, params } = await prospectFilter(user, sp)
  applyStatusFilter(where, params, sp.get('status'))
  const [rows] = await db.query<ProspectExportRow[]>(
    `SELECT p.id, p.nama_usaha, p.sektor, p.alamat, p.kota, p.kontak_nama, p.kontak_jabatan, p.telepon, p.kebutuhan, p.payment, p.kompetitor, p.catatan, p.status,
       COALESCE((SELECT GROUP_CONCAT(us.name ORDER BY ps.urut SEPARATOR ', ') FROM prospect_sales ps JOIN users us ON us.id = ps.user_id WHERE ps.prospect_id = p.id), ua.name) AS assigned_name,
       DATE_FORMAT(p.next_followup_at, '%Y-%m-%d %H:%i') AS next_followup_at
     FROM prospects p LEFT JOIN users ua ON ua.id = p.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY p.nama_usaha, p.id LIMIT 3000`,
    params,
  )
  if (rows.length) {
    const [products] = await db.query<RowDataPacket[]>(
      'SELECT prospect_id, label, jenis_plastik, qty_kg, harga, satuan_harga, gpf, cycle_nilai, cycle_satuan, catatan FROM prospect_products WHERE prospect_id IN (?) ORDER BY prospect_id, sort_order, id',
      [rows.map((r) => r.id)],
    )
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    const byId = new Map<number, ProspectExportRow['products']>()
    for (const p of products) byId.set(p.prospect_id, [...(byId.get(p.prospect_id) ?? []), { label: p.label, jenis_plastik: p.jenis_plastik, qty_kg: n(p.qty_kg), harga: n(p.harga), satuan_harga: p.satuan_harga, gpf: n(p.gpf), cycle_nilai: n(p.cycle_nilai), cycle_satuan: p.cycle_satuan, catatan: p.catatan }])
    for (const r of rows) {
      r.products = byId.get(r.id) ?? []
      // Prospek lama tanpa baris produk: kebutuhan dipecah per "; "
      if (!r.products.length && r.kebutuhan) r.products = r.kebutuhan.split(/\s*;\s*/).filter(Boolean).map((label) => ({ label, jenis_plastik: null, qty_kg: null, harga: null, satuan_harga: null, gpf: null, cycle_nilai: null, cycle_satuan: null, catatan: null }))
    }
  }
  return rows
}

// Kolom ekspor = kolom tabel Program Mkt Dev (bisa diimpor ulang) + status, sales, follow-up
export const PROSPECT_EXPORT_HEAD = ['No', 'Nama Customer', 'Bidang Usaha', 'Alamat dll', 'Nama Kontak PIC', 'Nomor WhatsApp', 'Jenis Product - Spec', 'Jenis Plastik',
  'Qty Kebutuhan (Kg)', 'Harga / satuan', 'Satuan Harga', 'GPF/sat', 'Cycle Kebutuhan', 'Spek Khusus / Catatan', 'Payment', 'Kompetitor', 'Kendala', 'Status', 'Sales', 'Follow-up berikutnya']

// Satu baris per produk; baris produk berikutnya hanya berisi kolom produk (format sama dengan file impor)
export function prospectExportTable(rows: ProspectExportRow[]) {
  const out: (string | number | null)[][] = []
  rows.forEach((r, i) => {
    const products = r.products.length ? r.products : [null]
    products.forEach((p, k) => {
      const head = k === 0
        ? [i + 1, r.nama_usaha, r.sektor, r.alamat || r.kota, [r.kontak_nama, r.kontak_jabatan].filter(Boolean).join(' - ') || null, r.telepon ? `0${r.telepon.replace(/^62/, '')}` : null]
        : [null, null, null, null, null, null]
      const prod = p ? [p.label, p.jenis_plastik, p.qty_kg ?? 0, p.harga ?? 0, p.satuan_harga, p.gpf ?? 0, cycleText(p), p.catatan] : [null, null, null, null, null, null, null, null]
      const tail = k === 0 ? [r.payment, r.kompetitor, r.catatan, PROSPECT_STATUS[r.status as keyof typeof PROSPECT_STATUS] ?? r.status, r.assigned_name, r.next_followup_at] : [null, null, null, null, null, null]
      out.push([...head, ...prod, ...tail])
    })
  })
  return out
}
