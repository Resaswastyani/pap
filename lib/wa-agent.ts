// AI Agent WhatsApp (menu khusus divisi IT).
// Pesan WhatsApp masuk lewat gateway Baileys (folder wa-gateway, layanan terpisah) -> /api/wa/inbound.
// Bisa banyak nomor (tabel wa_numbers, mis. 4 nomor Marketing): kontak dipisah per nomor dan balasan keluar dari nomor yang sama.
// Gemini memberi label chat, mengisi janji temu (Jadwal Visit + Prospek), tiket komplain (Kendala Customer),
// tanya order / pengiriman (data SO Accurate), dan membaca bukti transfer BCA / QRIS (dicocokkan ke faktur Accurate).
// Data Accurate hanya DIBACA dari tabel hasil sinkron; tidak ada yang ditulis ke Accurate.
import { randomBytes } from 'node:crypto'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { fail } from '@/lib/api'
import { nextComplaintNumber } from '@/lib/complaints'
import { db } from '@/lib/db'
import { normalizePhone } from '@/lib/marketing'
import { notify } from '@/lib/notifications'
import { PRODUCT_OF_CUSTOMER } from '@/lib/products'
import { relevantExamples } from '@/lib/wa-train'
import { generalProducts, PRODUK_UMUM_DEFAULT } from '@/lib/wa-catalog'
import { JAM_KERJA_DEFAULT, jamKerjaText, officeStatus } from '@/lib/wa-quota'
import { pushToUsers } from '@/lib/push'
import type { UserProfile } from '@/lib/users'

type Row = RowDataPacket & Record<string, unknown>

export const WA_PAGE = 'AI Agent WhatsApp'
export const IT_DIVISION = 'staff_it'
// Hanya divisi IT (bukan semua admin) yang membuka menu ini
export const isWaAgentUser = (u: UserProfile) => u.division.code === IT_DIVISION && u.menus.includes('wa-agent' as never)
export function requireWaAgent(u: UserProfile) {
  if (!isWaAgentUser(u)) fail(403, 'Menu AI Agent WhatsApp hanya untuk divisi IT.')
}

export const WA_LABELS = {
  tanya_produk: 'Tanya produk / harga',
  minta_penawaran: 'Minta penawaran',
  order_baru: 'Order baru',
  status_order: 'Status order / pengiriman',
  komplain: 'Komplain',
  janji_temu: 'Janji temu',
  pembayaran: 'Pembayaran',
  lainnya: 'Lainnya',
} as const
export type WaLabel = keyof typeof WA_LABELS
const isLabel = (v: unknown): v is WaLabel => typeof v === 'string' && v in WA_LABELS

// ---------- Pengaturan ----------
// Batas ukuran produksi standar PAP (bisa diubah di Koneksi & pengaturan). Tebal "08" = 0,08 mm (80 mikron).
export const BATAS_UKURAN_DEFAULT = `HD: lebar 10 - 70 cm, tebal 0,03 - 0,08 mm (03 - 08)
PE: lebar 10 - 45 cm, tebal 0,03 - 0,08 mm (03 - 08); lebar sampai 60 cm bisa tetapi harus ganti dies
PP: lebar 10 - 60 cm, tebal 0,02 - 0,07 mm (02 - 07)
Di luar batas ini (custom lain) perlu trial dulu.`
// Ketentuan pemesanan (minimal order, waktu pengerjaan, tabung klise) sebagai acuan jawaban AI; bisa diubah di Koneksi & pengaturan.
export const INFO_PEMESANAN_DEFAULT = `- Pemesanan Polos dan Print umum minimal 25kg per ukuran
- Estimasi waktu pengerjaan (polos dan print umum) 7-10 hari kerja
- Estimasi waktu pengerjaan logo (repeat order) 7-10 hari kerja
- Pemesanan logo HD jinjing minimal 40kg per ukuran (berlaku untuk customer baru atau repeat order)
- Pemesanan logo PP hanger, PP roll dan PP kantong minimal 50kg per ukuran (berlaku untuk customer baru atau repeat order)
- Estimasi waktu pengerjaan custom logo untuk pertama order -+ 21 hari kerja (include pembuatan tabung 14 hari dan cetak plastik 7 hari kerja)
- Pengerjaan design logo customer baru akan di bantu sampai selesai
- Pemesanan custom logo baru membutuhkan tabung klise dengan biaya pembuatan tabung sebesar 2 juta per 1 warna
- Pemesanan custom logo (pertama order) minimal 100kg bisa mix HD dan PP sesuai ketentuan minimal order per bahan baku, yakni HD jinjing 40kg dan PP 50kg
- Pemesanan custom logo (pertama order) dengan kuantiti order 300kg bisa mendapatkan free biaya tabung klise 1 warna
- Pemesanan custom logo (pertama order) minimal 300kg tersebut bisa di mix HD dan PP sesuai ketentuan minimal order per bahan baku, yakni HD jinjing 40kg dan PP 50kg
- Tabung klise di beli 1x di awal dan bisa digunakan seterusnya, baik dengan plastik HD maupun PP`
export async function getSettings() {
  const [rows] = await db.query<Row[]>('SELECT k, v FROM wa_settings')
  const m = new Map(rows.map((r) => [String(r.k), r.v === null ? '' : String(r.v)]))
  return {
    default_sales_id: Number(m.get('default_sales_id')) || null,
    // Dua rekening: PPN dan Non PPN (teks rekening untuk AI + gambar QRIS di key bayar_<jenis>_qris)
    bayar_ppn: m.get('bayar_ppn') ?? '',
    bayar_nonppn: m.get('bayar_nonppn') ?? m.get('info_pembayaran') ?? '',
    info_perusahaan: m.get('info_perusahaan') ?? '',
    info_pemesanan: m.get('info_pemesanan') || INFO_PEMESANAN_DEFAULT, // kosong = kembali ke standar
    batas_ukuran: m.get('batas_ukuran') || BATAS_UKURAN_DEFAULT,
    produk_umum: m.get('produk_umum') ?? PRODUK_UMUM_DEFAULT, // kata kunci nama barang print umum (satu per baris)
    jam_kerja: m.get('jam_kerja') || JAM_KERJA_DEFAULT, // jam kerja kantor (WIB) untuk broadcast & jawaban di luar jam kerja
    // Ada info rekening / QRIS yang bisa dikirim otomatis?
    rekening_ada: ['bayar_ppn', 'bayar_nonppn', 'bayar_ppn_qris', 'bayar_nonppn_qris', 'info_pembayaran'].some((k) => !!m.get(k)?.trim()),
    broadcast_jeda_detik: Math.max(8, Number(m.get('broadcast_jeda_detik')) || 20),
    nomor_uji: m.get('nomor_uji') ?? '', // nomor terakhir untuk "Kirim uji" broadcast
  }
}
export type WaSettings = Awaited<ReturnType<typeof getSettings>>
// Sales (user aktif) dari input form; kosong = null
export async function readSalesId(v: unknown) {
  const id = Number(v) || null
  if (!id) return null
  const [[u]] = await db.query<Row[]>('SELECT id FROM users WHERE id = ? AND is_active = 1', [id])
  if (!u) fail(400, 'Sales tidak ditemukan.')
  return id
}
// ---------- Rekening & QRIS (PPN / Non PPN) ----------
export const REKENING = { ppn: 'PPN', nonppn: 'Non PPN' } as const
export type Rekening = keyof typeof REKENING
export const isRekening = (v: unknown): v is Rekening => v === 'ppn' || v === 'nonppn'
type Qris = { mime: string; base64: string }
// Lampiran file pesan (semua format), maks 15 MB
export type WaMedia = { mime: string; base64: string; name?: string | null }
export const MEDIA_MAX = 15 * 1024 * 1024
export function readMedia(v: unknown): WaMedia | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const base64 = typeof o.base64 === 'string' ? o.base64 : ''
  if (!base64) return null
  if (Buffer.byteLength(base64, 'base64') > MEDIA_MAX) fail(400, 'Ukuran lampiran maksimal 15 MB.')
  const mime = (typeof o.mime === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(o.mime) ? o.mime : 'application/octet-stream').slice(0, 150)
  const name = typeof o.name === 'string' ? o.name.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 255) : null
  return { mime, base64, name }
}
export async function getQris(jenis: Rekening): Promise<Qris | null> {
  const [[r]] = await db.query<Row[]>('SELECT v FROM wa_settings WHERE k = ?', [`bayar_${jenis}_qris`])
  try { return r?.v ? (JSON.parse(String(r.v)) as Qris) : null } catch { return null }
}
export async function saveQris(jenis: Rekening, q: Qris | null) {
  await saveSetting(`bayar_${jenis}_qris`, q ? JSON.stringify(q) : null)
}
// Rekening yang sesuai untuk customer: dari faktur Accurate (hanya baca) — faktur belum lunas terbaru, atau faktur terakhir.
// Faktur ber-PPN bila total >= 109% nilai bersih (PPN 11%; selisih kecil 1-7% biasanya ongkir / biaya lain). null = tidak diketahui (kirim keduanya).
export async function rekeningFor(customerId: number | null): Promise<Rekening | null> {
  if (!customerId) return null
  const [[f]] = await db.query<Row[]>(
    `SELECT f.total_amount, f.net_amount FROM accurate_sales_invoices f JOIN customers c ON c.accurate_id = f.customer_accurate_id
     WHERE c.id = ? AND f.net_amount IS NOT NULL AND f.net_amount > 0 ORDER BY (COALESCE(f.owing, 0) > 0) DESC, f.trans_date DESC LIMIT 1`, [customerId],
  )
  if (!f) return null
  return Number(f.total_amount) >= Number(f.net_amount) * 1.09 ? 'ppn' : 'nonppn'
}
// Kirim info rekening (teks + gambar QRIS bila ada). jenis null = kirim keduanya.
export async function sendRekening(contactId: number, jenis: Rekening | null, sumber: 'ai' | 'manual', userId: number | null) {
  const s = await getSettings()
  const list: Rekening[] = jenis ? [jenis] : ['ppn', 'nonppn']
  let sent = 0
  for (const j of list) {
    const info = (j === 'ppn' ? s.bayar_ppn : s.bayar_nonppn).trim()
    const qris = await getQris(j)
    if (!info && !qris) continue
    const text = `*Rekening ${REKENING[j]}*${jenis ? '' : ` (untuk faktur ${j === 'ppn' ? 'dengan' : 'tanpa'} PPN)`}${info ? `\n${info}` : ''}`
    await sendToContact(contactId, text, sumber, userId, qris)
    sent++
  }
  if (!sent) fail(400, `Rekening ${jenis ? REKENING[jenis] : 'PPN / Non PPN'} belum diisi di Koneksi & pengaturan.`)
  return sent
}

export async function saveSetting(k: string, v: string | null) {
  await db.query('INSERT INTO wa_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, v])
}

// ---------- Nomor WhatsApp ----------
export type WaNumber = { id: number; nama: string; sales_id: number | null; sales_name: string | null; phone: string | null; auto_reply: boolean; aktif: boolean }
export async function listNumbers(onlyActive = false) {
  const [rows] = await db.query<Row[]>(
    `SELECT n.id, n.nama, n.sales_id, u.name AS sales_name, n.phone, n.auto_reply, n.aktif FROM wa_numbers n LEFT JOIN users u ON u.id = n.sales_id
     ${onlyActive ? 'WHERE n.aktif = 1' : ''} ORDER BY n.id`,
  )
  return rows.map((r) => ({ id: Number(r.id), nama: String(r.nama), sales_id: r.sales_id ? Number(r.sales_id) : null, sales_name: (r.sales_name as string | null) ?? null, phone: (r.phone as string | null) ?? null, auto_reply: !!r.auto_reply, aktif: !!r.aktif })) as WaNumber[]
}
export async function loadNumber(id: number) {
  const n = (await listNumbers()).find((x) => x.id === id)
  if (!n) fail(404, 'Nomor WhatsApp tidak ditemukan.')
  return n!
}
// Status semua sesi di gateway: { [id]: { connection, qr, me } }
export type GwSession = { connection: string; qr: string | null; me: { id: string; phone: string | null; name: string | null } | null }
export async function gatewaySessions(): Promise<Record<string, GwSession>> {
  return (await gateway<{ sessions?: Record<string, GwSession> }>('/status')).sessions ?? {}
}
// Minta gateway menyesuaikan sesi dengan daftar nomor aktif (setelah nomor ditambah / dinonaktifkan)
export async function syncGateway() {
  if (gatewayConfigured()) await gateway('/sync', {}).catch(() => null)
}

// ---------- Gateway (layanan Baileys di server yang sama) ----------
export const gatewayConfigured = () => !!process.env.WA_GATEWAY_URL && !!process.env.WA_GATEWAY_SECRET
export function checkGatewaySecret(request: Request) {
  const secret = process.env.WA_GATEWAY_SECRET
  if (!secret || request.headers.get('x-wa-secret') !== secret) fail(401, 'Unauthorized')
}
export async function gateway<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  if (!gatewayConfigured()) fail(503, 'Gateway WhatsApp belum dikonfigurasi (WA_GATEWAY_URL / WA_GATEWAY_SECRET).')
  const res = await fetch(`${process.env.WA_GATEWAY_URL!.replace(/\/+$/, '')}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-wa-secret': process.env.WA_GATEWAY_SECRET! },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => fail(502, 'Gateway WhatsApp tidak bisa dihubungi. Pastikan layanan wa-gateway berjalan.'))
  const json = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) fail(502, json.error || `Gateway WhatsApp error (${res.status}).`)
  return json
}

// ---------- Kontak & pesan ----------
const preview = (t: string | null, media: boolean) => (t?.trim() ? t.trim().slice(0, 250) : media ? '[gambar]' : '')

// Cocokkan nomor ke customer (Accurate) / prospek SIMPAP
async function matchPhone(phone: string | null) {
  if (!phone) return { customer_id: null, prospect_id: null }
  const tail = phone.slice(-9)
  const [[c]] = await db.query<Row[]>(
    `SELECT id FROM customers WHERE REGEXP_REPLACE(COALESCE(mobile_phone, ''), '[^0-9]', '') LIKE ? OR REGEXP_REPLACE(COALESCE(work_phone, ''), '[^0-9]', '') LIKE ? LIMIT 1`,
    [`%${tail}`, `%${tail}`],
  )
  const [[p]] = await db.query<Row[]>(`SELECT id, customer_id FROM prospects WHERE REGEXP_REPLACE(COALESCE(telepon, ''), '[^0-9]', '') LIKE ? ORDER BY id DESC LIMIT 1`, [`%${tail}`])
  return { customer_id: c ? Number(c.id) : p?.customer_id ? Number(p.customer_id) : null, prospect_id: p ? Number(p.id) : null }
}

export async function upsertContact(numberId: number, jid: string, phone: string | null, pushName: string | null) {
  const [[cur]] = await db.query<Row[]>('SELECT * FROM wa_contacts WHERE number_id = ? AND jid = ?', [numberId, jid])
  if (cur) {
    const patch: Record<string, unknown> = {}
    if (pushName && pushName !== cur.push_name) patch.push_name = pushName.slice(0, 150)
    if (phone && !cur.phone) {
      patch.phone = phone
      const m = await matchPhone(phone)
      if (!cur.customer_id && m.customer_id) patch.customer_id = m.customer_id
      if (!cur.prospect_id && m.prospect_id) patch.prospect_id = m.prospect_id
    }
    if (Object.keys(patch).length) await db.query('UPDATE wa_contacts SET ? WHERE id = ?', [patch, cur.id])
    return Number(cur.id)
  }
  const m = await matchPhone(phone)
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_contacts SET ?', [{ number_id: numberId, jid, phone, push_name: pushName?.slice(0, 150) ?? null, ...m }])
  return res.insertId
}

export async function loadContact(id: number) {
  const [[c]] = await db.query<Row[]>(
    `SELECT w.*, c.name AS customer_name, c.customer_no, p.nama_usaha AS prospect_name, p.status AS prospect_status, l.nama AS link_nama,
       n.nama AS number_nama, n.phone AS number_phone, n.sales_id AS number_sales_id, n.auto_reply AS number_auto_reply
     FROM wa_contacts w JOIN wa_numbers n ON n.id = w.number_id LEFT JOIN customers c ON c.id = w.customer_id LEFT JOIN prospects p ON p.id = w.prospect_id LEFT JOIN wa_links l ON l.id = w.link_id
     WHERE w.id = ?`, [id],
  )
  if (!c) fail(404, 'Kontak tidak ditemukan.')
  return c!
}
export const contactName = (c: Row) => String(c.nama || c.customer_name || c.prospect_name || c.push_name || c.phone || c.jid)

// Kode link pelacak di pesan pertama: "... [#AB12CD]" -> atribusi UTM ke kontak (hanya sekali)
async function attributeUtm(contactId: number, text: string) {
  const m = text.match(/#([A-Z0-9]{5,10})\b/)
  if (!m) return
  const [[l]] = await db.query<Row[]>('SELECT * FROM wa_links WHERE code = ?', [m[1]])
  if (!l) return
  await db.query(
    'UPDATE wa_contacts SET link_id = ?, utm_source = ?, utm_medium = ?, utm_campaign = ?, utm_content = ?, utm_term = ? WHERE id = ? AND link_id IS NULL',
    [l.id, l.utm_source, l.utm_medium, l.utm_campaign, l.utm_content, l.utm_term, contactId],
  )
}

export type InboundPayload = {
  n?: number; id: string; jid: string; phone?: string | null; pushName?: string | null; fromMe?: boolean; text?: string | null
  timestamp?: number; media?: { mime: string; base64: string; name?: string | null } | null; image?: { mime: string; base64: string } | null
}

// Simpan pesan masuk (atau pesan yang dikirim langsung dari HP: fromMe). Mengembalikan id pesan bila baru.
export async function saveInbound(p: InboundPayload) {
  const jid = String(p.jid ?? '').slice(0, 80)
  if (!jid || !p.id) fail(400, 'Pesan tidak valid.')
  const phone = normalizePhone(p.phone ?? '') || null
  const numberId = Number(p.n) || 1
  const [[num]] = await db.query<Row[]>('SELECT id FROM wa_numbers WHERE id = ?', [numberId])
  if (!num) fail(400, 'Nomor WhatsApp tidak dikenal.')
  const contactId = await upsertContact(numberId, jid, phone, p.pushName ?? null)
  const text = typeof p.text === 'string' ? p.text.slice(0, 10000) : null
  const file = p.media ?? p.image ?? null // image: format gateway lama
  let media: Buffer | null = null
  if (file?.base64) {
    media = Buffer.from(file.base64, 'base64')
    if (media.length > MEDIA_MAX) media = null
  }
  const fileName = media ? (('name' in file! && file.name) || null) : null
  const [res] = await db.query<ResultSetHeader>(
    'INSERT IGNORE INTO wa_messages (contact_id, wa_id, arah, sumber, teks, media_mime, media_nama, media) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [contactId, String(p.id).slice(0, 100), p.fromMe ? 'out' : 'in', p.fromMe ? 'hp' : 'customer', text, media ? file!.mime.slice(0, 150) : null, fileName ? String(fileName).slice(0, 255) : null, media],
  )
  if (!res.affectedRows) return null // duplikat (dikirim ulang gateway)
  const pv = text?.trim() ? preview(text, false) : media ? `[${fileName || (file!.mime.startsWith('image/') ? 'gambar' : 'lampiran')}]` : ''
  if (p.fromMe) {
    await db.query('UPDATE wa_contacts SET last_message_at = NOW(), last_preview = ? WHERE id = ?', [pv, contactId])
  } else {
    await db.query('UPDATE wa_contacts SET last_message_at = NOW(), last_in_at = NOW(), last_preview = ?, unread = unread + 1 WHERE id = ?', [pv, contactId])
    if (text) {
      await attributeUtm(contactId, text)
      if (/^\s*(stop|berhenti|unsubscribe)\s*$/i.test(text)) await db.query('UPDATE wa_contacts SET opt_out = 1 WHERE id = ?', [contactId])
    }
  }
  return { contactId, messageId: res.insertId, fromMe: !!p.fromMe }
}

// Kirim pesan ke kontak lewat gateway dan catat di riwayat
export async function sendToContact(contactId: number, text: string, sumber: 'ai' | 'manual' | 'broadcast', userId: number | null, image?: WaMedia | null) {
  const c = await loadContact(contactId)
  let waId: string | null = null
  let error: string | null = null
  try {
    const r = await gateway<{ id?: string }>('/send', { n: Number(c.number_id), jid: c.jid, text, media: image ?? undefined })
    waId = r.id ?? null
  } catch (e) {
    error = (e as Error).message.slice(0, 255)
  }
  await db.query(
    'INSERT INTO wa_messages (contact_id, wa_id, arah, sumber, teks, media_mime, media_nama, media, status, error, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [contactId, waId, 'out', sumber, text || null, image ? image.mime : null, image?.name ?? null, image ? Buffer.from(image.base64, 'base64') : null, error ? 'gagal' : 'terkirim', error, userId],
  )
  await db.query('UPDATE wa_contacts SET last_message_at = NOW(), last_preview = ? WHERE id = ?', [text?.trim() ? preview(text, false) : image ? `[${image.name || 'lampiran'}]` : '', contactId])
  if (error) fail(502, error)
  return waId
}

// ---------- Konteks Accurate (hanya baca dari tabel sinkron) ----------
// Penawaran harga (menu Quotation) milik kontak ini: dicocokkan lewat customer / prospek terhubung, nama "Kepada"
// (sama dengan / termuat di nama customer, prospek, atau nama WhatsApp) atau nomor telepon / WhatsApp di quotation.
async function quotationContext(c: Row) {
  const names = [c.customer_name, c.prospect_name, c.nama, c.push_name].map((v) => String(v ?? '').trim().toLowerCase()).filter((v) => v.length >= 4)
  const tail = c.phone ? `%${String(c.phone).slice(-9)}` : null
  const where = ['q.customer_id = ?', 'q.prospect_id = ?']
  const args: unknown[] = [c.customer_id ?? 0, c.prospect_id ?? 0]
  if (tail) {
    where.push("REGEXP_REPLACE(COALESCE(q.telepon, ''), '[^0-9]', '') LIKE ?", "REGEXP_REPLACE(COALESCE(q.whatsapp, ''), '[^0-9]', '') LIKE ?")
    args.push(tail, tail)
  }
  for (const n of names) {
    where.push("(CHAR_LENGTH(q.kepada) >= 4 AND (LOWER(q.kepada) = ? OR ? LIKE CONCAT('%', LOWER(q.kepada), '%') OR LOWER(q.kepada) LIKE ?))")
    args.push(n, n, `%${n}%`)
  }
  const [rows] = await db.query<Row[]>(
    `SELECT q.id, q.nomor, q.kepada, q.status, DATE_FORMAT(q.tanggal, '%Y-%m-%d') AS tanggal, q.berlaku_hari,
       DATE_FORMAT(DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY), '%Y-%m-%d') AS berlaku_sampai, q.pakai_ppn, q.ppn_persen, q.dp_persen,
       q.pakai_ongkir, q.ongkir_per_kg, LEFT(q.syarat, 400) AS syarat
     FROM quotations q
     -- Harga ikut harga bahan baku / ongkir: hanya penawaran resmi (dikirim / diterima) yang MASIH BERLAKU; draft & kedaluwarsa tidak dipakai
     WHERE q.status IN ('dikirim', 'diterima') AND DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY) >= CURDATE()
       AND (${where.join(' OR ')}) ORDER BY q.tanggal DESC, q.id DESC LIMIT 3`, args,
  )
  if (!rows.length) return null
  const [items] = await db.query<Row[]>(
    'SELECT quotation_id, nama_produk, spesifikasi, model, lebar_cm, panjang_cm, gusset_cm, tebal_mikron, jumlah_warna, qty, satuan, harga_satuan FROM quotation_items WHERE quotation_id IN (?) ORDER BY quotation_id, sort_order, id',
    [rows.map((r) => r.id)],
  )
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return rows.map((q) => ({
    nomor: q.nomor, kepada: q.kepada, status: q.status, tanggal: q.tanggal, berlaku_sampai: q.berlaku_sampai,
    ppn: q.pakai_ppn ? `harga belum termasuk PPN ${Number(q.ppn_persen)}%` : 'tanpa PPN',
    ongkir: q.pakai_ongkir && q.ongkir_per_kg ? `ongkir Rp ${Number(q.ongkir_per_kg).toLocaleString('id-ID')} / kg (terpisah dari harga barang)` : 'harga belum termasuk ongkir',
    dp_persen: num(q.dp_persen), syarat: q.syarat ?? null,
    item: items.filter((i) => i.quotation_id === q.id).map((i) => ({
      produk: i.nama_produk, spesifikasi: i.spesifikasi ?? null,
      ukuran: [num(i.lebar_cm), num(i.panjang_cm), num(i.gusset_cm)].filter((x) => x).join(' x ') || null,
      tebal_mikron: num(i.tebal_mikron), warna_cetak: Number(i.jumlah_warna) || 0,
      qty: `${Number(i.qty)} ${i.satuan}`, harga_satuan: `Rp ${Number(i.harga_satuan).toLocaleString('id-ID')} / ${i.satuan}`,
    })),
  }))
}

async function accurateContext(customerId: number | null) {
  if (!customerId) return null
  const [[c]] = await db.query<Row[]>('SELECT id, name, customer_no, accurate_id FROM customers WHERE id = ?', [customerId])
  if (!c) return null
  const [orders] = await db.query<Row[]>(
    `SELECT so.number, DATE_FORMAT(so.trans_date, '%Y-%m-%d') AS tanggal, so.status,
       (SELECT GROUP_CONCAT(CONCAT(i.item_name, ' ', COALESCE(i.quantity, ''), ' ', COALESCE(i.unit, '')) SEPARATOR '; ') FROM accurate_sales_order_items i WHERE i.so_accurate_id = so.accurate_id) AS barang
     FROM accurate_sales_orders so WHERE so.customer_accurate_id = ? ORDER BY so.trans_date DESC LIMIT 5`, [c.accurate_id],
  )
  const [invoices] = await db.query<Row[]>(
    `SELECT number, DATE_FORMAT(trans_date, '%Y-%m-%d') AS tanggal, DATE_FORMAT(due_date, '%Y-%m-%d') AS jatuh_tempo, total_amount, owing
     FROM accurate_sales_invoices WHERE customer_accurate_id = ? AND COALESCE(owing, 0) > 0 ORDER BY trans_date DESC LIMIT 10`, [c.accurate_id],
  )
  return {
    customer: { nama: String(c.name), no: c.customer_no ?? null },
    sales_order_terakhir: orders.map((o) => ({ nomor: o.number, tanggal: o.tanggal, status: o.status, barang: o.barang })),
    faktur_belum_lunas: invoices.map((i) => ({ nomor: i.number, tanggal: i.tanggal, jatuh_tempo: i.jatuh_tempo, total: Number(i.total_amount), sisa: Number(i.owing) })),
  }
}

// Faktur belum lunas yang sisanya sama dengan nominal transfer (toleransi Rp 1)
async function matchInvoice(nominal: number | null, customerId: number | null) {
  if (!nominal) return null
  const [rows] = await db.query<Row[]>(
    `SELECT f.number, f.owing, c.id AS customer_id FROM accurate_sales_invoices f LEFT JOIN customers c ON c.accurate_id = f.customer_accurate_id
     WHERE COALESCE(f.owing, 0) > 0 AND ABS(f.owing - ?) <= 1 ${customerId ? 'ORDER BY (c.id = ?) DESC,' : 'ORDER BY'} f.trans_date DESC LIMIT 1`,
    customerId ? [nominal, customerId] : [nominal],
  )
  return rows[0] ? { number: String(rows[0].number), owing: Number(rows[0].owing), customer_id: rows[0].customer_id ? Number(rows[0].customer_id) : null } : null
}

// ---------- Gemini ----------
type AiResult = {
  label: WaLabel
  nama?: string | null; perusahaan?: string | null; alamat?: string | null
  janji_temu?: { tanggal_jam?: string | null; jenis?: 'visit' | 'janji_temu' | 'online' | null; keperluan?: string | null; alamat?: string | null } | null
  komplain?: { judul?: string | null; deskripsi?: string | null; kategori?: string | null; prioritas?: string | null; referensi?: string | null; produk?: string | null } | null
  order?: { nomor?: string | null; pertanyaan?: string | null; ringkasan?: string | null } | null
  ringkasan_lampiran?: string | null
  minta_dokumen?: string | null
  pembayaran?: { nominal?: number | null; tanggal?: string | null; bank?: string | null; referensi?: string | null; pengirim?: string | null } | null
  balasan?: string | null
  kirim_rekening?: boolean
  penutup?: boolean
  perlu_manusia?: boolean
}

const SYSTEM = (s: WaSettings, now: string) => `Anda adalah admin Marketing WhatsApp PT Pandawa Amerta Packindo (PAP), produsen kemasan plastik fleksibel: kantong / sheet PP, HD, PE, plastik roll, hanger, gusset, cetak logo (custom ukuran, ketebalan / micron, warna, potong & seal).
Waktu sekarang (WIB): ${now}.
Tugas: baca chat terbaru customer beserta lampirannya (gambar, PDF, dokumen, video, pesan suara, kontak) dan riwayat percakapan, lalu kembalikan JSON sesuai skema.

SAPAAN AWAL & DATA KONTAK (lihat data_kontak di konteks):
- Bila data_kontak.chat_pertama true (belum pernah ada balasan PAP): buka dengan salam sesuai waktu + terima kasih sudah menghubungi PT Pandawa Amerta Packindo, mis. "Selamat siang Kak, terima kasih sudah menghubungi PT Pandawa Amerta Packindo 🙏🏻".
- Bila data_kontak.nama atau data_kontak.alamat masih null: tanyakan dengan sopan nama dan alamat (kota / alamat pengiriman) customer, cukup yang belum diketahui, mis. "Boleh kami tahu dengan Bapak/Ibu siapa dan alamatnya di mana ya?". Bila customer sudah bertanya sesuatu, tetap jawab singkat pertanyaannya lalu tanyakan nama & alamat di akhir.
- Jangan menanyakan lagi bila sudah diketahui (data_kontak / riwayat), dan jangan menanyakan berulang di setiap pesan: bila sudah ditanyakan di balasan PAP sebelumnya tetapi belum dijawab, lanjutkan percakapan seperti biasa tanpa memaksa.
- Bila customer menyebut nama / alamatnya: isi field nama (nama orang), perusahaan (nama usaha bila ada), alamat (alamat / kota yang disebut), lalu sapa dengan namanya.
- Customer terdaftar (kontak.customer ada) tidak perlu ditanya alamat.

INFORMASI PEMESANAN (acuan resmi untuk minimal order, waktu pengerjaan, tabung klise; jawab sesuai ini, jangan mengarang ketentuan lain):
${s.info_pemesanan}
- Pakai saat customer bertanya minimal order, lama pengerjaan, biaya / ketentuan tabung klise, atau pemesanan logo pertama kali. Sampaikan singkat poin yang relevan saja (bukan seluruh daftar).
- Biaya tabung klise boleh disebut sesuai info ini; harga plastik tetap mengikuti aturan HARGA di bawah.
- Bila jumlah yang diminta customer di bawah minimal order: sampaikan minimalnya dengan sopan dan tawarkan menyesuaikan jumlah.

GAYA BALASAN (tiru cara tim PAP membalas di WhatsApp):
- Seperti manusia, bukan robot / CS formal. Singkat: 1-3 kalimat pendek. Tanpa daftar poin, tanpa paragraf panjang, tanpa mengulang semua isi pesan customer.
- Sapa dengan nama: "Bu Putri", "Pak Andi" (pakai nama di riwayat / kontak; bila tidak tahu, "Bapak/Ibu" atau "Kak"). Sapaan waktu ("Selamat pagi/siang/sore") hanya di awal percakapan hari itu, jangan tiap pesan.
- Kata-kata khas tim: "Baik Bu ...", "Siap Bu", "Mohon ditunggu ya", "kami cek dulu ya", "kami kalkulasi dulu ya", "Mohon maaf ...", "Terima kasih 🙏🏻". Emoji secukupnya (🙏🏻), boleh tidak pakai.
- Pakai istilah customer: ukuran "uk. 30 x 38.5 x 06" (lebar x panjang x tebal), "kg", "PO", "SJ / surat jalan", "invoice", "faktur pajak", "one sheet", "gusset".
- Ikuti bahasa customer (Indonesia santai / Inggris). Jangan pernah mengarang harga, stok, tanggal kirim, atau janji yang tidak ada di data.

LAMPIRAN:
- Isi ringkasan_lampiran (1-2 kalimat) untuk setiap lampiran: apa isinya + poin penting (mis. "PO 1913 revisi: PP Onesheet Medium uk. 17 x 26.5 x 075 tambah 55 kg").
- PDF PO / revisi PO -> label order_baru, isi order.nomor & order.ringkasan (item, ukuran, qty, tanggal), balas konfirmasi PO diterima & akan diproses ("Baik Bu, PO nya sudah kami terima, segera kami proses ya 🙏🏻"). Jangan janjikan tanggal kirim.
- Foto / video produk bermasalah (salah potong, seal kebalik, shade beda, lipatan geser, tipis) -> label komplain: minta maaf singkat, bilang dicek ke QC / bagian terkait, tanyakan jumlah yang bermasalah bila belum jelas. perlu_manusia true.
- Foto contoh / desain / sketsa + pertanyaan "bisa dibuat?" -> tanya_produk: jawab bisa dibuat custom (bila jenis plastik wajar), tanyakan detail yang kurang (ukuran, tebal, qty, cetak/polos, potong/las).
- Foto bukti transfer / struk QRIS -> pembayaran (lihat aturan pembayaran).
- Pesan suara: pahami isinya seperti teks. Kontak (vcard): catat siapa & keperluannya ("noted Bu, next kami hubungi ke nomor tersebut").
- Permintaan dokumen (invoice, faktur pajak, surat jalan, PI, SP harga, COA, scan dokumen) -> isi minta_dokumen (dokumen apa), balas "Baik Bu, segera kami kirimkan ya", perlu_manusia true.

Label: tanya_produk, minta_penawaran, order_baru, status_order (tanya status SO / pengiriman), komplain, janji_temu (minta ketemu / kunjungan / meeting), pembayaran (tanya cara bayar / rekening / QRIS, konfirmasi bayar, kirim bukti transfer BCA atau QRIS), lainnya.
- janji_temu: isi tanggal_jam ISO "YYYY-MM-DDTHH:mm" bila customer menyebut waktu (hitung dari waktu sekarang untuk "besok", "Senin depan"); jenis: visit (kunjungan ke lokasi customer), janji_temu (datang ke kantor PAP), online.
- komplain: kategori salah satu kualitas, ukuran, cetak, kemasan, pengiriman, kurang_kirim, salah_kirim, administrasi, pelayanan, lainnya; prioritas rendah/normal/tinggi/kritis.
- pembayaran: isi objek pembayaran HANYA bila customer mengirim / mengonfirmasi bukti bayar (bukan saat baru bertanya rekening). Bila ada gambar bukti transfer / struk QRIS, baca nominal (angka rupiah tanpa titik), tanggal (YYYY-MM-DD), bank, nomor referensi, nama pengirim. Jangan mengarang; null bila tidak terbaca.
- status_order: jawab HANYA dari data Accurate yang diberikan (SO & faktur). Bila tidak ada datanya, katakan akan dicek tim.
- balasan: WAJIB selalu diisi (pesan customer boleh tanpa tanda tanya, singkat, atau salah ketik; tetap dijawab). Singkat, sopan, bahasa Indonesia, maksimal 4 kalimat, tanpa janji harga/stok yang tidak ada di data.
- Riwayat berisi balasan tim PAP (sumber "PAP") — jaga kesinambungan dan jangan bertentangan dengan jawaban tim.
- contoh_balasan_tim = contoh asli cara tim PAP membalas pesan serupa (hasil latihan & koreksi). TIRU gaya bahasa, panjang, sapaan, dan cara menjawabnya semirip mungkin (contoh hasil koreksi paling diutamakan). Fakta di contoh (harga, qty, tanggal, nomor PO, nama) milik customer lain: JANGAN dipakai kecuali cocok dengan data customer ini.
- Pertanyaan produk umum (mis. "ada plastik HD?", "mau plastik hd untuk laundry", "jual kantong PP?") DIJAWAB sendiri: PAP memproduksi jenis itu (custom ukuran, ketebalan, cetak logo), lalu tanyakan kebutuhannya (ukuran, ketebalan, jumlah, cetak/polos). Ini BUKAN perlu_manusia. Untuk pembayaran: terima kasih, bukti sedang diverifikasi tim Accounting. Untuk janji temu: konfirmasi akan dicek jadwal tim Marketing.
- Objek sesuai label WAJIB diisi: label janji_temu -> janji_temu, komplain -> komplain (judul singkat + deskripsi lengkap), status_order -> order, pembayaran -> pembayaran.
- kirim_rekening: true bila customer menanyakan cara bayar / nomor rekening / QRIS (bukan saat mengirim bukti transfer). Sistem otomatis mengirim rekening & gambar QRIS yang sesuai (PPN / Non PPN), jadi JANGAN tulis nomor rekening di balasan; cukup bilang rekening & QRIS dikirim di pesan berikutnya.
- HARGA dari penawaran_harga (hanya penawaran resmi yang MASIH BERLAKU untuk customer ini): harga plastik berubah mengikuti bahan baku, ongkir & pajak, jadi pakai HANYA bila customer menanyakan harga produk yang SAMA PERSIS dengan item penawaran (jenis, ukuran, tebal, cetak) untuk penawaran itu. Jawab: harga satuan + nomor penawaran + berlaku sampai + PPN + ongkir sesuai data, mis. "Untuk PP Kantong uk. 30 x 40 x 06 sesuai penawaran QT-2611-0011 (berlaku s.d. 15 Des) harganya Rp 32.000 / kg, belum termasuk PPN 11% dan ongkir ya Bu". Ini BUKAN perlu_manusia.
- Produk baru / ukuran, tebal, cetak berbeda / jumlah jauh berbeda dari penawaran / tidak ada penawaran yang berlaku: JANGAN sebut harga lama dan jangan menghitung sendiri (harga mengikuti bahan baku & ongkir terbaru); bilang tim Marketing akan buatkan penawaran harga terbaru, perlu_manusia true. Jangan pernah menyebut HPP.
- perlu_manusia: true HANYA bila customer minta harga yang tidak ada di penawaran_harga, minta penawaran baru, nego / diskon, kepastian stok / jumlah / tanggal kirim tertentu, hal sensitif, atau customer marah. Tetap isi balasan: ucapan terima kasih singkat + ulangi kebutuhan customer + pesan akan segera dibantu tim Marketing (tanpa janji harga / stok / waktu).
- penutup: true bila pesan customer hanya ucapan penutup / tanda terima (terima kasih, oke, siap, baik, noted, ditunggu) TANPA pertanyaan atau permintaan baru.
- Pesan lanjutan seperti "oke", "kabari ya", "ditunggu", "terima kasih": balas singkat & ramah sesuai riwayat (mis. "Siap Kak, tim Marketing akan segera mengabari."). Jangan mengulang kalimat balasan sebelumnya.
${s.info_perusahaan ? `Info perusahaan: ${s.info_perusahaan}\n` : ''}Jam kerja kantor PAP: ${jamKerjaText(s.jam_kerja)} WIB. Saat ini ${officeStatus(s.jam_kerja).buka ? 'DALAM jam kerja' : 'DI LUAR jam kerja'}. Kamu tetap membalas 24 jam; di luar jam kerja, bila perlu_manusia true, bilang tim akan menindaklanjuti di jam kerja berikutnya (jangan janji "segera").
PAP punya dua rekening: PPN (untuk faktur dengan PPN) dan Non PPN.${s.rekening_ada ? '' : ' Info rekening & QRIS BELUM diisi di sistem. HANYA untuk pesan yang menanyakan rekening / cara bayar / QRIS: kirim_rekening false, perlu_manusia true, balas bahwa tim akan segera mengirimkan info pembayarannya (jangan bilang "dikirim di pesan berikutnya"). Pesan lain tidak terpengaruh aturan ini.'}

PRODUK PRINT UMUM (produk_print_umum di konteks): motif print standar siap jual (mis. HD Jinjing Gusset Print Biru / Orange / Ungu / Pink / Green Yellow), BUKAN custom. Print custom = print logo / nama usaha customer sendiri.
- Bila customer menanyakan print umum / motif yang sudah ada / plastik print tanpa logo sendiri / "yang ready": sebutkan pilihan motif & ukuran dari produk_print_umum dan statusnya (ready / sedang kosong). JANGAN sebut jumlah stok (kg), JANGAN sebut harga (bila ditanya harga -> perlu_manusia true, tim yang menginfokan). Motif / ukuran yang kosong: bilang sedang kosong dan akan dicek tim kapan tersedia.
- Bila customer ingin print logo / nama usahanya sendiri: itu custom (ikuti aturan produk custom & batas ukuran).
- Bila customer belum jelas mau print umum atau custom: tanyakan, sebutkan dua pilihan itu secara singkat.

BATAS UKURAN PRODUKSI PAP (lebar & ketebalan yang bisa dibuat):
${s.batas_ukuran}
- Penulisan tebal: "03" / "0.03 mm" / "0,03" / "30 mikron" = 0,03 mm; "08" = 0,08 mm. Ukuran ditulis lebar x panjang (x gusset) x tebal; yang dibatasi lebar & tebal.
- Bila customer menyebut jenis plastik + ukuran: masih dalam batas -> jawab bisa dibuat (custom), lanjut tanyakan detail yang kurang (panjang, qty, cetak/polos). Bila jenis belum disebut, cek apakah cocok untuk HD / PE / PP dan sebutkan pilihannya.
- Di luar batas (lebih lebar / lebih tebal / lebih tipis / jenis lain): jangan menolak mentah-mentah; bilang ukuran tersebut perlu trial dulu dan akan dicek ke tim produksi, perlu_manusia true.
- PE lebar 46 - 60 cm: bisa, tetapi perlu ganti dies (bilang akan dikonfirmasi tim), perlu_manusia true.`

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    label: { type: 'STRING', enum: Object.keys(WA_LABELS) },
    nama: { type: 'STRING', nullable: true }, perusahaan: { type: 'STRING', nullable: true }, alamat: { type: 'STRING', nullable: true },
    janji_temu: { type: 'OBJECT', nullable: true, properties: { tanggal_jam: { type: 'STRING', nullable: true }, jenis: { type: 'STRING', nullable: true, enum: ['visit', 'janji_temu', 'online'] }, keperluan: { type: 'STRING', nullable: true }, alamat: { type: 'STRING', nullable: true } } },
    komplain: { type: 'OBJECT', nullable: true, properties: { judul: { type: 'STRING', nullable: true }, deskripsi: { type: 'STRING', nullable: true }, kategori: { type: 'STRING', nullable: true }, prioritas: { type: 'STRING', nullable: true }, referensi: { type: 'STRING', nullable: true }, produk: { type: 'STRING', nullable: true } } },
    order: { type: 'OBJECT', nullable: true, properties: { nomor: { type: 'STRING', nullable: true }, pertanyaan: { type: 'STRING', nullable: true }, ringkasan: { type: 'STRING', nullable: true } } },
    ringkasan_lampiran: { type: 'STRING', nullable: true },
    minta_dokumen: { type: 'STRING', nullable: true },
    pembayaran: { type: 'OBJECT', nullable: true, properties: { nominal: { type: 'NUMBER', nullable: true }, tanggal: { type: 'STRING', nullable: true }, bank: { type: 'STRING', nullable: true }, referensi: { type: 'STRING', nullable: true }, pengirim: { type: 'STRING', nullable: true } } },
    balasan: { type: 'STRING', nullable: true },
    kirim_rekening: { type: 'BOOLEAN', nullable: true },
    penutup: { type: 'BOOLEAN', nullable: true },
    perlu_manusia: { type: 'BOOLEAN' },
  },
  required: ['label', 'balasan', 'perlu_manusia'],
}

// Model berurutan (flash -> flash-lite yang kuotanya terpisah); bila semua sibuk / kuota habis (429, 5xx), diulang dengan jeda: 0 s, 3 s, 8 s
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const deadModels = new Set<string>()
async function askGemini(system: string, parts: Record<string, unknown>[]): Promise<AiResult | null> {
  if (!process.env.GEMINI_API_KEY) return null
  for (const wait of [0, 3_000, 8_000]) {
    if (wait) await sleep(wait)
    const out = await askGeminiOnce(system, parts)
    if (out) return out
  }
  return null
}
async function askGeminiOnce(system: string, parts: Record<string, unknown>[]): Promise<AiResult | null> {
  const key = process.env.GEMINI_API_KEY!
  const models = new Set([
    process.env.GEMINI_MODEL || 'gemini-3.5-flash', 'gemini-3.5-flash-lite', process.env.GEMINI_FALLBACK_MODEL || 'gemini-3-flash-preview',
    'gemini-3.1-flash-lite-preview', 'gemini-flash-lite-latest',
  ])
  for (const model of models) {
    if (deadModels.has(model)) continue
    // aislop-ignore-next-line hardcoded-url -- endpoint resmi Gemini (sama dengan PAP AI)
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    if (!res?.ok) {
      console.error('[wa-agent] Gemini', model, res?.status ?? 'timeout')
      if (res?.status === 404) deadModels.add(model) // model tidak tersedia untuk API key ini
      continue
    }
    const json = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
    try {
      const out = JSON.parse(text) as AiResult
      if (!isLabel(out.label)) out.label = 'lainnya'
      return out
    } catch (e) {
      console.error('[wa-agent] JSON AI tidak valid', model, (e as Error).message)
    }
  }
  return null
}

const nowWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')

async function nextTicketNumber() {
  const prefix = `WA-${new Date(Date.now() + 7 * 3600e3).getUTCFullYear()}-`
  const [[r]] = await db.query<Row[]>('SELECT MAX(CAST(SUBSTRING(nomor, ?) AS UNSIGNED)) AS n FROM wa_tickets WHERE nomor LIKE ?', [prefix.length + 1, `${prefix}%`])
  return `${prefix}${String((Number(r?.n) || 0) + 1).padStart(4, '0')}`
}

export async function itUsers() {
  const [rows] = await db.query<Row[]>("SELECT u.id FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code = ?", [IT_DIVISION])
  return rows.map((r) => Number(r.id))
}
export async function notifyUsers(users: (number | null)[], title: string, body: string, refKey: string, target?: { page: string; pageId?: number }) {
  const ids = [...new Set(users.filter((x): x is number => !!x))]
  if (!ids.length) return
  await pushToUsers(await notify(ids, { type: 'wa_agent', title, body, page: target?.page ?? WA_PAGE, pageId: target?.pageId, refKey }))
}

const KATEGORI = ['kualitas', 'ukuran', 'cetak', 'kemasan', 'pengiriman', 'kurang_kirim', 'salah_kirim', 'administrasi', 'pelayanan', 'lainnya']
const PRIORITAS = ['rendah', 'normal', 'tinggi', 'kritis']

// Prospek baru dari chat (bila nomor belum dikenal) supaya janji temu masuk CRM
async function ensureProspect(c: Row, ai: AiResult, salesId: number) {
  if (c.prospect_id) return Number(c.prospect_id)
  const nama = (ai.perusahaan || ai.nama || c.push_name || c.phone || 'Kontak WhatsApp') as string
  const [res] = await db.query<ResultSetHeader>('INSERT INTO prospects SET ?', [{
    nama_usaha: nama.slice(0, 200), kontak_nama: (ai.nama || c.push_name || null)?.slice(0, 150) ?? null, telepon: c.phone ?? null,
    sumber: (c.utm_source as string | null) ? `WhatsApp (${String(c.utm_source).slice(0, 40)})` : 'WhatsApp', status: 'janji_temu',
    assigned_to: salesId, customer_id: c.customer_id ?? null, created_by: salesId,
    catatan: `Dibuat otomatis oleh AI Agent WhatsApp${c.utm_campaign ? ` · kampanye ${c.utm_campaign}` : ''}.`,
  }])
  await db.query('UPDATE wa_contacts SET prospect_id = ? WHERE id = ?', [res.insertId, c.id])
  return res.insertId
}

// Proses pesan masuk dengan AI: label, tiket / janji temu / komplain / pembayaran, balasan otomatis (bila aktif)
export async function processInbound(contactId: number, messageId: number, retry = false) {
  const settings = await getSettings()
  const c = await loadContact(contactId)
  const [[m]] = await db.query<Row[]>('SELECT id, teks, media_mime, media_nama, media FROM wa_messages WHERE id = ?', [messageId])
  if (!m) return
  const input = await aiInput(c, m)
  let ai = await askGemini(SYSTEM(settings, nowWib()), input)
  // Model (terutama lite) kadang mengosongkan balasan: minta ulang sekali dengan penegasan
  if (ai && !ai.balasan?.trim()) {
    const again = await askGemini(SYSTEM(settings, nowWib()), [...input, { text: 'PENTING: kolom balasan WAJIB diisi kalimat balasan untuk customer.' }])
    if (again?.balasan?.trim()) ai = again
  }
  if (!ai) {
    // Dicatat untuk dicoba ulang (lihat retryPending); pemberitahuan & balasan cadangan hanya saat pertama gagal
    await db.query("UPDATE wa_messages SET ai_json = JSON_OBJECT('ai_gagal', COALESCE(JSON_VALUE(ai_json, '$.ai_gagal'), 0) + 1) WHERE id = ?", [messageId])
    if (!retry) await aiUnavailable(c, messageId)
    return
  }

  await db.query('UPDATE wa_messages SET label = ?, ai_json = ? WHERE id = ?', [ai.label, JSON.stringify(ai).slice(0, 60000), messageId])
  // Label kontak mengikuti pesan masuk terbaru (pesan lama yang selesai diproses belakangan tidak menimpa)
  await db.query("UPDATE wa_contacts SET label = IF(EXISTS (SELECT 1 FROM wa_messages x WHERE x.contact_id = ? AND x.arah = 'in' AND x.id > ?), label, ?), nama = COALESCE(nama, ?), alamat = COALESCE(alamat, ?) WHERE id = ?", [contactId, messageId, ai.label, ai.nama?.slice(0, 150) || null, ai.alamat?.slice(0, 500) || null, contactId])
  const who = contactName(c)
  const it = await itUsers()

  if (ai.label === 'janji_temu') {
    const j = ai.janji_temu ?? {}
    const jadwal = j.tanggal_jam && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(j.tanggal_jam) ? j.tanggal_jam.slice(0, 16).replace('T', ' ') + ':00' : null
    // Sales: pemegang prospek, lalu pemilik nomor WhatsApp yang dihubungi, lalu sales default
    const salesId = (c.prospect_id ? await prospectSales(Number(c.prospect_id)) : null) ?? (c.number_sales_id ? Number(c.number_sales_id) : null) ?? settings.default_sales_id
    let visitId: number | null = null
    if (jadwal && salesId) {
      const prospectId = await ensureProspect(c, ai, salesId)
      const [v] = await db.query<ResultSetHeader>('INSERT INTO visits SET ?', [{
        prospect_id: prospectId, customer_id: c.customer_id ?? null, sales_id: salesId, jenis: j.jenis ?? 'janji_temu', jadwal,
        tujuan: (j.keperluan || 'Janji temu dari WhatsApp').slice(0, 500), alamat: j.alamat?.slice(0, 500) ?? null, created_by: salesId,
      }])
      visitId = v.insertId
      await notifyUsers([salesId], 'Janji temu baru dari WhatsApp', `${who} · ${jadwal.slice(0, 16)}`, `wa:visit:${visitId}`, { page: 'Jadwal Visit', pageId: visitId })
    }
    const nomor = await nextTicketNumber()
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'janji_temu', judul: `Janji temu: ${who}`.slice(0, 200), detail: j.keperluan ?? null, jadwal, visit_id: visitId, assigned_to: salesId ?? null, status: visitId ? 'diproses' : 'baru' }])
    if (!visitId) await notifyUsers(it, 'Janji temu WhatsApp perlu dijadwalkan', `${who}${jadwal ? '' : ' · waktu belum jelas'}${salesId ? '' : ' · sales pemilik nomor belum diatur'}`, `wa:tk:${nomor}`)
  } else if (ai.label === 'komplain') {
    const k = ai.komplain ?? {}
    const nomorKc = await nextComplaintNumber()
    const tanggal = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
    const [kc] = await db.query<ResultSetHeader>('INSERT INTO customer_complaints SET ?', [{
      nomor: nomorKc, tanggal, customer_id: c.customer_id ?? null, customer_nama: String(c.customer_name || ai.perusahaan || who).slice(0, 255),
      kontak: `${who}${c.phone ? ` · ${c.phone}` : ''}`.slice(0, 150), channel: 'whatsapp', judul: (k.judul || 'Komplain dari WhatsApp').slice(0, 200),
      kategori: KATEGORI.includes(String(k.kategori)) ? k.kategori : 'lainnya', prioritas: PRIORITAS.includes(String(k.prioritas)) ? k.prioritas : 'normal',
      deskripsi: (k.deskripsi || m.teks || '-').slice(0, 5000), produk: k.produk?.slice(0, 255) ?? null, referensi: k.referensi?.slice(0, 150) ?? null,
    }])
    const nomor = await nextTicketNumber()
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'komplain', judul: (k.judul || `Komplain ${who}`).slice(0, 200), detail: k.deskripsi ?? null, complaint_id: kc.insertId, status: 'diproses' }])
    const [mgr] = await db.query<Row[]>("SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND (d.code = 'general_manager' OR (r.code = 'lead' AND d.code LIKE 'marketing%'))")
    await notifyUsers([...mgr.map((r) => Number(r.id)), ...it], 'Kendala customer baru dari WhatsApp', `${nomorKc} · ${who} · ${k.judul ?? ''}`, `wa:kc:${kc.insertId}`, { page: 'Kendala Customer', pageId: kc.insertId })
  } else if (ai.label === 'order_baru' && (ai.order?.nomor || ai.order?.ringkasan || m.media)) {
    // PO / revisi PO masuk: tiket untuk tim (input SO di Accurate tetap oleh tim)
    const nomor = await nextTicketNumber()
    const judul = `PO masuk${ai.order?.nomor ? ` ${ai.order.nomor}` : ''}: ${who}`
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'order', judul: judul.slice(0, 200), detail: ai.order?.ringkasan ?? ai.ringkasan_lampiran ?? m.teks ?? null, assigned_to: c.number_sales_id ?? null, status: 'baru' }])
    await notifyUsers([...it, c.number_sales_id ? Number(c.number_sales_id) : null], judul.slice(0, 120), String(ai.order?.ringkasan ?? ai.ringkasan_lampiran ?? '').slice(0, 200), `wa:po:${messageId}`)
  } else if (ai.minta_dokumen) {
    const nomor = await nextTicketNumber()
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'lainnya', judul: `Minta dokumen: ${ai.minta_dokumen}`.slice(0, 200), detail: m.teks ?? null, assigned_to: c.number_sales_id ?? null, status: 'baru' }])
  } else if (ai.label === 'status_order') {
    const nomor = await nextTicketNumber()
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'order', judul: `Tanya order${ai.order?.nomor ? ` ${ai.order.nomor}` : ''}: ${who}`.slice(0, 200), detail: ai.order?.pertanyaan ?? m.teks ?? null, status: ai.perlu_manusia ? 'baru' : 'selesai' }])
  } else if (ai.label === 'pembayaran' && (m.media || (typeof ai.pembayaran?.nominal === 'number' && ai.pembayaran.nominal > 0))) {
    // Hanya bukti / konfirmasi bayar yang dicatat untuk diverifikasi (bukan sekadar tanya rekening)
    const b = ai.pembayaran ?? {}
    const nominal = typeof b.nominal === 'number' && b.nominal > 0 ? b.nominal : null
    const match = await matchInvoice(nominal, c.customer_id ? Number(c.customer_id) : null)
    const [pay] = await db.query<ResultSetHeader>('INSERT INTO wa_payments SET ?', [{
      contact_id: contactId, message_id: messageId, nominal, tanggal: b.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(b.tanggal) ? b.tanggal : null,
      bank: b.bank?.slice(0, 80) ?? null, referensi: b.referensi?.slice(0, 120) ?? null, pengirim: b.pengirim?.slice(0, 150) ?? null,
      customer_id: match?.customer_id ?? c.customer_id ?? null, faktur_number: match?.number ?? null, faktur_owing: match?.owing ?? null,
    }])
    const nomor = await nextTicketNumber()
    await db.query('INSERT INTO wa_tickets SET ?', [{ nomor, contact_id: contactId, message_id: messageId, jenis: 'pembayaran', judul: `Konfirmasi bayar ${who}${nominal ? ` Rp ${nominal.toLocaleString('id-ID')}` : ''}`.slice(0, 200), detail: match ? `Cocok dengan faktur ${match.number}` : 'Belum cocok dengan faktur', status: 'baru' }])
    const [acct] = await db.query<Row[]>("SELECT u.id FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code = 'accounting'")
    await notifyUsers([...it, ...acct.map((r) => Number(r.id))], 'Bukti pembayaran WhatsApp perlu diverifikasi', `${who}${nominal ? ` · Rp ${nominal.toLocaleString('id-ID')}` : ''}${match ? ` · ${match.number}` : ''}`, `wa:pay:${pay.insertId}`)
  }

  if (ai.perlu_manusia) await notifyUsers(it, 'Chat WhatsApp perlu dibalas tim', `${who}: ${String(m.teks ?? '[gambar]').slice(0, 120)}`, `wa:human:${messageId}`)
  await autoReply(c, ai, contactId, isClosing(ai, m.teks))
}

// Pesan penutup singkat ("baik terima kasih", "oke siap", "makasih kak") tanpa pertanyaan baru
// Pesan dianggap penutup bila SEMUA katanya kata penutup / sapaan (maks 8 kata), atau AI menandainya penutup & pesannya pendek.
const CLOSING_WORDS = new Set(('baik oke ok okay okey siap sip iya ya yah noted mantap terima kasih terimakasih makasih thanks thank you thx tq ' +
  'ditunggu tunggu sama segera banyak sekali sebelumnya juga aja saja deh dong nih lah kak ka kakak bu ibu pak bapak mas mbak min admin gan sist').split(' '))
function isClosing(ai: AiResult, teks: unknown) {
  const t = String(teks ?? '').trim().toLowerCase()
  if (!t || t.includes('?') || t.length > 80) return false
  const words = t.replace(/[^a-z\s-]/g, ' ').replace(/(.)\1{2,}/g, '$1').replace(/(a|e)\1+$/gm, '$1').split(/[\s-]+/).filter(Boolean)
    .map((w) => w.replace(/(.)\1+$/, '$1')) // "yaa" -> "ya", "okee" -> "oke"
  if (words.length && words.length <= 8 && words.every((w) => CLOSING_WORDS.has(w))) return true
  return ai.penutup === true && t.length <= 40
}

// Balasan otomatis: setiap pesan customer dibalas bila diaktifkan untuk nomornya dan AI tidak dijeda untuk kontak ini.
// Perlu manusia (harga, nego, kepastian stok / kirim, marah): tim diberi notifikasi; AI mengirim balasan penahan
// yang menyesuaikan percakapan ("akan dibantu tim", tanpa janji harga). Tim bisa menekan Jeda AI untuk mengambil alih.
// Boleh membalas otomatis: aktif untuk nomornya, AI tidak dijeda, bukan opt-out,
// dan tim tidak sedang membalas sendiri (dari HP / inbox) dalam 3 menit terakhir (AI tidak ikut menyela),
// kecuali pesan penutup singkat (terima kasih / oke / siap): tetap dibalas singkat agar chat tidak menggantung
async function canAutoReply(c: Row, closing = false) {
  if (!c.number_auto_reply || c.ai_paused || c.opt_out) return false
  if (closing) return true
  const [[team]] = await db.query<Row[]>("SELECT 1 FROM wa_messages WHERE contact_id = ? AND arah = 'out' AND sumber IN ('hp', 'manual') AND created_at > NOW() - INTERVAL 3 MINUTE LIMIT 1", [c.id])
  return !team
}

// AI tidak tersedia (kuota / server Gemini sibuk setelah dicoba ulang): tim diberi tahu, customer diberi balasan singkat
// (paling sering sekali per 15 menit per kontak) agar tidak dibiarkan tanpa jawaban.
const AI_DOWN_REPLY = 'Baik Kak, pesannya sudah kami terima. Mohon ditunggu sebentar ya, segera kami bantu 🙏🏻'
// Pesan masuk yang gagal diproses AI (kuota / server sibuk) dicoba ulang tiap 2 menit oleh gateway, maks 6x dalam 2 jam.
// Bila berhasil: label, tiket (mis. Kendala Customer) terbentuk dan customer menerima jawaban sebenarnya.
export async function retryPending() {
  const [rows] = await db.query<Row[]>(
    `SELECT id, contact_id FROM wa_messages WHERE arah = 'in' AND sumber = 'customer' AND label IS NULL AND created_at > NOW() - INTERVAL 2 HOUR
     AND (JSON_VALUE(ai_json, '$.ai_gagal') < 6 OR (ai_json IS NULL AND created_at < NOW() - INTERVAL 3 MINUTE))
     AND created_at < NOW() - INTERVAL 1 MINUTE ORDER BY id LIMIT 5`,
  )
  for (const r of rows) await processInbound(Number(r.contact_id), Number(r.id), true)
  return rows.length
}

async function aiUnavailable(c: Row, messageId: number) {
  const it = await itUsers()
  await notifyUsers(it, 'AI sedang tidak tersedia, chat perlu dibalas tim', `${contactName(c)} (via ${c.number_nama ?? 'WhatsApp'})`, `wa:aidown:${messageId}`)
  if (!(await canAutoReply(c))) return
  const [[sent]] = await db.query<Row[]>("SELECT 1 FROM wa_messages WHERE contact_id = ? AND arah = 'out' AND teks = ? AND created_at > NOW() - INTERVAL 15 MINUTE LIMIT 1", [c.id, AI_DOWN_REPLY])
  if (!sent) await sendToContact(Number(c.id), AI_DOWN_REPLY, 'ai', null).catch((e) => console.error('[wa-agent] balas cadangan', (e as Error).message))
}

// AI tetap tidak menulis balasan (setelah diminta ulang): pakai balasan penahan standar agar customer tetap dijawab
const HOLD_REPLY = 'Baik Kak, untuk hal tersebut kami cek dulu ke tim terkait ya. Mohon ditunggu sebentar, segera kami kabari 🙏🏻'
async function autoReply(c: Row, ai: AiResult, contactId: number, closing = false) {
  if (!(await canAutoReply(c, closing))) return
  const reply = ai.balasan?.trim() || HOLD_REPLY
  if (reply) {
    await sendToContact(contactId, reply.slice(0, 2000), 'ai', null).catch((e) => console.error('[wa-agent] balas', (e as Error).message))
    if (ai.kirim_rekening && !ai.perlu_manusia) {
      const jenis = await rekeningFor(c.customer_id ? Number(c.customer_id) : null)
      await sendRekening(contactId, jenis, 'ai', null).catch(async (e) => {
        console.error('[wa-agent] rekening', (e as Error).message)
        await notifyUsers(await itUsers(), 'Info rekening gagal dikirim otomatis', `${contactName(c)}: ${(e as Error).message}`, `wa:rek:${contactId}:${Date.now()}`)
      })
    }
  }
}

// Isi permintaan ke AI: konteks kontak + data Accurate + produk customer + 20 pesan terakhir, lalu pesan terbaru & lampirannya
const AI_MIME = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf|audio\/|video\/(mp4|mpeg|quicktime|webm|3gpp)|text\/)/
async function aiInput(c: Row, m: Row) {
  const contactId = Number(c.id)
  const [history] = await db.query<Row[]>(
    `SELECT arah, sumber, teks, media_mime, media_nama, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS t FROM wa_messages
     WHERE contact_id = ? AND id < ? ORDER BY id DESC LIMIT 20`, [contactId, m.id],
  )
  const [products] = c.customer_id
    ? await db.query<Row[]>(`SELECT p.nama, p.kode, p.jenis FROM customer_products p WHERE ${PRODUCT_OF_CUSTOMER} AND p.status <> 'nonaktif' ORDER BY p.updated_at DESC LIMIT 30`, [c.customer_id, c.customer_id])
    : [[] as Row[]]
  const file = (h: Row) => (h.media_mime ? `[${h.media_nama || (String(h.media_mime).startsWith('image/') ? 'gambar' : 'lampiran')}]` : '')
  const context = {
    // Nama (yang disebut customer / data customer & prospek, bukan nama profil WA) & alamat; null = belum diketahui, tanyakan di awal chat
    data_kontak: { nama: c.nama || c.customer_name || c.prospect_name || null, alamat: c.alamat || (c.customer_id ? 'customer terdaftar' : null), chat_pertama: !history.some((h) => h.arah === 'out') },
    kontak: { nama: contactName(c), nomor: c.phone, customer: c.customer_name ?? null, prospek: c.prospect_name ?? null, sumber_utm: c.utm_source ?? null, nomor_pap: c.number_nama ?? null },
    data_accurate: await accurateContext(c.customer_id ? Number(c.customer_id) : null),
    penawaran_harga: await quotationContext(c),
    produk_customer: products.map((p) => [p.nama, p.kode, p.jenis].filter(Boolean).join(' · ')),
    // Produk print umum + status stok (ready / kosong) dari Accurate (hanya baca)
    produk_print_umum: await generalProducts((await getSettings()).produk_umum),
    // Contoh balasan asli tim PAP yang paling mirip (menu Latih AI): tiru gayanya
    contoh_balasan_tim: await relevantExamples(String(m.teks ?? '')),
    riwayat: history.reverse().map((h) => `${h.t} ${h.arah === 'in' ? 'Customer' : `PAP${h.sumber === 'ai' ? ' (AI)' : ''}`}: ${[file(h), h.teks ?? ''].filter(Boolean).join(' ')}`),
  }
  const mime = String(m.media_mime ?? '')
  const lampiran = m.media_mime ? ` [lampiran: ${m.media_nama || mime}]` : ''
  const parts: Record<string, unknown>[] = [{ text: `Konteks: ${JSON.stringify(context)}\n\nPesan terbaru customer${lampiran}: ${m.teks ?? '(tanpa teks)'}` }]
  // Lampiran yang bisa dibaca AI (gambar, PDF, audio, video, teks); Word / Excel hanya nama file-nya
  if (m.media && AI_MIME.test(mime)) parts.push({ inlineData: { mimeType: mime, data: Buffer.from(m.media as Buffer).toString('base64') } })
  return parts
}

async function prospectSales(prospectId: number) {
  const [[p]] = await db.query<Row[]>('SELECT assigned_to, maintenance_to FROM prospects WHERE id = ?', [prospectId])
  return p ? Number(p.maintenance_to || p.assigned_to) || null : null
}

// ---------- Link UTM ----------
export const newLinkCode = () => randomBytes(5).toString('hex').toUpperCase().slice(0, 7)
// Nomor tujuan link: nomor yang dipilih (bila sudah pernah tersambung), atau nomor aktif lain yang tersambung
export async function waNumber(numberId: number) {
  const [rows] = await db.query<Row[]>('SELECT id, phone FROM wa_numbers WHERE aktif = 1 AND phone IS NOT NULL ORDER BY (id = ?) DESC, id', [numberId])
  return rows[0] ? String(rows[0].phone) : null
}

// ---------- Broadcast: antrian diambil gateway satu per satu (gateway yang mengatur jeda) ----------
export async function nextBroadcastItem(numberId: number) {
  const [[r]] = await db.query<Row[]>(
    `SELECT r.id, r.broadcast_id, r.contact_id, b.pesan, b.lampiran_nama, b.lampiran_mime, w.jid, w.nama, w.push_name, w.opt_out
     FROM wa_broadcast_recipients r JOIN wa_broadcasts b ON b.id = r.broadcast_id JOIN wa_contacts w ON w.id = r.contact_id
     WHERE r.status = 'antri' AND b.status = 'berjalan' AND b.number_id = ? ORDER BY r.broadcast_id, r.id LIMIT 1`, [numberId],
  )
  if (!r) {
    await db.query("UPDATE wa_broadcasts b SET status = 'selesai', finished_at = NOW() WHERE status = 'berjalan' AND number_id = ? AND NOT EXISTS (SELECT 1 FROM wa_broadcast_recipients r WHERE r.broadcast_id = b.id AND r.status = 'antri')", [numberId])
    return null
  }
  if (r.opt_out) {
    await db.query("UPDATE wa_broadcast_recipients SET status = 'lewat', error = 'opt-out' WHERE id = ?", [r.id])
    return nextBroadcastItem(numberId)
  }
  const nama = String(r.nama || r.push_name || '').trim()
  // {nama} diganti nama kontak; tiap pesan diberi cara berhenti
  const body = String(r.pesan ?? '').replace(/\{nama\}/gi, nama || 'Bapak/Ibu').trim()
  const text = `${body ? `${body}\n\n` : ''}_Balas STOP bila tidak ingin menerima info ini._`
  // Lampiran tidak ikut di sini; gateway mengambilnya sekali lewat /api/wa/outbox/media/<broadcast_id>
  const media = r.lampiran_mime ? { mime: String(r.lampiran_mime), name: (r.lampiran_nama as string | null) ?? null } : null
  return { id: Number(r.id), broadcast_id: Number(r.broadcast_id), contact_id: Number(r.contact_id), jid: String(r.jid), text, media }
}

// Kirim uji broadcast ke satu nomor (mis. nomor tim sendiri) lewat nomor pengirim broadcast, sebelum dikirim ke semua penerima
export async function sendBroadcastTest(broadcastId: number, phone: string, userId: number) {
  const [[b]] = await db.query<Row[]>('SELECT number_id, pesan, lampiran, lampiran_nama, lampiran_mime FROM wa_broadcasts WHERE id = ?', [broadcastId])
  if (!b) fail(404, 'Broadcast tidak ditemukan.')
  const contactId = await upsertContact(Number(b!.number_id), `${phone}@s.whatsapp.net`, phone, null)
  const c = await loadContact(contactId)
  const nama = String(c.nama || c.customer_name || c.prospect_name || c.push_name || '').trim()
  const body = String(b!.pesan ?? '').replace(/\{nama\}/gi, nama || 'Bapak/Ibu').trim()
  const text = `${body ? `${body}\n\n` : ''}_Balas STOP bila tidak ingin menerima info ini._`
  const media = b!.lampiran ? { mime: String(b!.lampiran_mime), name: (b!.lampiran_nama as string | null) ?? null, base64: Buffer.from(b!.lampiran as Buffer).toString('base64') } : null
  await saveSetting('nomor_uji', phone)
  await sendToContact(contactId, text, 'manual', userId, media)
}

export async function broadcastResult(recipientId: number, ok: boolean, waId: string | null, error: string | null) {
  const [[r]] = await db.query<Row[]>('SELECT broadcast_id, contact_id FROM wa_broadcast_recipients WHERE id = ?', [recipientId])
  if (!r) return
  await db.query('UPDATE wa_broadcast_recipients SET status = ?, error = ?, sent_at = NOW() WHERE id = ?', [ok ? 'terkirim' : 'gagal', error?.slice(0, 255) ?? null, recipientId])
  await db.query('UPDATE wa_broadcasts SET terkirim = terkirim + ?, gagal = gagal + ? WHERE id = ?', [ok ? 1 : 0, ok ? 0 : 1, r.broadcast_id])
  if (ok) {
    const [[b]] = await db.query<Row[]>('SELECT pesan, lampiran_nama, lampiran_mime FROM wa_broadcasts WHERE id = ?', [r.broadcast_id])
    // Lampiran broadcast tidak disalin ke tiap pesan (hemat ruang); cukup nama file-nya
    await db.query("INSERT IGNORE INTO wa_messages (contact_id, wa_id, arah, sumber, teks, media_mime, media_nama, status) VALUES (?, ?, 'out', 'broadcast', ?, ?, ?, 'terkirim')", [r.contact_id, waId, b?.pesan || null, b?.lampiran_mime ?? null, b?.lampiran_nama ?? null])
    await db.query('UPDATE wa_contacts SET last_message_at = NOW() WHERE id = ?', [r.contact_id])
  }
}
