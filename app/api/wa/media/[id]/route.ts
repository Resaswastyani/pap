import type { RowDataPacket } from 'mysql2'
import { fail, handle, int, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

// Gambar pesan WhatsApp (mis. bukti transfer) untuk tim IT
export const GET = handle(async (_request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Gambar tidak ditemukan.')
  const [[m]] = await db.query<RowDataPacket[]>('SELECT media, media_mime FROM wa_messages WHERE id = ? AND media IS NOT NULL', [id])
  if (!m) fail(404, 'Gambar tidak ditemukan.')
  return new Response(new Uint8Array(m!.media as Buffer), { headers: { 'content-type': String(m!.media_mime ?? 'application/octet-stream'), 'cache-control': 'private, max-age=3600' } })
})
