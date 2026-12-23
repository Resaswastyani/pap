import { fail, handle, int, requireUser, publicOrigin } from '@/lib/api'
import { gaRequestView, purchaseDocHtml } from '@/lib/purchase-doc'
import { wordResponse } from '@/lib/so-document'

type Ctx = { params: Promise<{ id: string }> }

// Ekspor formulir Pengajuan Pembelian GA ke Word (.docx)
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  const view = await gaRequestView(int((await ctx.params).id) ?? fail(404, 'Pengajuan tidak ditemukan.'), user)
  const origin = publicOrigin(request)
  return wordResponse(view.nomor, await purchaseDocHtml(view, `${origin}/logo-pap.png`), origin)
})
