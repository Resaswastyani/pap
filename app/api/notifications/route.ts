import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { createDueReminders } from '@/lib/notifications'

const COLS = 'id, type, title, body, meeting_id, planning_id, prospect_id, visit_id, sample_id, design_id, customer_id, payment_id, quotation_id, repair_id, target_page, target_id, read_at, created_at'
// Pemberitahuan versi baru ("SIMPAP diperbarui", ref_key versi:<hash>) dipisah ke tab Pembaruan di panel lonceng
const UPDATE = "ref_key LIKE 'versi:%'"

// Dipolling halaman setiap ±30 detik: membuat reminder yang jatuh tempo, lalu mengembalikan 30 notifikasi biasa
// terbaru + 10 pemberitahuan pembaruan terbaru (ditandai pembaruan: true) + jumlah belum dibaca masing-masing
export const GET = handle(async () => {
  const user = await requireUser()
  await createDueReminders(user.id)
  const [items] = await db.query<RowDataPacket[]>(
    `(SELECT ${COLS}, 0 AS pembaruan FROM notifications WHERE user_id = ? AND NOT (${UPDATE}) ORDER BY id DESC LIMIT 30)
     UNION ALL
     (SELECT ${COLS}, 1 AS pembaruan FROM notifications WHERE user_id = ? AND ${UPDATE} ORDER BY id DESC LIMIT 10)
     ORDER BY id DESC`,
    [user.id, user.id],
  )
  const [[count]] = await db.query<(RowDataPacket & { unread: number; unread_update: number })[]>(
    `SELECT COALESCE(SUM(NOT (${UPDATE})), 0) AS unread, COALESCE(SUM(${UPDATE}), 0) AS unread_update FROM notifications WHERE user_id = ? AND read_at IS NULL`,
    [user.id],
  )
  return NextResponse.json({
    items: items.map((i) => ({ ...i, pembaruan: !!Number(i.pembaruan) })),
    unread: Number(count.unread) + Number(count.unread_update),
    unread_update: Number(count.unread_update),
  })
})
