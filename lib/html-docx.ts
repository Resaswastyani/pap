// Pengubah templat dokumen HTML + CSS Word (server-only) menjadi DOCX asli: logo & tanda tangan tertanam, lebar kolom tetap,
// sehingga tampil sama di Word, Google Docs, WPS, dan HP. Dipakai Dokumen Order, Checklist Order Custom, Analisa Teknik, dan
// Pengajuan Pembelian. Hanya untuk templat internal SIMPAP: CSS yang dibaca terbatas pada yang dipakai templat itu.
import { loadLogo, ttdImage } from '@/lib/doc-images'
import { DOCX_TYPE, imageSize, writeDocx, type DocxBlock, type DocxCell, type DocxLine, type DocxParagraph, type DocxRun, type DocxSides, type DocxTable } from '@/lib/docx-write'

// ---------- HTML ----------
type El = { tag: string; attrs: Record<string, string>; cls: string[]; kids: Node[]; parent: El | null; css: Css }
type Node = El | string
type Css = Record<string, string>
const VOID = new Set(['br', 'img', 'hr'])
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' }
const decode = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITY[e] ?? all))

function parseHtml(html: string): El {
  const root: El = { tag: 'body', attrs: {}, cls: [], kids: [], parent: null, css: {} }
  let at = root
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/?>|([^<]+)/gi)) {
    if (m[4] !== undefined) { at.kids.push(decode(m[4])); continue }
    if (!m[2]) continue
    const tag = m[2].toLowerCase()
    if (m[1]) {
      let up: El | null = at
      while (up && up.tag !== tag) up = up.parent
      if (up?.parent) at = up.parent
      continue
    }
    const attrs = Object.fromEntries([...m[3].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? '')]))
    const el: El = { tag, attrs, cls: (attrs.class ?? '').split(/\s+/).filter(Boolean), kids: [], parent: at, css: {} }
    at.kids.push(el)
    if (!VOID.has(tag)) at = el
  }
  return root
}
const isEl = (n: Node): n is El => typeof n !== 'string'
const all = (el: El): El[] => el.kids.filter(isEl).flatMap((k) => [k, ...all(k)])

// ---------- CSS (selektor tag / kelas / turunan) ----------
type Rule = { parts: { tag: string; cls: string[] }[]; weight: number; css: Css }
const DEFAULT_CSS = `p { margin: 6pt 0; } h1, h2, h3 { font-weight: bold; margin: 8pt 0 4pt; } b, strong, th { font-weight: bold; } i, em { font-style: italic; } u { text-decoration: underline; } a { color: #1f4fb0; text-decoration: underline; } th { text-align: center; } td, th { vertical-align: middle; } ol { padding-left: 14pt; }`
const decls = (text: string): Css => {
  const out: Css = {}
  for (const d of text.split(';')) {
    const i = d.indexOf(':')
    if (i < 0) continue
    const key = d.slice(0, i).trim().toLowerCase()
    const value = d.slice(i + 1).trim()
    const box = key.match(/^(margin|padding)$/)
    if (box) {
      const v = value.split(/\s+/)
      ;[v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]].forEach((x, k) => { out[`${key}-${['top', 'right', 'bottom', 'left'][k]}`] = x })
    } else if (key === 'border') for (const side of ['top', 'right', 'bottom', 'left']) out[`border-${side}`] = value
    else out[key] = value
  }
  return out
}
function parseCss(text: string) {
  const rules: Rule[] = []
  let page: Css = {}
  for (const m of text.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const css = decls(m[2])
    for (const sel of m[1].split(',').map((x) => x.trim())) {
      if (sel === '@page') { page = css; continue }
      const parts = sel.split(/\s+/).map((p) => ({ tag: p.match(/^[a-z][a-z0-9]*/i)?.[0].toLowerCase() ?? '', cls: [...p.matchAll(/\.([\w-]+)/g)].map((c) => c[1]) }))
      rules.push({ parts, css, weight: parts.reduce((n, p) => n + p.cls.length * 100 + (p.tag ? 1 : 0), 0) })
    }
  }
  return { page, rules: rules.map((r, i) => ({ r, i })).sort((a, b) => a.r.weight - b.r.weight || a.i - b.i).map((x) => x.r) }
}
const fits = (el: El, p: Rule['parts'][number]) => (!p.tag || p.tag === el.tag) && p.cls.every((c) => el.cls.includes(c))
function matches(el: El, parts: Rule['parts']) {
  if (!fits(el, parts[parts.length - 1])) return false
  let up = el.parent
  for (let i = parts.length - 2; i >= 0; i--) {
    while (up && !fits(up, parts[i])) up = up.parent
    if (!up) return false
    up = up.parent
  }
  return true
}
const INHERIT = ['font-size', 'font-weight', 'font-style', 'color', 'text-align', 'text-decoration', 'white-space']
function applyCss(el: El, rules: Rule[]) {
  const own = Object.assign({}, ...rules.filter((r) => matches(el, r.parts)).map((r) => r.css), el.attrs.style ? decls(el.attrs.style) : {}) as Css
  const base = el.parent?.css ?? {}
  el.css = { ...Object.fromEntries(INHERIT.filter((k) => base[k]).map((k) => [k, base[k]])), ...own }
  for (const k of el.kids) if (isEl(k)) applyCss(k, rules)
}
// Panjang CSS -> pt; persen terhadap `of`
const pt = (v: string | undefined, of = 0) => {
  const n = parseFloat(v ?? '')
  if (!Number.isFinite(n)) return 0
  return v!.endsWith('px') ? n * 0.75 : v!.endsWith('cm') ? n * 28.35 : v!.endsWith('%') ? (n * of) / 100 : n
}
const hex = (v: string | undefined) => {
  const m = v?.match(/#([\da-f]{6}|[\da-f]{3})\b/i)?.[1]
  return m ? (m.length === 3 ? [...m].map((c) => c + c).join('') : m).toUpperCase() : undefined
}
const line = (v: string | undefined): DocxLine | undefined => {
  const style = v?.match(/\b(solid|double|dotted|dashed)\b/)?.[1]
  if (!style) return undefined
  return { style: style === 'solid' ? 'single' : (style as DocxLine['style']), width: style === 'double' ? 0.75 : Math.max(0.5, Math.min(3, pt(v!.match(/[\d.]+(?:px|pt)/)?.[0]) || 0.5)), color: hex(v) ?? '000000' }
}
const sides = (css: Css): DocxSides | undefined => {
  const b: DocxSides = { top: line(css['border-top']), left: line(css['border-left']), bottom: line(css['border-bottom']), right: line(css['border-right']) }
  return b.top || b.left || b.bottom || b.right ? b : undefined
}
const pads = (css: Css) => (['top', 'right', 'bottom', 'left'] as const).map((k) => pt(css[`padding-${k}`])) as [number, number, number, number]

// ---------- Perkiraan lebar teks Arial ----------
const charEm = (c: string) => (/[ilj.,:;'|!]/.test(c) ? 0.25 : /[\s\u00a0ftrI()/-]/.test(c) ? 0.31 : /[mwMW%]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.69 : /[\u2190-\u27bf]/.test(c) ? 1 : 0.55)
const textWidth = (s: string, size: number, bold: boolean) => [...s].reduce((n, c) => n + charEm(c), 0) * size * (bold ? 1.07 : 1)

const BLOCK = new Set(['div', 'p', 'h1', 'h2', 'h3', 'table', 'ol', 'ul', 'li'])
const isBlock = (n: Node) => isEl(n) && BLOCK.has(n.tag)
const sizeOf = (css: Css) => pt(css['font-size']) || 10
const isBold = (css: Css) => /bold|[6-9]00/.test(css['font-weight'] ?? '')

// aislop-ignore-next-line complexity/function-too-long, complexity/deep-nesting -- pengubah HTML ke Word: fungsi bantu berbagi gambar, gaya & lebar halaman yang sama
export async function htmlToDocx(html: string, cssText: string, title: string, origin: string) {
  const root = parseHtml(html)
  const { page, rules } = parseCss(`${DEFAULT_CSS}\n${cssText}`)
  applyCss(root, rules)

  // Gambar yang dikenal: logo & tanda tangan digital
  const pictures = new Map<string, Buffer>()
  for (const src of new Set(all(root).filter((e) => e.tag === 'img').map((e) => e.attrs.src ?? ''))) {
    const token = src.match(/\/api\/ttd\/([a-f0-9]{32})$/)?.[1]
    const data = src.endsWith('/logo-pap.png') ? await loadLogo(origin) : token ? (await ttdImage(token))?.data : undefined
    if (data) pictures.set(src, data)
  }

  function image(el: El): DocxRun | null {
    const data = pictures.get(el.attrs.src ?? '')
    const px = data && imageSize(data)
    if (!px || !px.width || !px.height) return null
    const ratio = px.width / px.height
    // Tinggi / lebar dari CSS lalu atribut (px); batas agar tanda tangan lebar tidak melewati kolomnya
    let height = pt(el.css.height) || (el.attrs.height ? Number(el.attrs.height) * 0.75 : 0)
    let width = height ? height * ratio : (Number(el.attrs.width) || 120) * 0.75
    width = Math.min(width, pt(el.css['max-width'], 170) || 170)
    height = width / ratio
    return { text: '', image: { data: data!, type: px.type, width, height, alt: el.attrs.alt } }
  }

  // Isi baris (teks, gambar, tautan) -> runs; `avail` untuk membatasi garis isian kosong
  function inline(nodes: Node[], css: Css, avail: number, out: DocxRun[] = [], link?: string): DocxRun[] {
    const pre = /pre/.test(css['white-space'] ?? '')
    const style = (): Omit<DocxRun, 'text'> => ({ bold: isBold(css), italic: css['font-style'] === 'italic', underline: /underline/.test(css['text-decoration'] ?? ''), color: hex(css.color), size: sizeOf(css), link })
    for (const node of nodes) {
      if (!isEl(node)) {
        let text = pre ? node.replace(/\r/g, '') : node.replace(/[ \t\r\n]+/g, ' ')
        const last = out[out.length - 1]
        if (!pre && (!last || /[ \n]$/.test(last.text))) text = text.replace(/^ /, '')
        if (text) out.push({ text, ...style() })
      } else if (node.tag === 'br') out.push({ text: '\n', ...style() })
      else if (node.tag === 'img') { const img = image(node); if (img) out.push(img) }
      else if (node.cls.includes('oc-box')) out.push({ text: node.cls.includes('on') ? '\u2611' : '\u2610', size: 11.5, color: node.cls.includes('on') ? '0B7A5A' : '222222' })
      else {
        const from = out.length
        const href = node.tag === 'a' && node.attrs.href ? (node.attrs.href.startsWith('/') ? origin + node.attrs.href : node.attrs.href) : link
        inline(node.kids, node.css, avail, out, href)
        const under = line(node.css['border-bottom'])
        if (line(node.css['border-top'])) for (const r of out.slice(from)) { r.border = line(node.css['border-top']); if (r === out[from]) r.text = `\u00a0${r.text}`; if (r === out[out.length - 1]) r.text += '\u00a0' }
        else if (under) {
          // Garis isian: teks bergaris titik, dipanjangkan sampai lebar minimum (tidak melewati kolom)
          for (const r of out.slice(from)) r.underline = 'dotted'
          const size = sizeOf(node.css)
          const width = (runs: DocxRun[]) => runs.reduce((n, r) => n + textWidth(r.text, r.size ?? size, !!r.bold), 0)
          const room = Math.min(pt(node.css['min-width']), avail - (width(out.slice(0, from)) % avail) - 6) - width(out.slice(from))
          if (room > 0) out.push({ text: '\u00a0'.repeat(Math.floor(room / (size * 0.278))), underline: 'dotted', size, color: '777777' })
        }
      }
    }
    return out
  }

  function paragraph(nodes: Node[], el: El, avail: number): DocxParagraph | null {
    const runs = inline(nodes, el.css, avail)
    while (runs.length && !runs[runs.length - 1].image && /^[ \n]*$/.test(runs[runs.length - 1].text)) runs.pop()
    if (runs.length && !runs[runs.length - 1].image) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/ +$/, '')
    if (!runs.length) return null
    const align = el.css['text-align']
    return { runs, align: align === 'center' || align === 'right' ? align : undefined }
  }

  // Isi satu elemen blok -> paragraf / tabel. Tabel berurutan dipisah paragraf tipis agar tidak digabung Word.
  function blocks(el: El, avail: number): DocxBlock[] {
    const out: DocxBlock[] = []
    let buffer: Node[] = []
    const flush = () => {
      const p = paragraph(buffer, el, avail)
      buffer = []
      if (p) out.push(p)
    }
    for (const node of el.kids) {
      if (isEl(node) && node.tag === 'br' && /always/.test(node.css['page-break-before'] ?? '')) { flush(); out.push({ pageBreak: true, lineHeight: 1 }); continue }
      if (!isBlock(node)) { buffer.push(node); continue }
      flush()
      const kid = node as El
      const top = pt(kid.css['margin-top'])
      const bottom = pt(kid.css['margin-bottom'])
      if (kid.tag === 'table') { out.push({ lineHeight: 1, before: top }, table(kid, avail), { lineHeight: 1, after: bottom }); continue }
      const border = sides(kid.css)
      const pad = pads(kid.css)
      if (border && border.left) {
        // Kotak bergaris (div) = tabel satu sel
        out.push({ lineHeight: 1, before: top }, { widths: [avail], rows: [{ split: true, cells: [{ paras: blocks(kid, avail - pad[1] - pad[3]), borders: border, margins: pad }] }] }, { lineHeight: 1, after: bottom })
        continue
      }
      const inner = blocks(kid, avail - pad[3])
      if (!inner.length) { if (/pap-sheet/.test(kid.attrs.class ?? '')) continue; inner.push({ runs: [{ text: '', size: sizeOf(kid.css) }] }) }
      const first = inner[0]
      const last = inner[inner.length - 1]
      if (!('rows' in first)) { first.before = Math.max(first.before ?? 0, top) + (border ? 0 : pad[0]); if (border) first.borders = border; if (pt(kid.css.height)) first.minLine = pt(kid.css.height) }
      if (!('rows' in last)) last.after = Math.max(last.after ?? 0, bottom)
      // Judul bagian tidak tertinggal sendirian di bawah halaman
      if (/^h[1-3]$/.test(kid.tag) || kid.cls.includes('ta1-h')) for (const b of inner) if (!('rows' in b)) b.keepNext = true
      if (pad[3]) for (const b of inner) if (!('rows' in b)) b.indent = (b.indent ?? 0) + pad[3]
      out.push(...inner)
    }
    flush()
    // Jarak antarparagraf mengikuti aturan CSS (margin bertemu = yang terbesar), jarak luar isi sel dibuang oleh pemanggil
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1]
      const b = out[i]
      if ('rows' in a || 'rows' in b) continue
      const gap = Math.max(a.after ?? 0, b.before ?? 0)
      a.after = 0
      b.before = gap
    }
    return out.filter((b, i) => 'rows' in b || b.runs || b.pageBreak || b.before || b.after || (out[i - 1] && 'rows' in out[i - 1] && out[i + 1] && 'rows' in out[i + 1]))
  }

  // Lebar kolom: dari CSS bila ada, sisanya mengikuti isi (seperti tabel otomatis di browser)
  // aislop-ignore-next-line complexity/deep-nesting -- hitungan lebar per baris, sel, dan kolom gabungan
  function columns(rows: El[][], total: number, full: boolean) {
    const count = Math.max(1, ...rows.map((r) => r.reduce((n, c) => n + (Number(c.attrs.colspan) || 1), 0)))
    const fixed = Array.from({ length: count }, () => 0)
    const min = Array.from({ length: count }, () => 8)
    const max = Array.from({ length: count }, () => 8)
    const text = Array.from({ length: count }, () => false) // kolom berisi teks (bukan nomor / nominal): yang mendapat sisa lebar
    for (const row of rows) {
      let col = 0
      for (const cell of row) {
        const span = Number(cell.attrs.colspan) || 1
        if (span === 1) {
          const [, right, , left] = pads(cell.css)
          if (cell.tag === 'td' && !/right|center/.test(cell.css['text-align'] ?? '')) text[col] = true
          fixed[col] = Math.max(fixed[col], pt(cell.css.width ?? cell.attrs.width, total))
          for (const b of blocks(cell, 1000)) {
            if ('rows' in b) continue
            for (const runs of (b.runs ?? []).map((r) => (typeof r === 'string' ? { text: r } : r)).reduce<DocxRun[][]>((ls, r) => { r.text.split('\n').forEach((t, i) => { if (i) ls.push([]); ls[ls.length - 1].push({ ...r, text: t }) }); return ls }, [[]])) {
              const width = runs.reduce((n, r) => n + (r.image ? r.image.width : textWidth(r.text.replace(/\u00a0{4,}/g, ''), r.size ?? 10, !!r.bold)), 0) + left + right + 3
              const words = runs.flatMap((r) => (r.image ? [r.image.width] : r.text.split(/ |\u00a0{4,}/).map((w) => textWidth(w, r.size ?? 10, !!r.bold))))
              // Angka / nominal rata kanan & label nowrap tidak dipecah
              const solid = (cell.tag === 'td' && cell.css['text-align'] === 'right') || /nowrap/.test(cell.css['white-space'] ?? '')
              max[col] = Math.max(max[col], width)
              min[col] = Math.max(min[col], solid ? Math.min(width, 180) : Math.max(...words, 0) + left + right + 3)
            }
          }
        }
        col += span
      }
    }
    for (let i = 0; i < count; i++) if (fixed[i]) { min[i] = Math.max(min[i], fixed[i]); max[i] = min[i] }
    const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)
    // Sel gabungan (mis. alamat): lebarkan kolom terakhirnya selama masih muat
    for (const row of rows) {
      let col = 0
      for (const cell of row) {
        const span = Number(cell.attrs.colspan) || 1
        if (span > 1 && !full) {
          const need = Math.max(0, ...blocks(cell, 1000).map((b) => ('rows' in b ? 0 : textWidth((b.runs ?? []).map((r) => (typeof r === 'string' ? r : r.text)).join(''), sizeOf(cell.css), false)))) + 12
          const more = Math.min(need - sum(max.slice(col, col + span)), total - sum(max))
          if (more > 0) max[col + span - 1] += more
        }
        col += span
      }
    }
    if (!full && sum(max) <= total) return max
    const free = max.map((_, i) => i).filter((i) => !fixed[i])
    const flex = free.some((i) => text[i]) ? free.filter((i) => text[i]) : free.length ? free : max.map((_, i) => i)
    const base = sum(max) <= total ? max : min
    const extra = total - sum(base)
    if (extra <= 0) return base.map((w) => (w * total) / sum(base))
    const weight = flex.map((i) => (base === max ? max[i] : max[i] - min[i]) || 0.01)
    return base.map((w, i) => (flex.includes(i) ? w + (extra * weight[flex.indexOf(i)]) / sum(weight) : w))
  }

  function table(el: El, avail: number): DocxTable {
    const trs = all(el).filter((e) => e.tag === 'tr' && closest(e, 'table') === el)
    const cellsOf = (tr: El) => tr.kids.filter(isEl).filter((c) => c.tag === 'td' || c.tag === 'th')
    const width = pt(el.css.width ?? el.attrs.width, avail)
    const widths = columns(trs.map(cellsOf), width || avail, !!width)
    // Baris tanda tangan tidak terpisah halaman
    const keep = el.cls.some((c) => /sign/.test(c))
    const outer = sides(el.css)
    return {
      widths,
      rows: trs.map((tr, r) => {
        let col = 0
        const cells = cellsOf(tr).map((cell): DocxCell => {
          const span = Number(cell.attrs.colspan) || 1
          const margins = pads(cell.css)
          const own = widths.slice(col, col + span).reduce((n, w) => n + w, 0)
          col += span
          const paras = blocks(cell, own - margins[1] - margins[3])
          const first = paras[0]
          const last = paras[paras.length - 1]
          if (first && !('rows' in first) && !first.runs && paras.length > 1) paras.shift()
          else if (first && !('rows' in first) && !first.borders) first.before = 0
          if (last && !('rows' in last)) last.after = 0
          if (keep) for (const p of paras) if (!('rows' in p) && !(r === trs.length - 1 && p === last)) p.keepNext = true
          const valign = cell.css['vertical-align']
          const borders = sides(cell.css) ?? {}
          if (outer && r === trs.length - 1 && outer.bottom) borders.bottom = outer.bottom
          return { paras: paras.length ? paras : [{ runs: [{ text: '', size: sizeOf(cell.css) }] }], span, margins, borders, fill: hex(cell.css.background), valign: valign === 'top' ? 'top' : valign === 'bottom' ? 'bottom' : 'center' }
        })
        return { cells, header: tr.parent?.tag === 'thead', height: Math.max(0, ...cellsOf(tr).map((c) => pt(c.css.height))) || undefined }
      }).filter((r) => r.cells.length),
    }
  }

  const marginY = pt(page['margin-top']) || 42
  const marginX = pt(page['margin-right']) || 42
  const list = blocks(root, 595.3 - marginX * 2)
  return writeDocx(list, { title, margin: marginY, marginX, marginBottom: Math.min(marginY, 34), fontSize: sizeOf(root.css), color: hex(root.css.color) })
}
function closest(el: El, tag: string) {
  let up = el.parent
  while (up && up.tag !== tag) up = up.parent
  return up
}

// Respons unduhan .docx
export async function docxResponse(name: string, html: string, css: string, origin: string) {
  const file = await htmlToDocx(html, css, name, origin)
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': DOCX_TYPE,
      'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]+/g, '_')}.docx"`,
      'Cache-Control': 'no-store',
    },
  })
}
