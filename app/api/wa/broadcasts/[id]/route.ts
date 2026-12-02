import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { normalizePhone } from '@/lib/marketing'
import { requireWaAgent, sendBroadcastTest } from '@/lib/wa-agent'

// { action: 'mulai' | 'jeda' | 'batal' | 'uji', phone? (untuk uji) } — pengiriman dilakukan gateway satu per satu dengan jeda (lihat /api/wa/outbox)
export const PATCH = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Broadcast tidak ditemukan.')
  const [[bc]] = await db.query<RowDataPacket[]>('SELECT id, nama, status FROM wa_broadcasts WHERE id = ?', [id])
  if (!bc) fail(404, 'Broadcast tidak ditemukan.')
  const body = await readJson(request)
  const action = String(body.action)
  let toast = ''
  if (action === 'uji') {
    const phone = normalizePhone(body.phone)
    if (!phone || phone.length < 10) fail(400, 'Isi nomor WhatsApp tujuan uji, mis. 0857xxxxxxxx.')
    await sendBroadcastTest(id, phone!, user.id)
    toast = `Uji broadcast "${bc!.nama}" terkirim ke +${phone}.`
  } else if (action === 'mulai') {
    if (bc!.status !== 'draft') fail(400, 'Broadcast ini sudah berjalan / selesai.')
    await db.query("UPDATE wa_broadcasts SET status = 'berjalan', started_at = COALESCE(started_at, NOW()) WHERE id = ?", [id])
    toast = `Broadcast "${bc!.nama}" mulai dikirim bertahap.`
  } else if (action === 'jeda') {
    if (bc!.status !== 'berjalan') fail(400, 'Broadcast tidak sedang berjalan.')
    await db.query("UPDATE wa_broadcasts SET status = 'draft' WHERE id = ?", [id])
    toast = `Broadcast "${bc!.nama}" dijeda.`
  } else if (action === 'batal') {
    if (bc!.status === 'selesai') fail(400, 'Broadcast sudah selesai.')
    await db.query("UPDATE wa_broadcasts SET status = 'dibatalkan', finished_at = NOW() WHERE id = ?", [id])
    await db.query("UPDATE wa_broadcast_recipients SET status = 'lewat', error = 'dibatalkan' WHERE broadcast_id = ? AND status = 'antri'", [id])
    toast = `Broadcast "${bc!.nama}" dibatalkan.`
  } else fail(400, 'Aksi tidak dikenal.')
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_broadcast', id, label: String(bc!.nama) }, description: `Broadcast WhatsApp "${bc!.nama}": ${action}` })
  return NextResponse.json({ ok: true, toast })
})
