import type { RowDataPacket } from 'mysql2'
import { fail, handle, int } from '@/lib/api'
import { db } from '@/lib/db'
import { checkGatewaySecret } from '@/lib/wa-agent'
import { safeContentType } from '@/lib/security'

// Lampiran broadcast untuk gateway (diambil sekali lalu dipakai untuk semua penerima)
export const GET = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  checkGatewaySecret(request)
  const id = int((await ctx.params).id) ?? fail(404, 'Broadcast tidak ditemukan.')
  const [[b]] = await db.query<RowDataPacket[]>('SELECT lampiran, lampiran_mime FROM wa_broadcasts WHERE id = ? AND lampiran IS NOT NULL', [id])
  if (!b) fail(404, 'Lampiran tidak ditemukan.')
  return new Response(new Uint8Array(b!.lampiran as Buffer), { headers: { 'content-type': safeContentType(String(b!.lampiran_mime ?? '')), 'x-content-type-options': 'nosniff' } })
})
