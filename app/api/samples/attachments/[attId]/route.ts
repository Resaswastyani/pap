import { NextResponse } from 'next/server'
import { fail, handle, int, requireUser } from '@/lib/api'
import { attachmentResponse, deleteAttachment, driveAttachmentResponse, driveIdOf, getAttachment, trashAttachment } from '@/lib/attachments'
import { loadSample, requireRequestMenu } from '@/lib/requests'

type Ctx = { params: Promise<{ attId: string }> }

async function load(ctx: Ctx, user: Awaited<ReturnType<typeof requireUser>>) {
  const row = await getAttachment('sample', int((await ctx.params).attId) ?? fail(404, 'Lampiran tidak ditemukan.'))
  await loadSample(row.owner_id, user) // akses mengikuti akses request sample
  return row
}

// Lihat / unduh lampiran (?download=1)
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireRequestMenu(user, 'sample')
  const row = await load(ctx, user)
  const download = new URL(request.url).searchParams.get('download') === '1'
  const driveId = driveIdOf(row)
  return driveId ? driveAttachmentResponse(row, driveId, request, download) : attachmentResponse(row, download)
})

export const DELETE = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireRequestMenu(user, 'sample')
  const row = await load(ctx, user)
  if (row.uploaded_by !== user.id && !user.role.isAdmin) fail(403, 'Hanya pengunggah yang dapat menghapus lampiran.')
  await deleteAttachment('sample', row.id)
  await trashAttachment(row) // file di Drive masuk Sampah Drive (bisa dipulihkan 30 hari)
  return NextResponse.json({ ok: true })
})
