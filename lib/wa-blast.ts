// Broadcast / sapa prospek yang aman untuk nomor WhatsApp: penjaga kuota & jam kerja di antrian gateway,
// peringatan blasting manual dari HP, personalisasi AI per penerima, dan daftar calon penerima (hanya kontak yang pernah chat).
import type { RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'
import { CRM_CASE } from '@/lib/customers'
import { sectorSql } from '@/lib/sectors'
import { getSettings, itUsers, nextBroadcastItem, notifyUsers } from '@/lib/wa-agent'
import { aiText } from '@/lib/wa-followup'
import { canBroadcastNow, checkFailStreak } from '@/lib/wa-quota'

type Row = RowDataPacket & Record<string, unknown>
const FOOTER = '\n\n_Balas STOP bila tidak ingin menerima info ini._'

// Antrian untuk gateway: pesan berikutnya bila nomor boleh mengirim sekarang, selain itu lama menunggu (detik)
export async function nextSafeItem(numberId: number) {
  const s = await getSettings()
  const g = await canBroadcastNow(numberId, s.jam_kerja)
  if (g.usage) await warnManualBlast(numberId, g.usage.hp)
  if (!g.boleh) {
    const sampai = g.sampai ? new Date(`${g.sampai.replace(' ', 'T')}+07:00`).getTime() : Date.now() + 900_000
    return { item: null, jeda: s.broadcast_jeda_detik, tunggu: Math.max(60, Math.round((sampai - Date.now()) / 1000)), alasan: g.alasan }
  }
  const item = await nextBroadcastItem(numberId)
  if (item) item.text = await personalize(item.broadcast_id, item.contact_id, item.text)
  return { item, jeda: s.broadcast_jeda_detik, tunggu: null, alasan: null }
}

// Blasting manual dari HP melewati kuota harian: beri tahu IT sekali sehari per nomor
async function warnManualBlast(numberId: number, hp: number) {
  const [[n]] = await db.query<Row[]>('SELECT nama, kuota_hari FROM wa_numbers WHERE id = ?', [numberId])
  if (!n || hp < Number(n.kuota_hari)) return
  const hari = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  await notifyUsers(await itUsers(), `${n.nama}: ${hp} pesan dari HP dalam 24 jam`, `Melewati batas aman ${n.kuota_hari}/hari. Broadcast SIMPAP di nomor ini ditahan; kurangi blasting manual agar nomor tidak diblokir WhatsApp.`, `wa:hp:${numberId}:${hari}`)
}

// Setelah hasil kirim: gagal beruntun -> jeda darurat + notifikasi
export async function afterBroadcastResult(recipientId: number, ok: boolean) {
  if (ok) return
  const [[r]] = await db.query<Row[]>('SELECT b.number_id, n.nama FROM wa_broadcast_recipients r JOIN wa_broadcasts b ON b.id = r.broadcast_id JOIN wa_numbers n ON n.id = b.number_id WHERE r.id = ?', [recipientId])
  if (r && (await checkFailStreak(Number(r.number_id)))) {
    await notifyUsers(await itUsers(), `Broadcast ${r.nama} dijeda otomatis`, '5 pesan gagal beruntun, kemungkinan nomor sedang dibatasi WhatsApp. Broadcast dihentikan 6 jam; cek koneksi nomor sebelum melanjutkan.', `wa:failstreak:${r.number_id}:${Date.now()}`)
  }
}

// Personalisasi AI per penerima (bila diaktifkan di broadcast): makna sama, kalimat sedikit berbeda, sapa nama
async function personalize(broadcastId: number, contactId: number, text: string) {
  const [[b]] = await db.query<Row[]>('SELECT personalisasi FROM wa_broadcasts WHERE id = ?', [broadcastId])
  if (!b?.personalisasi) return text
  const body = text.endsWith(FOOTER) ? text.slice(0, -FOOTER.length) : text
  const [[c]] = await db.query<Row[]>(
    `SELECT COALESCE(w.nama, cu.name, pr.nama_usaha, w.push_name) AS nama, cu.id AS customer_id FROM wa_contacts w
     LEFT JOIN customers cu ON cu.id = w.customer_id LEFT JOIN prospects pr ON pr.id = w.prospect_id WHERE w.id = ?`, [contactId],
  )
  const [prod] = c?.customer_id
    ? await db.query<Row[]>('SELECT nama FROM customer_products WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 3', [c.customer_id])
    : [[] as Row[]]
  const out = await aiText(`Tulis ulang pesan WhatsApp promosi berikut agar terasa personal untuk satu penerima, dari admin Marketing PT Pandawa Amerta Packindo.
Aturan: makna, penawaran, angka, tanggal & link HARUS sama persis; jangan menambah fakta / janji baru; panjang kurang lebih sama; susunan kalimat boleh sedikit berbeda; sapa nama penerima bila ada; gaya chat santai-sopan; boleh 1 emoji.
Penerima: ${String(c?.nama ?? '')}${prod.length ? ` (biasa memesan: ${prod.map((p) => String(p.nama)).join(', ')})` : ''}
Pesan asli:
${body}
Balas hanya isi pesannya.`)
  return `${out?.trim() || body}${FOOTER}`
}

// Calon penerima: kontak yang pernah chat ke nomor pengirim (bukan STOP), dengan filter dari data SIMPAP
export type CandidateFilter = { numberId: number; q?: string; label?: string; jenis?: string; sektor?: string; crm?: string; diamHari?: number }
export async function candidates(f: CandidateFilter) {
  const where = ['w.number_id = ?', 'w.opt_out = 0', 'w.last_in_at IS NOT NULL', "w.jid NOT LIKE '%@g.us'"]
  const args: unknown[] = [f.numberId]
  if (f.q) {
    where.push('(w.nama LIKE ? OR w.push_name LIKE ? OR w.phone LIKE ? OR c.name LIKE ? OR pr.nama_usaha LIKE ?)')
    args.push(...Array(5).fill(`%${f.q}%`))
  }
  if (f.label) {
    where.push('w.label = ?')
    args.push(f.label)
  }
  if (f.jenis === 'customer') where.push('w.customer_id IS NOT NULL')
  if (f.jenis === 'prospek') where.push('w.customer_id IS NULL AND w.prospect_id IS NOT NULL')
  if (f.jenis === 'baru') where.push('w.customer_id IS NULL AND w.prospect_id IS NULL')
  if (f.diamHari) {
    where.push('w.last_message_at < NOW() - INTERVAL ? DAY')
    args.push(f.diamHari)
  }
  const [rows] = await db.query<Row[]>(
    `SELECT * FROM (
       SELECT w.id, w.phone, COALESCE(w.nama, c.name, pr.nama_usaha, w.push_name, w.phone) AS nama, w.label,
         DATE_FORMAT(w.last_message_at, '%Y-%m-%d') AS terakhir, c.name AS customer, pr.nama_usaha AS prospek, pr.status AS prospek_status,
         LOWER(IF(c.id IS NULL, pr.sektor, ${sectorSql('c.category')})) AS sektor, IF(c.id IS NULL, NULL, ${CRM_CASE}) AS crm
       FROM wa_contacts w
       LEFT JOIN customers c ON c.id = w.customer_id
       LEFT JOIN (SELECT customer_accurate_id, COUNT(*) AS order_count, MAX(trans_date) AS last_order FROM accurate_sales_invoices GROUP BY customer_accurate_id) s ON s.customer_accurate_id = c.accurate_id
       LEFT JOIN prospects pr ON pr.id = w.prospect_id
       WHERE ${where.join(' AND ')}
     ) x WHERE (? = '' OR x.sektor = LOWER(?)) AND (? = '' OR x.crm = ? OR (? = 'nonaktif' AND x.crm LIKE '%nonaktif'))
     ORDER BY x.terakhir DESC LIMIT 2000`,
    [...args, f.sektor ?? '', f.sektor ?? '', f.crm ?? '', f.crm ?? '', f.crm ?? ''],
  )
  return rows
}
