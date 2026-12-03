// Follow-up quotation lewat AI Agent WhatsApp.
// Quotation berstatus Dikirim yang belum direspons customer: draft follow-up ke-1 (hari ke-3) & ke-2 (hari ke-7) ditulis AI,
// tim menyetujui (Kirim / Lewati). Draft batal sendiri bila customer membalas, status quotation berubah, atau kedaluwarsa.
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { fail } from '@/lib/api'
import { db } from '@/lib/db'
import { normalizePhone } from '@/lib/marketing'
import { itUsers, notifyUsers, sendToContact, upsertContact } from '@/lib/wa-agent'
import { relevantExamples } from '@/lib/wa-train'

type Row = RowDataPacket & Record<string, unknown>
const PAGE = 'AI Agent WhatsApp'

async function settings() {
  const [rows] = await db.query<Row[]>("SELECT k, v FROM wa_settings WHERE k IN ('followup_aktif', 'followup_hari')")
  const m = new Map(rows.map((r) => [String(r.k), String(r.v ?? '')]))
  const [d1, d2] = (m.get('followup_hari') || '3,7').split(',').map((x) => Math.max(1, Number(x) || 0))
  return { aktif: m.get('followup_aktif') !== '0', hari1: d1 || 3, hari2: Math.max(d2 || 7, (d1 || 3) + 1) }
}

// ---------- Teks follow-up (AI, cadangan template) ----------
export async function aiText(prompt: string) {
  const key = process.env.GEMINI_API_KEY
  if (!key) return null
  for (const model of new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])) {
    // aislop-ignore-next-line hardcoded-url -- endpoint resmi Gemini (sama dengan PAP AI)
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.5, maxOutputTokens: 300 } }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    if (!res?.ok) continue
    const json = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim()
    if (text) return text.replace(/^["']|["']$/g, '').replace(/\s*\n+\s*/g, ' ').slice(0, 1000)
  }
  return null
}

const tgl = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })

async function draftText(q: Row, produk: string, ke: number) {
  const nama = String(q.kontak || q.kepada || '').trim()
  const berlaku = tgl(String(q.berlaku_sampai))
  // Gaya bahasa mengikuti contoh balasan tim (menu Latih AI)
  const contoh = (await relevantExamples('penawaran harga sudah diterima kabari follow up', 4)).map((e) => `- ${e.pap.replace(/\n/g, ' ')}`).join('\n')
  const prompt = `Tulis SATU pesan WhatsApp follow-up penawaran harga dari admin Marketing PT Pandawa Amerta Packindo (produsen kemasan plastik) ke customer yang SUDAH kenal PAP.
Aturan: seperti chat manusia, MAKSIMAL 2 kalimat pendek dalam satu paragraf (tanpa baris kosong), sapa dengan nama ("Bu/Pak/Kak <nama>" bila cocok), boleh 1 emoji 🙏🏻.
JANGAN memperkenalkan diri, JANGAN "semoga sehat selalu", JANGAN sapaan waktu (pagi/siang), JANGAN sebut harga, jangan terlalu formal.
${contoh ? `Contoh gaya chat tim PAP (tiru nadanya, bukan isinya):\n${contoh}\n` : ''}
Data: penerima ${nama || 'customer'} (${String(q.kepada)}), nomor penawaran ${String(q.nomor)}, produk ${produk}, berlaku sampai ${berlaku}.
${ke === 1 ? 'Ini follow-up pertama: tanyakan apakah penawaran sudah diterima / ada yang perlu dijelaskan atau disesuaikan.' : 'Ini follow-up kedua (pengingat): ingatkan kembali dengan halus bahwa penawaran masih berlaku sampai tanggal tsb dan tawarkan bantuan bila ada penyesuaian.'}
Balas hanya isi pesannya.`
  const ai = await aiText(prompt)
  if (ai) return ai
  const sapa = nama ? `Halo ${nama}` : 'Halo'
  return ke === 1
    ? `${sapa}, menindaklanjuti penawaran ${q.nomor} untuk ${produk} yang kami kirimkan, apakah sudah diterima? Bila ada yang perlu dijelaskan atau disesuaikan, silakan kabari kami ya 🙏🏻`
    : `${sapa}, kami ingin mengingatkan kembali penawaran ${q.nomor} untuk ${produk} yang masih berlaku sampai ${berlaku}. Bila ada pertanyaan, kami siap membantu ya 🙏🏻`
}

// Nomor WA pengirim: nomor aktif milik pembuat quotation (sales), lalu nomor aktif yang sudah tersambung
async function senderNumber(salesId: number) {
  const [[n]] = await db.query<Row[]>('SELECT id FROM wa_numbers WHERE aktif = 1 ORDER BY (sales_id = ?) DESC, (phone IS NULL), id LIMIT 1', [salesId])
  return n ? Number(n.id) : null
}

// Customer sudah membalas (di nomor PAP mana pun) setelah quotation dikirim?
async function repliedSince(phone: string, since: string) {
  const [[r]] = await db.query<Row[]>(
    "SELECT 1 FROM wa_messages m JOIN wa_contacts w ON w.id = m.contact_id WHERE RIGHT(w.phone, 10) = RIGHT(?, 10) AND m.arah = 'in' AND m.created_at > ? LIMIT 1", [phone, since],
  )
  return !!r
}

// ---------- Dijalankan berkala (gateway tiap 30 menit) atau tombol "Cek sekarang" ----------
export async function runFollowups() {
  const s = await settings()
  // Batalkan draft yang tidak relevan lagi
  await db.query(
    `UPDATE wa_followups f JOIN quotations q ON q.id = f.quotation_id SET f.status = 'batal',
       f.alasan = CASE WHEN q.status <> 'dikirim' THEN CONCAT('Status quotation: ', q.status)
                       WHEN DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY) < CURDATE() THEN 'Penawaran kedaluwarsa'
                       ELSE 'Customer sudah membalas' END
     WHERE f.status = 'draft' AND (q.status <> 'dikirim' OR DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY) < CURDATE()
       OR EXISTS (SELECT 1 FROM wa_messages m JOIN wa_contacts w ON w.id = m.contact_id WHERE RIGHT(w.phone, 10) = RIGHT(f.phone, 10) AND m.arah = 'in' AND m.created_at > q.sent_at))`,
  )
  if (!s.aktif) return 0
  const [qs] = await db.query<Row[]>(
    `SELECT q.id, q.nomor, q.kepada, q.kontak, q.whatsapp, q.telepon, q.created_by, DATE_FORMAT(q.sent_at, '%Y-%m-%d %H:%i:%s') AS sent_at,
       DATEDIFF(CURDATE(), DATE(q.sent_at)) AS hari, DATE_FORMAT(DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY), '%Y-%m-%d') AS berlaku_sampai,
       p.telepon AS prospect_tel, c.mobile_phone AS customer_hp
     FROM quotations q LEFT JOIN prospects p ON p.id = q.prospect_id LEFT JOIN customers c ON c.id = q.customer_id
     WHERE q.status = 'dikirim' AND q.sent_at IS NOT NULL AND q.sent_at > NOW() - INTERVAL 30 DAY
       AND DATE_ADD(q.tanggal, INTERVAL q.berlaku_hari DAY) >= CURDATE() AND DATEDIFF(CURDATE(), DATE(q.sent_at)) >= ?
     ORDER BY q.sent_at LIMIT 50`, [s.hari1],
  )
  let created = 0
  for (const q of qs) {
    if (created >= 10) break
    const phone = normalizePhone(q.whatsapp || q.telepon || q.prospect_tel || q.customer_hp || '')
    if (!phone || phone.length < 10 || (await repliedSince(phone, String(q.sent_at)))) continue
    const [prev] = await db.query<Row[]>('SELECT ke, status FROM wa_followups WHERE quotation_id = ?', [q.id])
    const st = new Map(prev.map((p) => [Number(p.ke), String(p.status)]))
    const hari = Number(q.hari)
    const ke = !st.has(1) ? 1 : ['terkirim', 'dilewati'].includes(st.get(1) ?? '') && !st.has(2) && hari >= s.hari2 ? 2 : 0
    if (!ke) continue
    const numberId = await senderNumber(Number(q.created_by))
    if (!numberId) continue
    const contactId = await upsertContact(numberId, `${phone}@s.whatsapp.net`, phone, null)
    const [items] = await db.query<Row[]>('SELECT nama_produk FROM quotation_items WHERE quotation_id = ? ORDER BY sort_order, id LIMIT 4', [q.id])
    const produk = items.map((i) => String(i.nama_produk)).join(', ') || 'produk yang ditawarkan'
    const pesan = await draftText(q, produk, ke)
    const [res] = await db.query<ResultSetHeader>(
      'INSERT IGNORE INTO wa_followups (quotation_id, ke, number_id, contact_id, phone, pesan) VALUES (?, ?, ?, ?, ?, ?)', [q.id, ke, numberId, contactId, phone, pesan],
    )
    if (!res.affectedRows) continue
    created++
    await notifyUsers([Number(q.created_by), ...(await itUsers())], `Follow-up ${q.nomor} siap dikirim`, `${q.kepada} · follow-up ke-${ke} (belum ada respon ${hari} hari)`, `wa:fu:${res.insertId}`, { page: PAGE })
  }
  return created
}

// ---------- Aksi tim ----------
async function loadDraft(id: number) {
  const [[f]] = await db.query<Row[]>("SELECT f.*, q.nomor FROM wa_followups f JOIN quotations q ON q.id = f.quotation_id WHERE f.id = ?", [id])
  if (!f) fail(404, 'Follow-up tidak ditemukan.')
  if (f!.status !== 'draft') fail(400, 'Follow-up ini sudah diproses.')
  return f!
}

export async function sendFollowup(id: number, userId: number, pesan?: string) {
  const f = await loadDraft(id)
  const text = (pesan?.trim() || String(f.pesan)).slice(0, 2000)
  const contactId = Number(f.contact_id) || (await upsertContact(Number(f.number_id), `${f.phone}@s.whatsapp.net`, String(f.phone), null))
  await sendToContact(contactId, text, 'manual', userId)
  await db.query("UPDATE wa_followups SET status = 'terkirim', pesan = ?, contact_id = ?, sent_at = NOW(), sent_by = ? WHERE id = ?", [text, contactId, userId, id])
  return String(f.nomor)
}

export async function skipFollowup(id: number, userId: number) {
  const f = await loadDraft(id)
  await db.query("UPDATE wa_followups SET status = 'dilewati', sent_by = ?, alasan = 'Dilewati tim' WHERE id = ?", [userId, id])
  return String(f.nomor)
}

// Customer membalas setelah follow-up terkirim: tandai & beri tahu sales pembuat quotation
export async function onCustomerReply(contactId: number, teks: string | null) {
  const [rows] = await db.query<Row[]>(
    `SELECT f.id, q.nomor, q.kepada, q.created_by FROM wa_followups f JOIN quotations q ON q.id = f.quotation_id JOIN wa_contacts w ON w.id = ?
     WHERE f.status = 'terkirim' AND f.replied_at IS NULL AND RIGHT(f.phone, 10) = RIGHT(w.phone, 10) AND f.sent_at > NOW() - INTERVAL 14 DAY`, [contactId],
  )
  for (const f of rows) {
    await db.query('UPDATE wa_followups SET replied_at = NOW() WHERE id = ?', [f.id])
    await notifyUsers([Number(f.created_by), ...(await itUsers())], `Customer membalas follow-up ${f.nomor}`, `${f.kepada}: ${String(teks ?? '[lampiran]').slice(0, 140)}`, `wa:fu-reply:${f.id}`, { page: PAGE })
  }
}
