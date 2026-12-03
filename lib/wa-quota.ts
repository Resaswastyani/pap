// Pengaman nomor WhatsApp untuk broadcast / sapa prospek:
// - kuota per jam & per 24 jam per nomor, menghitung SEMUA pesan keluar (inbox, AI, follow-up, broadcast, dan blasting manual dari HP)
// - broadcast hanya di jam kerja kantor (pengaturan jam_kerja, WIB)
// - jeda darurat bila 5 pesan broadcast gagal beruntun (tanda nomor mulai dibatasi WhatsApp)
import type { RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'

type Row = RowDataPacket & Record<string, unknown>
export const JAM_KERJA_DEFAULT = '1-5 09:00-17:00\n6 09:00-14:00'
const NAMA_HARI = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']

type Slot = { hari: number[]; mulai: number; selesai: number } // menit sejak 00:00
export function parseJamKerja(text: string): Slot[] {
  const slots: Slot[] = []
  for (const line of (text || JAM_KERJA_DEFAULT).split(/\r?\n/)) {
    const m = line.trim().match(/^(\d)(?:-(\d))?\s+(\d{1,2})[.:](\d{2})\s*-\s*(\d{1,2})[.:](\d{2})$/)
    if (!m) continue
    const a = Number(m[1]), b = Number(m[2] ?? m[1])
    const hari: number[] = []
    for (let d = a; d <= b && d <= 7; d++) hari.push(d)
    slots.push({ hari, mulai: Number(m[3]) * 60 + Number(m[4]), selesai: Number(m[5]) * 60 + Number(m[6]) })
  }
  return slots.length ? slots : parseJamKerja(JAM_KERJA_DEFAULT)
}

// Waktu WIB sekarang: hari (1 = Senin) & menit
function wibNow(at = Date.now()) {
  const d = new Date(at + 7 * 3600e3)
  return { hari: d.getUTCDay() || 7, menit: d.getUTCHours() * 60 + d.getUTCMinutes(), date: d }
}

// Dalam jam kerja? Bila tidak: berapa menit lagi sampai jam kerja berikutnya
export function officeStatus(jamKerja: string, at = Date.now()) {
  const slots = parseJamKerja(jamKerja)
  const now = wibNow(at)
  if (slots.some((s) => s.hari.includes(now.hari) && now.menit >= s.mulai && now.menit < s.selesai)) return { buka: true, tungguMenit: 0 }
  for (let add = 0; add <= 7 * 1440; add += 15) {
    const t = wibNow(at + add * 60000)
    if (slots.some((s) => s.hari.includes(t.hari) && t.menit >= s.mulai && t.menit < s.selesai)) return { buka: false, tungguMenit: add }
  }
  return { buka: false, tungguMenit: 60 }
}

export function jamKerjaText(jamKerja: string) {
  return parseJamKerja(jamKerja).map((s) => {
    const h = s.hari.length > 1 ? `${NAMA_HARI[s.hari[0]]}–${NAMA_HARI[s.hari[s.hari.length - 1]]}` : NAMA_HARI[s.hari[0]]
    const j = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`
    return `${h} ${j(s.mulai)}–${j(s.selesai)}`
  }).join(', ')
}

// Pemakaian kuota nomor: semua pesan keluar 1 jam & 24 jam terakhir (dan berapa yang dari HP)
export async function quotaUsage(numberId: number) {
  const [[u]] = await db.query<Row[]>(
    `SELECT SUM(m.created_at > NOW() - INTERVAL 1 HOUR) AS jam, COUNT(*) AS hari, SUM(m.sumber = 'hp') AS hp,
       DATE_FORMAT(MIN(CASE WHEN m.created_at > NOW() - INTERVAL 1 HOUR THEN m.created_at END) + INTERVAL 1 HOUR, '%Y-%m-%d %H:%i:%s') AS pulih_jam,
       DATE_FORMAT(MIN(m.created_at) + INTERVAL 24 HOUR, '%Y-%m-%d %H:%i:%s') AS pulih_hari
     FROM wa_messages m JOIN wa_contacts w ON w.id = m.contact_id
     WHERE w.number_id = ? AND m.arah = 'out' AND (m.status IS NULL OR m.status <> 'gagal') AND m.created_at > NOW() - INTERVAL 24 HOUR`, [numberId],
  )
  return { jam: Number(u?.jam) || 0, hari: Number(u?.hari) || 0, hp: Number(u?.hp) || 0, pulihJam: (u?.pulih_jam as string | null) ?? null, pulihHari: (u?.pulih_hari as string | null) ?? null }
}

// Bolehkah nomor ini mengirim pesan broadcast sekarang? Bila tidak: alasan & kapan dicoba lagi
export async function canBroadcastNow(numberId: number, jamKerja: string) {
  const [[n]] = await db.query<Row[]>(
    "SELECT id, nama, aktif, boleh_broadcast, kuota_jam, kuota_hari, DATE_FORMAT(jeda_sampai, '%Y-%m-%d %H:%i:%s') AS jeda_sampai, jeda_alasan, (jeda_sampai > NOW()) AS dijeda FROM wa_numbers WHERE id = ?", [numberId],
  )
  if (!n || !n.aktif || !n.boleh_broadcast) return { boleh: false, alasan: 'Nomor tidak diizinkan untuk broadcast', sampai: null as string | null, usage: null }
  const usage = await quotaUsage(numberId)
  if (Number(n.dijeda)) return { boleh: false, alasan: String(n.jeda_alasan ?? 'Dijeda otomatis'), sampai: n.jeda_sampai as string, usage }
  const office = officeStatus(jamKerja)
  if (!office.buka) {
    const sampai = new Date(Date.now() + 7 * 3600e3 + office.tungguMenit * 60000).toISOString().slice(0, 16).replace('T', ' ')
    return { boleh: false, alasan: 'Di luar jam kerja', sampai, usage }
  }
  if (usage.hari >= Number(n.kuota_hari)) return { boleh: false, alasan: `Kuota 24 jam terpakai ${usage.hari}/${n.kuota_hari}${usage.hp ? ` (${usage.hp} dari HP)` : ''}`, sampai: usage.pulihHari, usage }
  if (usage.jam >= Number(n.kuota_jam)) return { boleh: false, alasan: `Kuota 1 jam terpakai ${usage.jam}/${n.kuota_jam}`, sampai: usage.pulihJam, usage }
  return { boleh: true, alasan: null, sampai: null, usage, sisa: Math.min(Number(n.kuota_hari) - usage.hari, Number(n.kuota_jam) - usage.jam) }
}

// Setelah pesan broadcast gagal: 5 gagal beruntun di nomor ini -> broadcast nomor ini dijeda (tanda dibatasi WhatsApp)
export async function checkFailStreak(numberId: number) {
  const [rows] = await db.query<Row[]>(
    `SELECT r.status FROM wa_broadcast_recipients r JOIN wa_broadcasts b ON b.id = r.broadcast_id
     WHERE b.number_id = ? AND r.status IN ('terkirim', 'gagal') ORDER BY r.sent_at DESC, r.id DESC LIMIT 5`, [numberId],
  )
  if (rows.length < 5 || rows.some((r) => r.status !== 'gagal')) return false
  await db.query("UPDATE wa_numbers SET jeda_sampai = NOW() + INTERVAL 6 HOUR, jeda_alasan = '5 pesan gagal beruntun, kemungkinan dibatasi WhatsApp' WHERE id = ?", [numberId])
  await db.query("UPDATE wa_broadcasts SET status = 'draft' WHERE number_id = ? AND status = 'berjalan'", [numberId])
  return true
}
