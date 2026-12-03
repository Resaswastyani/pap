import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { loadNumber, readMedia, requireWaAgent, WA_LABELS } from '@/lib/wa-agent'

export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT b.id, b.number_id, b.jenis, b.personalisasi, n.nama AS number_nama, b.nama, b.pesan, b.lampiran_nama, b.lampiran_mime, b.target, b.status, b.total, b.terkirim, b.gagal, DATE_FORMAT(b.created_at, '%Y-%m-%d %H:%i') AS created_at,
       DATE_FORMAT(b.started_at, '%Y-%m-%d %H:%i') AS started_at, DATE_FORMAT(b.finished_at, '%Y-%m-%d %H:%i') AS finished_at, u.name AS created_name
     FROM wa_broadcasts b JOIN wa_numbers n ON n.id = b.number_id LEFT JOIN users u ON u.id = b.created_by ORDER BY b.id DESC LIMIT 100`,
  )
  return NextResponse.json({ items: rows.map((r) => ({ ...r, target: (() => { try { return JSON.parse(String(r.target ?? '{}')) } catch { return {} } })() })) })
})

// Buat broadcast (draft) dari satu nomor. Penerima: kontak nomor itu yang pernah chat (bukan opt-out), opsional per label / sumber UTM / hanya customer.
// { number_id, nama, pesan, lampiran?, contact_ids?: number[] (penerima pilihan), personalisasi?, jenis?: 'broadcast' | 'sapa',
//   label?, utm_source?, hanya_customer?, preview?: true (hanya hitung penerima) }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  const target = {
    label: b.label && String(b.label) in WA_LABELS ? String(b.label) : null,
    utm_source: str(b.utm_source, 100) || null,
    hanya_customer: b.hanya_customer === true,
  }
  const number = await loadNumber(Number(b.number_id) || 0)
  const [[nb]] = await db.query<RowDataPacket[]>('SELECT boleh_broadcast FROM wa_numbers WHERE id = ?', [number.id])
  if (!nb?.boleh_broadcast) fail(400, `Nomor ${number.nama} tidak diizinkan untuk broadcast (atur di Koneksi & pengaturan).`)
  const pilihan = Array.isArray(b.contact_ids) ? (b.contact_ids as unknown[]).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 2000) : null
  const where = ['w.number_id = ?', 'w.opt_out = 0', 'w.last_in_at IS NOT NULL', "w.jid NOT LIKE '%@g.us'"]
  const args: unknown[] = [number.id]
  if (target.label) {
    where.push('w.label = ?')
    args.push(target.label)
  }
  if (target.utm_source) {
    where.push('w.utm_source = ?')
    args.push(target.utm_source)
  }
  if (target.hanya_customer) where.push('w.customer_id IS NOT NULL')
  if (pilihan) {
    if (!pilihan.length) fail(400, 'Pilih minimal satu penerima.')
    where.push('w.id IN (?)')
    args.push(pilihan)
  }
  const [ids] = await db.query<RowDataPacket[]>(`SELECT w.id FROM wa_contacts w WHERE ${where.join(' AND ')} LIMIT 2000`, args)
  if (b.preview === true) return NextResponse.json({ total: ids.length })
  const nama = str(b.nama, 150) || fail(400, 'Isi nama broadcast.')
  const lampiran = readMedia(b.lampiran)
  const pesan = str(b.pesan, 3000) || (lampiran ? '' : fail(400, 'Tulis pesan broadcast atau lampirkan file.'))
  if (!ids.length) fail(400, 'Tidak ada penerima yang cocok.')
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_broadcasts SET ?', [{
    number_id: number.id, nama, pesan, target: JSON.stringify({ ...target, pilihan: pilihan ? pilihan.length : null }),
    personalisasi: b.personalisasi === true ? 1 : 0, jenis: b.jenis === 'sapa' ? 'sapa' : 'broadcast',
    lampiran_nama: lampiran ? lampiran.name || 'lampiran' : null, lampiran_mime: lampiran?.mime ?? null, lampiran: lampiran ? Buffer.from(lampiran.base64, 'base64') : null, total: ids.length, created_by: user.id }])
  await db.query('INSERT IGNORE INTO wa_broadcast_recipients (broadcast_id, contact_id) VALUES ?', [ids.map((r) => [res.insertId, r.id])])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_broadcast', id: res.insertId, label: nama }, description: `Membuat broadcast WhatsApp "${nama}" dari ${number.nama} (${ids.length} penerima)` })
  return NextResponse.json({ ok: true, id: res.insertId, toast: `Broadcast "${nama}" dibuat (${ids.length} penerima). Klik Mulai untuk mengirim.` })
})
