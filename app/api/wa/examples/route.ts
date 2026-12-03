import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'
import { chatPairs, learnFromTeam, parseChatExport, type ExampleSource } from '@/lib/wa-train'

// Daftar contoh balasan untuk melatih AI: ?q= (cari di pesan / balasan), ?sumber=
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const p = new URL(request.url).searchParams
  const where: string[] = []
  const args: unknown[] = []
  const q = str(p.get('q'), 100)
  if (q) {
    where.push('(e.pertanyaan LIKE ? OR e.balasan LIKE ?)')
    args.push(`%${q}%`, `%${q}%`)
  }
  const sumber = p.get('sumber')
  if (sumber && ['koreksi', 'tim', 'impor', 'manual'].includes(sumber)) {
    where.push('e.sumber = ?')
    args.push(sumber)
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT e.id, e.pertanyaan, e.balasan, e.sumber, e.catatan, e.aktif, DATE_FORMAT(e.created_at, '%Y-%m-%d %H:%i') AS created_at, u.name AS created_name
     FROM wa_examples e LEFT JOIN users u ON u.id = e.created_by ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.id DESC LIMIT 300`, args,
  )
  const [counts] = await db.query<RowDataPacket[]>('SELECT sumber, COUNT(*) AS n, SUM(aktif) AS aktif FROM wa_examples GROUP BY sumber')
  const [set] = await db.query<RowDataPacket[]>("SELECT k, v FROM wa_settings WHERE k IN ('latih_otomatis', 'latih_terakhir', 'latih_hasil')")
  const s = new Map(set.map((r) => [String(r.k), String(r.v ?? '')]))
  return NextResponse.json({
    otomatis: { aktif: s.get('latih_otomatis') !== '0', terakhir: s.get('latih_terakhir') || null, hasil: Number(s.get('latih_hasil')) || 0 },
    items: rows.map((r) => ({ ...r, aktif: !!r.aktif })),
    counts: Object.fromEntries(counts.map((c) => [String(c.sumber), { total: Number(c.n), aktif: Number(c.aktif) }])),
  })
})

// Pelajari sekarang dari balasan tim 7 hari terakhir: { pelajari: true }; saklar belajar otomatis tiap hari: { otomatis: boolean }
// Tambah satu contoh: { pertanyaan, balasan, sumber: 'koreksi' | 'tim' | 'manual' }
// Impor export chat WhatsApp: { impor: '<isi .txt>', pap: '<nama pengirim tim PAP>', catatan, preview?: true }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  if (b.pelajari === true) {
    const n = await learnFromTeam(7)
    return NextResponse.json({ ok: true, total: n, toast: n ? `${n} balasan tim baru dipelajari AI.` : 'Tidak ada balasan tim baru untuk dipelajari.' })
  }
  if (typeof b.otomatis === 'boolean') {
    await db.query("INSERT INTO wa_settings (k, v) VALUES ('latih_otomatis', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [b.otomatis ? '1' : '0'])
    return NextResponse.json({ ok: true, toast: b.otomatis ? 'Belajar otomatis tiap hari diaktifkan.' : 'Belajar otomatis dimatikan.' })
  }
  if (typeof b.impor === 'string') {
    const raw = b.impor.slice(0, 5_000_000)
    const { senders, msgs } = parseChatExport(raw)
    if (!msgs.length) fail(400, 'Format file tidak dikenali. Gunakan file .txt dari WhatsApp › Ekspor chat (tanpa media juga bisa).')
    const pap = str(b.pap, 80) || senders.find((s) => /pandawa|pap\b/i.test(s)) || ''
    const pairs = pap ? chatPairs(raw, pap) : []
    if (b.preview === true) return NextResponse.json({ senders, pap, total: pairs.length, contoh: pairs.slice(0, 3) })
    if (!pap) fail(400, 'Pilih nama pengirim yang merupakan tim PAP.')
    if (!pairs.length) fail(400, 'Tidak ada pasangan pesan customer -> balasan tim yang bisa diambil.')
    const catatan = str(b.catatan, 255) || null
    await db.query('INSERT INTO wa_examples (pertanyaan, balasan, sumber, catatan, created_by) VALUES ?', [pairs.map((x) => [x.pertanyaan, x.balasan, 'impor', catatan, user.id])])
    await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_example', id: 0, label: catatan ?? 'Impor chat' }, description: `Mengimpor ${pairs.length} contoh balasan dari chat WhatsApp` })
    return NextResponse.json({ ok: true, total: pairs.length, toast: `${pairs.length} contoh balasan diimpor untuk melatih AI.` })
  }
  const pertanyaan = str(b.pertanyaan, 2000) || fail(400, 'Isi pesan customer.')
  const balasan = str(b.balasan, 3000) || fail(400, 'Isi balasan yang benar.')
  const sumber: ExampleSource = b.sumber === 'koreksi' || b.sumber === 'tim' ? b.sumber : 'manual'
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_examples SET ?', [{ pertanyaan, balasan, sumber, catatan: str(b.catatan, 255) || null, created_by: user.id }])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_example', id: res.insertId, label: pertanyaan.slice(0, 60) }, description: 'Menambah contoh balasan untuk melatih AI' })
  return NextResponse.json({ ok: true, id: res.insertId, toast: sumber === 'koreksi' ? 'Koreksi disimpan. AI akan meniru balasan ini.' : 'Contoh balasan disimpan.' })
})
