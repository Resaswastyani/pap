import { fail, handle, int, requireUser, publicOrigin } from '@/lib/api'
import { DOCX_TYPE } from '@/lib/docx-write'
import { documentNomor, loadQuotationDocument, readJenis } from '@/lib/quotation-document'
import { quotationDocx } from '@/lib/quotation-docx'

type Ctx = { params: Promise<{ id: string }> }

// Ekspor surat penawaran / surat order / proforma ke Word (.docx asli: gambar tertanam, bisa diedit di Word / Google Docs / HP)
export const GET = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  const url = new URL(request.url)
  const jenis = readJenis(url.searchParams.get('jenis'))
  const data = await loadQuotationDocument(int((await ctx.params).id) ?? fail(404, 'Quotation tidak ditemukan.'), user, jenis)
  if (data.missingOrder) fail(400, 'Surat order belum dibuat. Buka penawaran yang sudah Diterima lalu isi data order.')
  const file = await quotationDocx(data, jenis, publicOrigin(request))
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': DOCX_TYPE,
      'Content-Disposition': `attachment; filename="${documentNomor(data.q, jenis).replace(/[^\w.-]+/g, '_')}.docx"`,
      'Cache-Control': 'no-store',
    },
  })
})
