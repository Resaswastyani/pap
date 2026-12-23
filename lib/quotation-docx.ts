// Surat penawaran / surat order / proforma sebagai DOCX asli (server-only): logo & tanda tangan tertanam di file,
// lebar kolom tetap, sehingga tampil sama di Word, Google Docs, WPS, dan HP. Isi sama dengan PDF (quotationView).
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fitImage, writeDocx, type DocxBlock, type DocxParagraph } from '@/lib/docx-write'
import { documentNomor, quotationView, type DocJenis, type loadQuotationDocument } from '@/lib/quotation-document'
import { signatureImage } from '@/lib/quotation-signature'

const NAVY = '1F2A5A'
const GREY = '444444'
const FILL = 'EEF0F7'
const MARGIN = 45.35 // 1,6 cm
const WIDTH = 504.5 // lebar isi A4 (pt)

// Logo dari folder public; bila server dijalankan dari folder lain, diambil lewat alamat aplikasi
async function loadLogo(origin: string) {
  try {
    return await readFile(path.join(process.cwd(), 'public', 'logo-pap.png'))
  } catch {
    const res = await fetch(`${origin}/logo-pap.png`)
    if (!res.ok) throw new Error(`Logo dokumen tidak bisa dibaca (${res.status}).`)
    return Buffer.from(await res.arrayBuffer())
  }
}

export async function quotationDocx(data: Awaited<ReturnType<typeof loadQuotationDocument>>, jenis: DocJenis, origin: string) {
  const v = quotationView(data, jenis, origin)
  const logoFile = await loadLogo(origin)
  const logo = logoFile && fitImage(logoFile, 90, 66, 'Logo')

  const signCell = async (s: (typeof v.signs)[number]) => {
    if (!s) return { paras: [] }
    const c = (text: string, extra: Partial<DocxParagraph> = {}, run = {}): DocxParagraph => ({ runs: [{ text, ...run }], align: 'center', keepNext: true, ...extra })
    const raw = s.ttd ? await signatureImage(s.ttd.token) : null
    const image = raw && fitImage(raw.data, 165, 56, `Tanda tangan ${s.nama}`)
    return {
      paras: [
        c(s.title),
        image ? { image, align: 'center' as const, keepNext: true, before: 2, after: 2 } : c('', { before: 46 }),
        c(s.nama, {}, { bold: true }),
        ...(s.ttd?.jabatan ? [c(s.ttd.jabatan)] : []),
        c(s.org),
        ...(s.catatan ?? []).map((t, i) => c(t, { before: i ? 0 : 3, keepNext: false }, { size: 7, color: '666677' })),
      ],
    }
  }
  const heading = (text: string): DocxParagraph => ({ runs: [{ text, bold: true }], before: 10, after: 2, keepNext: true })
  const th = (text: string) => ({ paras: [{ runs: [{ text, bold: true, size: 9.5 }], align: 'center' as const }], fill: FILL, valign: 'center' as const })
  const right = (text: string, bold = false, size?: number): DocxParagraph => ({ runs: [{ text, bold, size }], align: 'right' })

  const blocks: DocxBlock[] = [
    {
      widths: [104, WIDTH - 104], bottomLine: NAVY, padding: { x: 0, y: 4 },
      rows: [{ cells: [
        { paras: logo ? [{ image: logo }] : [], valign: 'center' },
        { paras: [{ runs: [{ text: v.perusahaan, bold: true, size: 16, color: NAVY }] }, ...v.kop.map((text) => ({ runs: [{ text: String(text), size: 9.5, color: GREY }] }))], valign: 'center' },
      ] }],
    },
    { runs: [v.tanggal], align: 'right', before: 10 },
    { runs: [{ text: v.judul, bold: true, underline: true, size: 12.5 }], align: 'center', before: 14, after: 10 },
    ...(v.draft ? [{ runs: [{ text: v.draft, bold: true, color: 'B42318' }], align: 'center' as const, after: 8 }] : []),
    {
      widths: [86, 10, WIDTH - 96], padding: { x: 0, y: 1 },
      rows: v.meta.map((m) => ({ cells: [{ paras: [{ runs: [m.label] }] }, { paras: [{ runs: [':'] }] }, { paras: [{ runs: [{ text: m.value, bold: m.bold }] }] }] })),
    },
    { runs: [`Dengan hormat,\n${v.pembuka}`], before: 10, after: 8 },
    {
      widths: [28, WIDTH - 28 - 66 - 84 - 96, 66, 84, 96], border: '9AA0B4', padding: { x: 5, y: 4 },
      rows: [
        { header: true, cells: ['No', 'Produk & spesifikasi', 'Jumlah', 'Harga satuan', 'Jumlah harga'].map(th) },
        ...v.items.map((it, i) => ({ cells: [
          { paras: [{ runs: [String(i + 1)], align: 'center' as const }] },
          { paras: [{ runs: [{ text: it.nama, bold: true }] }, ...(it.spesifikasi ? [{ runs: [{ text: it.spesifikasi, size: 9.5, color: GREY }] }] : [])] },
          { paras: [right(it.qty)] }, { paras: [right(it.harga)] }, { paras: [right(it.subtotal)] },
        ] })),
        ...v.totals.map((t) => ({ cells: [
          { span: 4, paras: [right(t.label, true, t.grand ? 11 : undefined)], fill: t.grand ? FILL : undefined },
          { paras: [right(t.value, true, t.grand ? 11 : undefined)], fill: t.grand ? FILL : undefined },
        ] })),
      ],
    },
    ...v.notes.map((text, i) => ({ runs: [{ text, italic: true, color: GREY }], before: i ? 2 : 8 })),
    ...(v.catatanOrder ? [heading('Catatan pesanan'), { runs: [v.catatanOrder] }] : []),
    ...(v.dp ? [{ runs: [`Pembayaran: DP ${v.dp.persen}% sebesar `, { text: v.dp.nominal, bold: true }, ' sebelum produksi dimulai, pelunasan sebelum barang dikirim.'], before: 8 }] : []),
    ...(v.syarat.length ? [heading('Syarat & ketentuan'), ...v.syarat.map((text) => ({ runs: [text], indent: 14 }))] : []),
    ...(v.rekening ? [heading('Pembayaran ke'), { runs: [v.rekening] }] : []),
    ...(v.penutup ? [{ runs: [v.penutup], before: 12 }] : []),
    { lineHeight: 1, after: 14 },
    { widths: [WIDTH / 2, WIDTH / 2], rows: [{ cells: [await signCell(v.signs[0]), await signCell(v.signs[1])] }] },
  ]
  return writeDocx(blocks, { title: `${v.judul} ${documentNomor(data.q, jenis)}`, margin: MARGIN, marginBottom: 34, fontSize: 10.5 })
}
