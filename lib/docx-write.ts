// Penulis DOCX minimal tanpa library: paragraf, tabel berlebar tetap, dan gambar yang tertanam di file.
// Berbeda dari ekspor .doc berformat HTML, tampilannya sama di Word, Google Docs, WPS, dan HP, tanpa perlu internet.
import { zip } from '@/lib/xlsx-write'

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type DocxLine = { style: 'single' | 'double' | 'dotted' | 'dashed'; width: number; color: string } // width dalam pt
export type DocxSides = { top?: DocxLine; left?: DocxLine; bottom?: DocxLine; right?: DocxLine }
export type DocxRun = { text: string; bold?: boolean; italic?: boolean; underline?: boolean | 'dotted'; color?: string; size?: number; border?: DocxLine; link?: string; image?: DocxImage } // size dalam pt; link = alamat http(s)
export type DocxImage = { data: Buffer; type: 'png' | 'jpeg'; width: number; height: number; alt?: string } // ukuran dalam pt
type Align = 'left' | 'center' | 'right'
export type DocxParagraph = { runs?: (string | DocxRun)[]; image?: DocxImage; align?: Align; before?: number; after?: number; indent?: number; keepNext?: boolean; lineHeight?: number; minLine?: number; borders?: DocxSides; pageBreak?: boolean } // jarak dalam pt; lineHeight = tinggi baris pasti, minLine = tinggi minimum
export type DocxCell = { paras: DocxBlock[]; span?: number; fill?: string; valign?: 'top' | 'center' | 'bottom'; borders?: DocxSides; margins?: [number, number, number, number] } // margins: atas, kanan, bawah, kiri (pt)
export type DocxTable = {
  widths: number[] // lebar kolom dalam pt
  rows: { cells: DocxCell[]; header?: boolean; height?: number; split?: boolean }[] // split: baris boleh terpotong halaman
  border?: string // warna garis semua sel; kosong = tanpa garis
  bottomLine?: string // garis ganda di bawah tabel (kop surat)
  indent?: number
  padding?: { x: number; y: number }
}
export type DocxBlock = DocxParagraph | DocxTable

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const tw = (pt: number) => Math.round(pt * 20)
const emu = (pt: number) => Math.round(pt * 12700)

// Ukuran piksel PNG / JPEG, untuk menjaga perbandingan sisi gambar
export function imageSize(data: Buffer): { type: 'png' | 'jpeg'; width: number; height: number } | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null
  for (let i = 2; i + 9 < data.length && data[i] === 0xff;) {
    const marker = data[i + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { type: 'jpeg', width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) }
    i += 2 + data.readUInt16BE(i + 2)
  }
  return null
}

// Gambar yang dipaskan ke kotak maksimum (pt); null bila formatnya tidak dikenal
export function fitImage(data: Buffer, maxWidth: number, maxHeight: number, alt = ''): DocxImage | null {
  const size = imageSize(data)
  if (!size?.width || !size.height) return null
  const scale = Math.min(maxWidth / size.width, maxHeight / size.height)
  return { data, type: size.type, width: size.width * scale, height: size.height * scale, alt }
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

export function writeDocx(blocks: DocxBlock[], opts: { title: string; margin: number; marginX?: number; marginBottom?: number; fontSize: number; color?: string }) {
  const images: DocxImage[] = []
  const links: string[] = []
  const lineAttr = (l: DocxLine, space = 0) => `w:val="${l.style}" w:sz="${Math.max(2, Math.round(l.width * 8))}" w:space="${space}" w:color="${l.color}"`
  const sidesXml = (b: DocxSides, space = 0) => (['top', 'left', 'bottom', 'right'] as const).map((k) => (b[k] ? `<w:${k} ${lineAttr(b[k], space)}/>` : '')).join('')

  const runXml = (r: string | DocxRun) => {
    const run = typeof r === 'string' ? { text: r } : r
    if (run.image) return imageXml(run.image)
    const props = `${run.bold ? '<w:b/>' : ''}${run.italic ? '<w:i/>' : ''}${run.color ? `<w:color w:val="${run.color}"/>` : ''}${run.size ? `<w:sz w:val="${Math.round(run.size * 2)}"/><w:szCs w:val="${Math.round(run.size * 2)}"/>` : ''}${run.underline ? `<w:u w:val="${run.underline === 'dotted' ? 'dotted' : 'single'}"/>` : ''}${run.border ? `<w:bdr ${lineAttr(run.border)}/>` : ''}`
    // Simbol (kotak centang, panah) memakai font yang pasti punya gambarnya
    const xml = run.text.split(/([\u2190-\u27bf]+)/).filter((t, i) => t || !i).map((part, i) => {
      const font = i % 2 || /^[\u2190-\u27bf]/.test(part) ? '<w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="Segoe UI Symbol" w:cs="Segoe UI Symbol"/>' : ''
      const text = part.split(/\r?\n/).map((l) => `<w:t xml:space="preserve">${esc(l)}</w:t>`).join('<w:br/>')
      return `<w:r>${font || props ? `<w:rPr>${font}${props}</w:rPr>` : ''}${text}</w:r>`
    }).join('')
    return run.link && /^https?:\/\//i.test(run.link) ? `<w:hyperlink r:id="link${links.push(run.link)}">${xml}</w:hyperlink>` : xml
  }
  const imageXml = (img: DocxImage) => {
    const id = images.push(img)
    const ext = `cx="${emu(img.width)}" cy="${emu(img.height)}"`
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${ext}/><wp:docPr id="${id}" name="Gambar ${id}" descr="${esc(img.alt ?? '')}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  const paraXml = (p: DocxParagraph) => `<w:p><w:pPr>${p.keepNext ? '<w:keepNext/>' : ''}${p.pageBreak ? '<w:pageBreakBefore/>' : ''}${p.borders ? `<w:pBdr>${sidesXml(p.borders, 2)}</w:pBdr>` : ''}<w:spacing w:before="${tw(p.before ?? 0)}" w:after="${tw(p.after ?? 0)}"${p.lineHeight ? ` w:line="${tw(p.lineHeight)}" w:lineRule="exact"` : p.minLine ? ` w:line="${tw(p.minLine)}" w:lineRule="atLeast"` : ''}/>${p.indent ? `<w:ind w:left="${tw(p.indent)}"/>` : ''}${p.align ? `<w:jc w:val="${p.align}"/>` : ''}</w:pPr>${p.image ? imageXml(p.image) : ''}${(p.runs ?? []).map(runXml).join('')}</w:p>`
  const tableXml = (t: DocxTable) => {
    const line = (side: string, on: boolean, val = 'single', sz = 4, color = t.border) => `<w:${side} w:val="${on ? val : 'nil'}"${on ? ` w:sz="${sz}" w:space="0" w:color="${color}"` : ''}/>`
    const all = !!t.border
    const pad = t.padding ?? { x: 0, y: 0 }
    const borders = `<w:tblBorders>${line('top', all)}${line('left', all)}${t.bottomLine ? line('bottom', true, 'double', 6, t.bottomLine) : line('bottom', all)}${line('right', all)}${line('insideH', all)}${line('insideV', all)}</w:tblBorders>`
    const rows = t.rows.map((row) => {
      let col = 0
      const cells = row.cells.map((c) => {
        const span = c.span ?? 1
        const width = t.widths.slice(col, col + span).reduce((n, w) => n + w, 0)
        col += span
        return `<w:tc><w:tcPr><w:tcW w:w="${tw(width)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${c.borders ? `<w:tcBorders>${sidesXml(c.borders)}</w:tcBorders>` : ''}${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : ''}${c.margins ? `<w:tcMar>${(['top', 'left', 'bottom', 'right'] as const).map((k) => `<w:${k} w:w="${tw(c.margins![{ top: 0, right: 1, bottom: 2, left: 3 }[k]])}" w:type="dxa"/>`).join('')}</w:tcMar>` : ''}<w:vAlign w:val="${c.valign ?? 'top'}"/></w:tcPr>${blocksXml(c.paras.length ? c.paras : [{}])}</w:tc>`
      }).join('')
      return `<w:tr><w:trPr>${row.split ? '' : '<w:cantSplit/>'}${row.height ? `<w:trHeight w:val="${tw(row.height)}" w:hRule="atLeast"/>` : ''}${row.header ? '<w:tblHeader/>' : ''}</w:trPr>${cells}</w:tr>`
    }).join('')
    return `<w:tbl><w:tblPr><w:tblW w:w="${tw(t.widths.reduce((n, w) => n + w, 0))}" w:type="dxa"/><w:tblInd w:w="${tw(t.indent ?? 0)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${tw(pad.y)}" w:type="dxa"/><w:left w:w="${tw(pad.x)}" w:type="dxa"/><w:bottom w:w="${tw(pad.y)}" w:type="dxa"/><w:right w:w="${tw(pad.x)}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${t.widths.map((w) => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`
  }

  // Word mewajibkan paragraf setelah tabel terakhir (di dokumen maupun di dalam sel)
  function blocksXml(list: DocxBlock[]): string {
    return list.map((b) => ('rows' in b ? tableXml(b) : paraXml(b))).join('') + (list.length && 'rows' in list[list.length - 1] ? paraXml({ lineHeight: 1 }) : '')
  }

  const body = blocksXml(blocks)
  const m = tw(opts.margin)
  const mx = tw(opts.marginX ?? opts.margin)
  const size = Math.round(opts.fontSize * 2)
  return zip([
    { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${DOCX_TYPE}.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(opts.title)}</dc:title><dc:creator>PT. Pandawa Amerta Packindo</dc:creator></cp:coreProperties>` },
    { name: 'word/styles.xml', data: `${XML}<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:color w:val="${opts.color ?? '111111'}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="245" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>` },
    // Mode kompatibilitas 15 = Word 2013 ke atas (tanpa ini Word membuka dalam "Compatibility Mode")
    { name: 'word/settings.xml', data: `${XML}<w:settings ${W_NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` },
    { name: 'word/document.xml', data: `${XML}<w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${m}" w:right="${mx}" w:bottom="${tw(opts.marginBottom ?? opts.margin)}" w:left="${mx}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>${images.map((img, i) => `<Relationship Id="img${i + 1}" Type="${REL}/image" Target="media/image${i + 1}.${img.type}"/>`).join('')}${links.map((url, i) => `<Relationship Id="link${i + 1}" Type="${REL}/hyperlink" Target="${esc(url)}" TargetMode="External"/>`).join('')}</Relationships>` },
    ...images.map((img, i) => ({ name: `word/media/image${i + 1}.${img.type}`, data: img.data })),
  ])
}
