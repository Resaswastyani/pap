import type { RowDataPacket } from 'mysql2'
import { fail, handle, int, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'
import { isInlineSafe } from '@/lib/security'

// Gambar / file pesan WhatsApp (mis. bukti transfer, lampiran) untuk tim IT. ?download=1 untuk mengunduh
export const GET = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Gambar tidak ditemukan.')
  const [[m]] = await db.query<RowDataPacket[]>('SELECT media, media_mime, media_nama FROM wa_messages WHERE id = ? AND media IS NOT NULL', [id])
  if (!m) fail(404, 'Gambar tidak ditemukan.')
  const mime = String(m!.media_mime ?? 'application/octet-stream')
  const inline = isInlineSafe(mime) && new URL(request.url).searchParams.get('download') !== '1'
  const name = String(m!.media_nama ?? `wa-${id}.${mime.split('/')[1]?.split(/[+;]/)[0] || 'bin'}`)
  return new Response(new Uint8Array(m!.media as Buffer), {
    headers: {
      'content-type': inline ? mime : 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff',
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  })
})
