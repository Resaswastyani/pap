import { fail, handle, int, publicOrigin, requireUser } from '@/lib/api'
import { docxResponse } from '@/lib/html-docx'
import { analysisImages, prospectAnalysisSheets, requireTechAnalysis } from '@/lib/tech-analysis'
import { TA_WORD_CSS, techAnalysisHtml, techAnalysisSettings } from '@/lib/tech-analysis-document'

type Ctx = { params: Promise<{ id: string }> }

// Word: formulir Analisa Teknik semua produk satu prospek (satu halaman per produk)
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireTechAnalysis(user)
  const { prospect, sheets } = await prospectAnalysisSheets(int((await ctx.params).id) ?? fail(404, 'Prospek tidak ditemukan.'), user)
  const doc = await techAnalysisSettings()
  const origin = publicOrigin(request)
  const logo = `${origin}/logo-pap.png`
  const images = await Promise.all(sheets.map((a) => (a.id ? analysisImages(a.id, `${origin}/api/notes/attachments`) : Promise.resolve([]))))
  const body = sheets.map((a, i) => techAnalysisHtml(a, doc, logo, images[i], false)).join('<br clear="all" style="page-break-before:always">')
  return docxResponse(`Analisa-Teknik-${prospect.nama_usaha.slice(0, 60)}`, body, TA_WORD_CSS, origin)
})
