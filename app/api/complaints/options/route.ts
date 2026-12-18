import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, int, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { complaintOptions, requireComplaints } from '@/lib/complaints'

// Pilihan form Kendala Customer: customer (?q=), PIC, divisi
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireComplaints(user)
  const params = new URL(request.url).searchParams
  // ?complaint=ID: PIC yang sudah terpasang di keluhan itu tetap muncul di pilihan
  const complaintId = int(params.get('complaint'))
  const [pics] = complaintId ? await db.query<RowDataPacket[]>('SELECT user_id FROM customer_complaint_pics WHERE complaint_id = ?', [complaintId]) : [[]]
  return NextResponse.json(await complaintOptions(str(params.get('q'), 100), pics.map((p) => Number(p.user_id))))
})
