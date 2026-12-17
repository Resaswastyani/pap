import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser } from '@/lib/api'
import { getQris, isRekening, REKENING, requireWaAgent, saveQris, type Rekening } from '@/lib/wa-agent'
import { safeContentType } from '@/lib/security'

type Ctx = { params: Promise<{ jenis: string }> }
const MAX = 3 * 1024 * 1024
async function jenisOf(ctx: Ctx): Promise<Rekening> {
  const j = (await ctx.params).jenis
  return isRekening(j) ? j : fail(404, 'Rekening tidak dikenal.')
}

// Gambar QRIS rekening PPN / Non PPN (pratinjau di pengaturan)
export const GET = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const q = await getQris(await jenisOf(ctx))
  if (!q) fail(404, 'QRIS belum diunggah.')
  return new Response(new Uint8Array(Buffer.from(q!.base64, 'base64')), { headers: { 'content-type': safeContentType(q!.mime), 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-cache' } })
})

// Unggah / ganti QRIS: { mime, base64 } (JPG / PNG / WEBP, maks 3 MB)
export const PUT = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const jenis = await jenisOf(ctx)
  const b = await readJson(request)
  const mime = String(b.mime ?? '')
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) fail(400, 'QRIS harus gambar JPG / PNG / WEBP.')
  const base64 = String(b.base64 ?? '')
  if (!base64 || Buffer.byteLength(base64, 'base64') > MAX) fail(400, 'Ukuran gambar QRIS maksimal 3 MB.')
  await saveQris(jenis, { mime, base64 })
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_qris', id: 0, label: `QRIS ${REKENING[jenis]}` }, description: `Mengunggah QRIS rekening ${REKENING[jenis]}` })
  return NextResponse.json({ ok: true, toast: `QRIS ${REKENING[jenis]} disimpan.` })
})

export const DELETE = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const jenis = await jenisOf(ctx)
  await saveQris(jenis, null)
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'delete', entity: { type: 'wa_qris', id: 0, label: `QRIS ${REKENING[jenis]}` }, description: `Menghapus QRIS rekening ${REKENING[jenis]}` })
  return NextResponse.json({ ok: true, toast: `QRIS ${REKENING[jenis]} dihapus.` })
})
