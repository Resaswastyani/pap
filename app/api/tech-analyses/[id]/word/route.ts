import { fail, handle, int, publicOrigin, requireUser } from '@/lib/api'
import { docxResponse } from '@/lib/html-docx'
import { analysisImages, loadAnalysis, requireTechAnalysis } from '@/lib/tech-analysis'
import { TA_WORD_CSS, techAnalysisHtml, techAnalysisSettings } from '@/lib/tech-analysis-document'

type Ctx = { params: Promise<{ id: string }> }

// Ekspor Analisa Teknik Order ke Word (.docx, bisa diedit di Microsoft Word)
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireTechAnalysis(user)
  const a = await loadAnalysis(int((await ctx.params).id) ?? fail(404, 'Analisa teknik tidak ditemukan.'))
  const origin = publicOrigin(request)
  const body = techAnalysisHtml(a, await techAnalysisSettings(), `${origin}/logo-pap.png`, await analysisImages(a.id, `${origin}/api/notes/attachments`), false)
  return docxResponse(`${a.sumber === 'ppic' ? 'Rekomendasi-Proses-Produksi' : 'Analisa-Teknik'}-${a.nomor}`, body, TA_WORD_CSS, origin)
})
