import { fail, handle, int, publicOrigin, requireUser } from '@/lib/api'
import { docxResponse } from '@/lib/html-docx'
import { blankChecklist, loadChecklist, requireOrderCustom } from '@/lib/order-custom'
import { OC_WORD_CSS, orderCustomHtml, orderCustomSettings } from '@/lib/order-custom-document'

type Ctx = { params: Promise<{ id: string }> }

// Ekspor Form Checklist Order Custom ke Word (.docx). id 'kosong' = formulir kosong.
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireOrderCustom(user)
  const raw = (await ctx.params).id
  const c = raw === 'kosong' ? blankChecklist() : await loadChecklist(int(raw) ?? fail(404, 'Checklist order custom tidak ditemukan.'))
  const origin = publicOrigin(request)
  const body = orderCustomHtml(c, await orderCustomSettings(), `${origin}/logo-pap.png`, false)
  return docxResponse(`Checklist-Order-Custom-${c.id ? c.nomor : 'Formulir-Kosong'}`, body, OC_WORD_CSS, origin)
})
