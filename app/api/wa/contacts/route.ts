import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent, WA_LABELS } from '@/lib/wa-agent'

// Daftar chat: ?q=&label=&nomor=&belum_dibaca=1
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const p = new URL(request.url).searchParams
  const where: string[] = []
  const args: unknown[] = []
  const q = str(p.get('q'), 100)
  if (q) {
    where.push('(w.nama LIKE ? OR w.push_name LIKE ? OR w.phone LIKE ? OR c.name LIKE ? OR pr.nama_usaha LIKE ?)')
    args.push(...Array(5).fill(`%${q}%`))
  }
  const label = p.get('label')
  if (label && label in WA_LABELS) {
    where.push('w.label = ?')
    args.push(label)
  }
  if (p.get('belum_dibaca') === '1') where.push('w.unread > 0')
  const nomor = Number(p.get('nomor')) || null
  if (nomor) {
    where.push('w.number_id = ?')
    args.push(nomor)
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT w.id, w.number_id, n.nama AS number_nama, w.jid, w.phone, w.nama, w.push_name, w.label, w.unread, w.ai_paused, w.opt_out, w.utm_source, w.utm_campaign,
       DATE_FORMAT(w.last_message_at, '%Y-%m-%d %H:%i:%s') AS last_message_at, w.last_preview, c.name AS customer_name, pr.nama_usaha AS prospect_name
     FROM wa_contacts w JOIN wa_numbers n ON n.id = w.number_id LEFT JOIN customers c ON c.id = w.customer_id LEFT JOIN prospects pr ON pr.id = w.prospect_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY w.last_message_at DESC, w.id DESC LIMIT 300`, args,
  )
  const [counts] = await db.query<RowDataPacket[]>(`SELECT label, COUNT(*) AS n FROM wa_contacts WHERE label IS NOT NULL${nomor ? ' AND number_id = ?' : ''} GROUP BY label`, nomor ? [nomor] : [])
  const [[stat]] = await db.query<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM wa_contacts WHERE unread > 0) AS belum_dibaca, (SELECT COUNT(*) FROM wa_tickets WHERE status = 'baru') AS tiket_baru,
       (SELECT COUNT(*) FROM wa_payments WHERE status = 'menunggu') AS bayar_menunggu, (SELECT COUNT(*) FROM wa_contacts) AS kontak`,
  )
  return NextResponse.json({
    items: rows.map((r) => ({ ...r, unread: Number(r.unread), ai_paused: !!r.ai_paused, opt_out: !!r.opt_out })),
    labelCounts: Object.fromEntries(counts.map((c) => [String(c.label), Number(c.n)])),
    stat: Object.fromEntries(Object.entries(stat ?? {}).map(([k, v]) => [k, Number(v)])),
  })
})
