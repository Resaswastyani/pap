import { NextResponse } from 'next/server'
import { fail, handle, int, publicOrigin, readJson, requireUser, str } from '@/lib/api'
import { startDriveUpload } from '@/lib/drive-upload'
import { loadSample, requireRequestMenu } from '@/lib/requests'

type Ctx = { params: Promise<{ id: string }> }

// Lampiran sample di atas 10 MB: minta alamat unggah Google Drive. Setelah terkirim, dicatat lewat POST ../attachments (drive_file_id)
export const POST = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireRequestMenu(user, 'sample')
  const sample = await loadSample(int((await ctx.params).id) ?? fail(404, 'Request sample tidak ditemukan.'), user)
  if (sample.status === 'batal') fail(400, 'Request sample ini sudah dibatalkan.')
  const body = await readJson(request)
  const file = { name: str(body.name, 200) ?? '', mime: str(body.mime, 150) ?? '', size: int(body.size) ?? 0 }
  return NextResponse.json({ uploadUrl: await startDriveUpload({ id: sample.id, nomor: sample.nomor }, user.id, file, request.headers.get('origin') ?? publicOrigin(request)) })
})
