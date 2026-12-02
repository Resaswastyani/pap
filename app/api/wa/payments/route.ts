import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

// Konfirmasi pembayaran dari bukti transfer BCA / QRIS yang dibaca AI: ?status=
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const status = new URL(request.url).searchParams.get('status')
  const ok = ['menunggu', 'terverifikasi', 'ditolak'].includes(status ?? '')
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.contact_id, p.message_id, p.nominal, DATE_FORMAT(p.tanggal, '%Y-%m-%d') AS tanggal, p.bank, p.referensi, p.pengirim, p.faktur_number, p.faktur_owing,
       p.status, p.catatan, DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, DATE_FORMAT(p.verified_at, '%Y-%m-%d %H:%i') AS verified_at,
       COALESCE(w.nama, w.push_name, w.phone) AS kontak, wn.nama AS number_nama, c.name AS customer_name, u.name AS verified_name
     FROM wa_payments p JOIN wa_contacts w ON w.id = p.contact_id JOIN wa_numbers wn ON wn.id = w.number_id LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = p.verified_by
     ${ok ? 'WHERE p.status = ?' : ''} ORDER BY FIELD(p.status, 'menunggu', 'terverifikasi', 'ditolak'), p.id DESC LIMIT 300`, ok ? [status] : [],
  )
  return NextResponse.json({ items: rows.map((r) => ({ ...r, nominal: r.nominal === null ? null : Number(r.nominal), faktur_owing: r.faktur_owing === null ? null : Number(r.faktur_owing) })) })
})
