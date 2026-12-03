// "Latih AI" untuk AI Agent WhatsApp: contoh balasan asli tim PAP (few-shot).
// Setiap pesan masuk, contoh yang paling mirip dipilih lalu disertakan ke AI agar meniru gaya bahasa tim.
import type { RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'

type Row = RowDataPacket & Record<string, unknown>
export type ExampleSource = 'koreksi' | 'tim' | 'impor' | 'manual'

// Kata umum yang tidak membantu mencari contoh yang mirip
const STOP = new Set(('yang dan di ke dari untuk ini itu ya yaa kak bu pak ibu bapak mas mbak saya aku kami kita ada apa bisa mau tidak ga gak ' +
  'nggak sudah udah juga dengan atau akan jadi pada dong deh nih lah sih kan aja saja tolong mohon terima kasih makasih baik oke ok siap').split(' '))
const tokens = (t: string) => new Set(
  t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)),
)

// Contoh paling mirip dengan pesan customer (kata yang sama), koreksi diutamakan; ditambah beberapa koreksi terbaru sebagai gaya umum
export async function relevantExamples(text: string, limit = 8) {
  const [rows] = await db.query<Row[]>('SELECT id, pertanyaan, balasan, sumber FROM wa_examples WHERE aktif = 1 ORDER BY id DESC LIMIT 2000')
  if (!rows.length) return []
  const q = tokens(text)
  const scored = rows.map((r) => {
    const t = tokens(String(r.pertanyaan))
    let hit = 0
    for (const w of q) if (t.has(w)) hit++
    const score = (q.size ? hit / Math.sqrt(q.size * Math.max(t.size, 1)) : 0) + (r.sumber === 'koreksi' ? 0.15 : 0)
    return { r, score }
  })
  const best = scored.filter((x) => x.score > 0.1).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.r)
  // Gaya umum: koreksi terbaru (walau tidak mirip) agar AI tetap mengikuti arahan tim
  for (const r of rows.filter((x) => x.sumber === 'koreksi').slice(0, 3)) if (!best.includes(r) && best.length < limit + 3) best.push(r)
  return best.map((r) => ({ customer: String(r.pertanyaan).slice(0, 400), pap: String(r.balasan).slice(0, 600) }))
}

// ---------- Impor export chat WhatsApp (.txt) ----------
// Baris pesan: "27/04/26 09.42 - Nama: isi" (juga format "[27/04/26, 09.42.11] Nama: isi" / "27/04/2026, 09:42 - Nama: isi").
const LINE = /^\[?(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}),?\s+(\d{1,2}[.:]\d{2}(?:[.:]\d{2})?)\]?\s*(?:-\s*)?([^:]{1,80}):\s?(.*)$/
const SKIP = /(<Media tidak disertakan>|<Media omitted>|\(file terlampir\)|file attached|Pesan ini dihapus|This message was deleted|<Pesan ini diedit>|Panggilan suara|Missed voice call|end-to-end)/i

// Waktu pesan (menit) dari tanggal d/m/y dan jam hh.mm — untuk memisahkan percakapan yang berbeda hari / jam
function minutesOf(date: string, time: string) {
  const [d, m, y] = date.split(/[/.-]/).map(Number)
  const [hh, mm] = time.split(/[.:]/).map(Number)
  return Date.UTC(y < 100 ? 2000 + y : y, m - 1, d, hh, mm) / 60000
}

export function parseChatExport(raw: string) {
  const msgs: { name: string; text: string; at: number }[] = []
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const m = line.replace(/^‎/, '').match(LINE)
    if (m) msgs.push({ name: m[3].trim(), text: m[4], at: minutesOf(m[1], m[2]) })
    else if (msgs.length) msgs[msgs.length - 1].text += `\n${line}`
  }
  const senders = [...new Set(msgs.map((m) => m.name))]
  return { msgs, senders }
}

const clean = (t: string) => t.split('\n').map((l) => l.trim()).filter((l) => l && !SKIP.test(l) && !/\.(pdf|jpe?g|png|mp4|opus|docx?|xlsx?|vcf)$/i.test(l)).join('\n').trim()

// Pasangan "pesan customer -> balasan tim PAP" (pesan berurutan dari pengirim yang sama digabung)
export function chatPairs(raw: string, papName: string, max = 400) {
  const { msgs } = parseChatExport(raw)
  // Pesan beruntun dari pengirim yang sama digabung bila jaraknya <= 30 menit
  const blocks: { pap: boolean; text: string; start: number; end: number }[] = []
  for (const m of msgs) {
    const pap = m.name === papName
    const text = clean(m.text)
    if (!text) continue
    const last = blocks[blocks.length - 1]
    if (last && last.pap === pap && m.at - last.end <= 30) { last.text += `\n${text}`; last.end = m.at }
    else blocks.push({ pap, text, start: m.at, end: m.at })
  }
  const pairs: { pertanyaan: string; balasan: string }[] = []
  const seen = new Set<string>()
  for (let i = 1; i < blocks.length && pairs.length < max; i++) {
    // balasan tim yang dikirim <= 3 jam setelah pesan customer
    if (!blocks[i].pap || blocks[i - 1].pap || blocks[i].start - blocks[i - 1].end > 180) continue
    const pertanyaan = blocks[i - 1].text.slice(-500)
    const balasan = blocks[i].text.slice(0, 800)
    if (pertanyaan.length < 2 || balasan.length < 2) continue
    const key = `${pertanyaan.toLowerCase()}|${balasan.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    pairs.push({ pertanyaan, balasan })
  }
  return pairs
}
