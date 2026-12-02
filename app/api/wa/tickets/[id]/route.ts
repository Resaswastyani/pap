import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

// Ubah tiket: { status, catatan }
export const PATCH = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Tiket tidak ditemukan.')
  const [[t]] = await db.query<RowDataPacket[]>('SELECT nomor FROM wa_tickets WHERE id = ?', [id])
  if (!t) fail(404, 'Tiket tidak ditemukan.')
  const b = await readJson(request)
  const patch: Record<string, unknown> = {}
  if (['baru', 'diproses', 'selesai', 'batal'].includes(String(b.status))) patch.status = b.status
  if ('catatan' in b) patch.catatan = str(b.catatan, 2000) || null
  if (!Object.keys(patch).length) fail(400, 'Tidak ada perubahan.')
  await db.query('UPDATE wa_tickets SET ? WHERE id = ?', [patch, id])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_ticket', id, label: String(t!.nomor) }, description: `Mengubah tiket WhatsApp ${t!.nomor}` })
  return NextResponse.json({ ok: true, toast: `Tiket ${t!.nomor} diperbarui.` })
})
