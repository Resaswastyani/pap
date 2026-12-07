// "Latih AI" untuk AI Agent WhatsApp: contoh balasan asli tim PAP (few-shot).
// Setiap pesan masuk, contoh yang paling mirip dipilih lalu disertakan ke AI agar meniru gaya bahasa tim.
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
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

// Pesan otomatis WhatsApp Business (salam / di luar jam kantor) & info rekening bukan gaya tim: tidak dipelajari
const AUTO_TEXT = /- pesan otomatis -|kantor kami sudah tutup|No\.? ?Rek(ening)?\b|^\*Rekening /i
// Nomor HP di chat (milik customer / pihak lain) disamarkan agar tidak tersimpan di contoh;
// nominal rupiah juga disamarkan agar AI meniru cara menawar / menjelaskan, bukan menyebut harga lama
const maskPhone = (t: string) => t.replace(/(\+?62|\b0)8\d{7,12}\b/g, '08xx').replace(/Rp\.?\s?\d[\d.,]*/gi, 'Rp [nominal]')
const clean = (t: string) => (AUTO_TEXT.test(t) ? '' : maskPhone(t.split('\n').map((l) => l.trim()).filter((l) => l && !SKIP.test(l) && !/\.(pdf|jpe?g|png|mp4|opus|docx?|xlsx?|vcf)$/i.test(l)).join('\n').trim()))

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

// ---------- Belajar otomatis dari balasan tim (tiap hari) ----------
const IS_SYSTEM_TEXT = /^\*Rekening |_Balas STOP bila tidak ingin/ // pesan otomatis (kirim rekening / uji broadcast), bukan gaya tim

// Pasangan "pesan customer -> balasan tim" dari inbox beberapa hari terakhir yang belum dipelajari
export async function learnFromTeam(days = 3) {
  const [contacts] = await db.query<Row[]>(
    `SELECT DISTINCT m.contact_id FROM wa_messages m WHERE m.arah = 'out' AND m.sumber IN ('hp', 'manual') AND m.teks IS NOT NULL
       AND m.created_at > NOW() - INTERVAL ? DAY AND m.created_at < NOW() - INTERVAL 10 MINUTE
       AND NOT EXISTS (SELECT 1 FROM wa_examples e WHERE e.message_id = m.id)`, [days],
  )
  let added = 0
  for (const c of contacts) {
    const [rows] = await db.query<Row[]>(
      `SELECT id, arah, sumber, teks, UNIX_TIMESTAMP(created_at) DIV 60 AS at FROM wa_messages
       WHERE contact_id = ? AND created_at > NOW() - INTERVAL ? DAY ORDER BY id`, [c.contact_id, days + 1],
    )
    // Blok: pesan customer / balasan tim beruntun (<= 30 menit); balasan AI & broadcast memutus blok
    const blocks: { kind: 'customer' | 'tim' | 'lain'; text: string; start: number; end: number; firstId: number }[] = []
    for (const r of rows) {
      const kind = r.arah === 'in' ? 'customer' : r.sumber === 'hp' || r.sumber === 'manual' ? 'tim' : 'lain'
      const text = String(r.teks ?? '').trim()
      const at = Number(r.at)
      const last = blocks[blocks.length - 1]
      if (last && last.kind === kind && kind !== 'lain' && at - last.end <= 30) { if (text) last.text += `\n${text}`; last.end = at }
      else blocks.push({ kind, text, start: at, end: at, firstId: Number(r.id) })
    }
    for (let i = 1; i < blocks.length; i++) {
      const a = blocks[i]
      if (a.kind !== 'tim') continue
      // Lewati balasan AI / broadcast yang terselip (tim melengkapi jawaban AI): cari pesan customer sebelumnya
      let j = i - 1
      while (j > 0 && blocks[j].kind === 'lain') j--
      const q = blocks[j]
      // Bila AI sudah membalas di antaranya, balasan tim baru dianggap jawaban atas pesan itu bila <= 15 menit (selain itu topik lain)
      const maxGap = j < i - 1 ? 15 : 180
      if (q.kind !== 'customer' || a.start - q.end > maxGap) continue
      if (!q.text || !a.text || IS_SYSTEM_TEXT.test(a.text)) continue
      const [res] = await db.query<ResultSetHeader>(
        "INSERT IGNORE INTO wa_examples (pertanyaan, balasan, sumber, catatan, message_id) VALUES (?, ?, 'tim', 'Belajar otomatis dari inbox', ?)",
        [q.text.slice(-500), a.text.slice(0, 800), a.firstId],
      )
      added += res.affectedRows
    }
  }
  return added
}

// Dipanggil berkala oleh gateway: sekali sehari mulai jam 01.00 WIB (bila "Belajar otomatis" aktif)
export async function dailyLearning() {
  const [rows] = await db.query<Row[]>("SELECT k, v FROM wa_settings WHERE k IN ('latih_otomatis', 'latih_terakhir')")
  const s = new Map(rows.map((r) => [String(r.k), String(r.v ?? '')]))
  if (s.get('latih_otomatis') === '0') return null
  const wib = new Date(Date.now() + 7 * 3600e3)
  const today = wib.toISOString().slice(0, 10)
  if (wib.getUTCHours() < 1 || s.get('latih_terakhir') === today) return null
  const added = await learnFromTeam(3)
  await db.query("INSERT INTO wa_settings (k, v) VALUES ('latih_terakhir', ?), ('latih_hasil', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [today, String(added)])
  return added
}
