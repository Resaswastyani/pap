import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

const JENIS = ['janji_temu', 'komplain', 'order', 'pembayaran', 'lainnya']
const STATUS = ['baru', 'diproses', 'selesai', 'batal']

// Tiket dari chat WhatsApp: ?jenis=&status=
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const p = new URL(request.url).searchParams
  const where: string[] = []
  const args: unknown[] = []
  if (JENIS.includes(p.get('jenis') ?? '')) {
    where.push('t.jenis = ?')
    args.push(p.get('jenis'))
  }
  if (STATUS.includes(p.get('status') ?? '')) {
    where.push('t.status = ?')
    args.push(p.get('status'))
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT t.id, t.nomor, t.contact_id, t.jenis, t.judul, t.detail, t.status, t.catatan, t.visit_id, t.complaint_id,
       DATE_FORMAT(t.jadwal, '%Y-%m-%d %H:%i') AS jadwal, DATE_FORMAT(t.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       COALESCE(w.nama, w.push_name, w.phone) AS kontak, wn.nama AS number_nama, u.name AS assigned_name, kc.nomor AS complaint_nomor
     FROM wa_tickets t JOIN wa_contacts w ON w.id = t.contact_id JOIN wa_numbers wn ON wn.id = w.number_id LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN customer_complaints kc ON kc.id = t.complaint_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY FIELD(t.status, 'baru', 'diproses', 'selesai', 'batal'), t.id DESC LIMIT 300`, args,
  )
  return NextResponse.json({ items: rows })
})
