// Template surat penawaran / surat order / proforma invoice (server-only).
// Satu isi (quotationView) dipakai halaman cetak (/cetak/quotation/[id] -> PDF lewat dialog cetak)
// dan ekspor Word (/api/quotations/[id]/word, lib/quotation-docx.ts).
import { loadSettings } from '@/lib/hpp'
import { PPN_NOTE, ppnNoteLine } from '@/lib/ppn-note'
import { validSignatures, type QuotationSignature } from '@/lib/quotation-signature'
import { sapaan } from '@/lib/salutation'
import { loadQuotation, loadQuotationItems, QUOTATION_APPROVAL_REQUIRED, requireQuotation } from '@/lib/quotations'
import type { UserProfile } from '@/lib/users'

export type DocJenis = 'penawaran' | 'order' | 'proforma'
const JUDUL: Record<DocJenis, string> = { penawaran: 'SURAT PENAWARAN HARGA', order: 'SURAT ORDER (KONFIRMASI PESANAN)', proforma: 'PROFORMA INVOICE' }
export const readJenis = (raw: string | null | undefined): DocJenis => (raw === 'order' || raw === 'proforma' ? raw : 'penawaran')

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const tanggal = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}
// Cara kirim untuk surat order / proforma
const kirimVia = (q: Record<string, unknown>) =>
  q.pengiriman === 'driver_pap' ? `dikirim armada PT. Pandawa Amerta Packindo${q.driver_nama ? ` (${q.driver_nama})` : ''}`
    : q.expedition_name ? `via ekspedisi ${q.expedition_name}`
    : q.pengiriman === 'ambil' ? 'diambil sendiri oleh customer' : ''
const signedAt = (v: string) => { const [d, t] = v.split(' '); return `${tanggal(d)}${t ? ` ${t.slice(0, 5)} WIB` : ''}` }
const rp = (v: number, digits = 0) => `Rp ${v.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

type Quotation = Awaited<ReturnType<typeof loadQuotation>>

// Data dokumen; melempar ApiError bila tidak berhak. missingOrder: surat order / proforma belum dibuat.
export async function loadQuotationDocument(id: number, user: UserProfile, jenis: DocJenis) {
  requireQuotation(user)
  const q = await loadQuotation(id, user)
  if (jenis !== 'penawaran' && !q.order_nomor) return { q, items: [], doc: {} as Record<string, string>, signatures: {} as Awaited<ReturnType<typeof validSignatures>>, missingOrder: true }
  const [items, doc] = await Promise.all([loadQuotationItems(q.id), loadSettings('doc.')])
  // Tanda tangan digital yang masih sah (isi penawaran tidak berubah sejak ditandatangani)
  const signatures = await validSignatures(q.id, q, items)
  return { q, items, doc, signatures, missingOrder: false }
}

export const documentNomor = (q: Quotation, jenis: DocJenis) => String(jenis === 'order' ? q.order_nomor : jenis === 'proforma' ? q.proforma_nomor : q.nomor)

// Isi dokumen siap cetak (teks polos, belum di-escape): satu sumber untuk halaman cetak / PDF (HTML) dan Word (.docx)
type Sign = { title: string; nama: string; org: string; ttd?: QuotationSignature; catatan?: string[] }
export type QuotationView = ReturnType<typeof quotationView>
// aislop-ignore-next-line complexity/function-too-long -- menyusun seluruh isi penawaran sebagai satu sumber untuk PDF & Word
export function quotationView({ q, items, doc, signatures }: Awaited<ReturnType<typeof loadQuotationDocument>>, jenis: DocJenis, origin = '') {
  const ttdPerusahaan = signatures.perusahaan
  const ttdCustomer = signatures.customer
  // Link verifikasi publik yang tercetak di dokumen
  const verifyBase = (process.env.APP_URL ?? '').replace(/\/$/, '') || origin
  const perusahaan = doc.nama || 'PT. Pandawa Amerta Packindo'
  const ongkir = jenis === 'penawaran' ? 0 : Number(q.ongkir ?? 0)
  const grand = q.total + ongkir
  const dp = q.dp_persen ? Math.round((grand * q.dp_persen) / 100) : null
  const tagihan = jenis === 'proforma' ? (q.terbayar > 0 ? Math.max(0, grand - q.terbayar) : dp ?? grand) : null
  const angka = (n: number | null) => Number(n ?? 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })
  const tarif = q.pakai_ongkir && q.ongkir_per_kg ? rp(q.ongkir_per_kg, q.ongkir_per_kg % 1 ? 2 : 0) : null

  const meta: { label: string; value: string; bold?: boolean }[] = [{ label: 'Nomor', value: documentNomor(q, jenis) }]
  const addMeta = (label: string, value: unknown, bold = false) => { if (value) meta.push({ label, value: String(value), bold }) }
  if (jenis !== 'penawaran') addMeta('Ref. penawaran', q.nomor)
  addMeta('Kepada', q.kepada, true)
  addMeta('Up.', q.kontak)
  addMeta('Telepon', q.telepon)
  addMeta('WA', q.whatsapp)
  addMeta('Alamat', q.alamat)
  if (jenis !== 'penawaran') addMeta('Pengiriman', [q.tanggal_kirim ? `rencana ${tanggal(q.tanggal_kirim)}` : '', kirimVia(q)].filter(Boolean).join(' · '))

  const totals: { label: string; value: string; grand?: boolean }[] = []
  const total = (label: string, value: string, isGrand = false) => totals.push({ label, value, grand: isGrand })
  total('Subtotal', rp(q.subtotal))
  if (q.pakai_diskon && q.diskon > 0) {
    total(`Diskon${q.diskon_tipe === 'persen' ? ` ${angka(q.diskon_nilai)}%` : ''}`, `- ${rp(q.diskon)}`)
    total('Harga setelah diskon', rp(q.subtotal - q.diskon))
  }
  if (q.pakai_ppn) total(`PPN ${q.ppn_persen}%`, rp(q.ppn))
  if (tarif) {
    if (q.ongkir_kirim > 0) total(`Ongkos kirim (${tarif} / kg × ${angka(q.ongkir_berat_kg)} kg)`, rp(q.ongkir_kirim))
    else total('Ongkos kirim (per kg)', `${tarif} / kg`)
  }
  if (ongkir > 0) total('Ongkos kirim', rp(ongkir))
  total('TOTAL', rp(grand), true)
  if (jenis !== 'penawaran' && q.terbayar > 0) total('Sudah dibayar', `- ${rp(q.terbayar)}`)
  if (tagihan !== null) total(q.terbayar > 0 ? 'SISA TAGIHAN' : dp ? `DP ${q.dp_persen}% YANG HARUS DIBAYAR` : 'TAGIHAN', rp(tagihan), true)

  // Keterangan PPN = baris di Syarat & ketentuan. Dicetak terpisah hanya untuk penawaran lama yang belum diedit,
  // dan di proforma (tidak mencetak syarat) bila barisnya ada di syarat penawaran.
  const notes: string[] = []
  const ppnNote = q.pakai_ppn ? null : q.ppn_note_auto ? PPN_NOTE : jenis === 'proforma' ? ppnNoteLine(q.syarat) : null
  if (ppnNote) notes.push(ppnNote)
  if (tarif) {
    notes.push(q.ongkir_kirim > 0
      ? `Total sudah termasuk ongkos kirim ${tarif} per kg untuk perkiraan berat ${angka(q.ongkir_berat_kg)} kg; ongkir akhir mengikuti berat kiriman.`
      : `Ongkos kirim ${tarif} per kg dihitung dari berat kiriman dan belum termasuk dalam total.`)
  }

  const sign = (title: string, nama: string, org: string, ttd?: QuotationSignature): Sign => ({
    title, nama: ttd?.nama || nama, org, ttd,
    catatan: ttd && [`Ditandatangani secara digital ${signedAt(ttd.signed_at)}`, `Verifikasi: ${verifyBase}/verifikasi/ttd/${ttd.token}`],
  })
  const signs: [Sign | null, Sign] = [
    jenis === 'order' ? sign('Disetujui pemesan,', q.kontak || '(.........................)', q.kepada, ttdCustomer)
      : jenis === 'penawaran' && ttdCustomer ? sign('Disetujui,', ttdCustomer.nama, q.kepada, ttdCustomer) : null,
    sign('Hormat kami,', doc.penandatangan || q.created_name, perusahaan, ttdPerusahaan),
  ]
  // Nomor Telepon / WA di kop: yang dipilih di penawaran; kosong = semua nomor di Template dokumen
  const telepon = String(q.telepon_kop || doc.telepon || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return {
    perusahaan,
    kop: ['Flexible Plastic Packaging Manufacture', doc.alamat, telepon.length ? `Telp/WA: ${telepon.join(' · ')}` : '', doc.email].filter(Boolean),
    tanggal: `${doc.kota ? `${doc.kota}, ` : ''}${tanggal(jenis === 'penawaran' ? q.tanggal : String(q.order_at ?? q.tanggal))}`,
    judul: JUDUL[jenis],
    draft: QUOTATION_APPROVAL_REQUIRED && jenis === 'penawaran' && q.status === 'draft' && q.approval !== 'disetujui' ? 'DRAFT — belum disetujui Kepala Marketing / GM, jangan dikirim ke customer' : null,
    meta,
    pembuka: {
      penawaran: 'Bersama ini kami sampaikan penawaran harga produk kemasan plastik sebagai berikut:',
      order: 'Terima kasih atas kepercayaan Anda. Berikut konfirmasi pesanan yang akan kami produksi:',
      proforma: 'Berikut tagihan sementara (proforma) atas pesanan Anda:',
    }[jenis],
    items: items.map((it) => ({
      nama: it.nama_produk, spesifikasi: it.spesifikasi, qty: `${it.qty.toLocaleString('id-ID')} ${it.satuan}`,
      harga: rp(it.harga_satuan, it.harga_satuan % 1 ? 2 : 0), subtotal: rp(it.subtotal),
    })),
    totals,
    notes,
    catatanOrder: jenis !== 'penawaran' && q.catatan_order ? String(q.catatan_order) : null,
    dp: jenis === 'order' && dp ? { persen: q.dp_persen as number, nominal: rp(dp) } : null,
    syarat: jenis === 'proforma' ? [] : String(q.syarat ?? '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.replace(/^\s*[-•\d.]+\s*/, '')),
    // Rekening hanya dicetak di Proforma Invoice (tagihan); surat penawaran & surat order tanpa rekening
    rekening: jenis === 'proforma' ? String(q.rekening || doc.rekening || '') : '',
    penutup: jenis === 'penawaran' ? `Demikian surat penawaran harga ini kami sampaikan. Atas perhatian dan kesempatan yang diberikan, kami mengucapkan terima kasih. Besar harapan kami dapat menjalin kerja sama yang baik, dan kami menantikan kabar baik dari ${sapaan(q.kontak)}.`
      : jenis === 'proforma' ? 'Mohon lakukan pembayaran ke rekening di atas dan kirimkan bukti transfer kepada kami.' : null,
    signs,
  }
}

// HTML untuk halaman cetak / PDF
export function quotationDocumentHtml(data: Awaited<ReturnType<typeof loadQuotationDocument>>, jenis: DocJenis, logoSrc: string) {
  const origin = logoSrc.replace(/\/logo-pap\.png$/, '')
  const v = quotationView(data, jenis, origin)
  const sign = (s: Sign | null) => !s ? '<td>&nbsp;</td>' : s.ttd
    ? `<td><p>${esc(s.title)}</p><div class="sig"><img src="${esc(`${origin}/api/ttd/${s.ttd.token}`)}" alt="Tanda tangan ${esc(s.nama)}" height="72"></div><p><b>${esc(s.nama)}</b></p>${s.ttd.jabatan ? `<p>${esc(s.ttd.jabatan)}</p>` : ''}<p>${esc(s.org)}</p><p class="sig-note">${(s.catatan ?? []).map(esc).join('<br>')}</p></td>`
    : `<td><p>${esc(s.title)}</p><div class="space">&nbsp;</div><p><b>${esc(s.nama)}</b></p><p>${esc(s.org)}</p></td>`

  return `<div class="pap-sheet">
<table class="pap-sheet-head"><tbody><tr>
  <td class="logo"><img src="${esc(logoSrc)}" alt="" width="120"></td>
  <td><h1>${esc(v.perusahaan)}</h1>${v.kop.map((l) => `<p>${esc(l)}</p>`).join('')}</td>
</tr></tbody></table>
<p class="pap-sheet-date">${esc(v.tanggal)}</p>
<h2 class="pap-sheet-title">${v.judul}</h2>
${v.draft ? `<p class="pap-sheet-draft">${esc(v.draft)}</p>` : ''}
<table class="pap-sheet-meta"><tbody>
  ${v.meta.map((m) => `<tr><td>${esc(m.label)}</td><td>: ${m.bold ? `<b>${esc(m.value)}</b>` : esc(m.value)}</td></tr>`).join('')}
</tbody></table>
<p>Dengan hormat,<br>${v.pembuka}</p>
<table class="pap-sheet-items">
  <thead><tr><th>No</th><th>Produk &amp; spesifikasi</th><th>Jumlah</th><th>Harga satuan</th><th>Jumlah harga</th></tr></thead>
  <tbody>${v.items.map((it, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(it.nama)}</b>${it.spesifikasi ? `<div class="spec">${esc(it.spesifikasi)}</div>` : ''}</td><td class="r">${esc(it.qty)}</td><td class="r">${it.harga}</td><td class="r">${it.subtotal}</td></tr>`).join('')}</tbody>
  <tfoot>${v.totals.map((t) => `<tr${t.grand ? ' class="grand"' : ''}><td colspan="4" class="r">${esc(t.label)}</td><td class="r">${esc(t.value)}</td></tr>`).join('')}</tfoot>
</table>
${v.notes.map((n) => `<p class="pap-sheet-note">${esc(n)}</p>`).join('')}
${v.catatanOrder ? `<h3>Catatan pesanan</h3><p class="pre">${esc(v.catatanOrder)}</p>` : ''}
${v.dp ? `<p>Pembayaran: DP ${v.dp.persen}% sebesar <b>${v.dp.nominal}</b> sebelum produksi dimulai, pelunasan sebelum barang dikirim.</p>` : ''}
${v.syarat.length ? `<h3>Syarat &amp; ketentuan</h3><ol>${v.syarat.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>` : ''}
${v.rekening ? `<h3>Pembayaran ke</h3><p class="pre">${esc(v.rekening)}</p>` : ''}
${v.penutup ? (jenis === 'penawaran' ? `<br><p>${esc(v.penutup)}</p><br>` : `<p>${esc(v.penutup)}</p>`) : ''}
<table class="pap-sheet-sign"><tbody><tr>
  ${v.signs.map(sign).join('')}
</tr></tbody></table>
</div>`
}

// CSS untuk file Word berformat HTML di dokumen lain, mis. lib/so-document.ts (Word tidak membaca globals.css; hanya subset CSS sederhana yang didukung)
export const WORD_CSS = `
@page { size: 21cm 29.7cm; margin: 1.1cm 1.6cm; }
body { font-family: Arial, sans-serif; font-size: 10pt; color: #111; }
img { max-width: 100%; height: auto; }
.pap-sheet-head { width: 100%; border-collapse: collapse; border-bottom: 3px double #1f2a5a; }
.pap-sheet-head td { vertical-align: middle; padding: 0 12pt 8pt 0; }
.pap-sheet-head td.logo { width: 100pt; }
.pap-sheet-head h1 { margin: 0; font-size: 16pt; color: #1f2a5a; }
.pap-sheet-head p { margin: 0; color: #444; font-size: 9.5pt; }
.pap-sheet-title { margin: 10pt 0 8pt; text-align: center; font-size: 12.5pt; text-decoration: underline; }
.pap-sheet-draft { padding: 4pt; border: 2px dashed #b42318; color: #b42318; text-align: center; font-weight: bold; }
.pap-sheet-date { margin: 10pt 0 0; text-align: right; }
.pap-sheet-meta { border-collapse: collapse; margin-bottom: 10pt; }
.pap-sheet-meta td { padding: 1pt 10pt 1pt 0; vertical-align: top; }
.pap-sheet-items { width: 100%; border-collapse: collapse; margin: 8pt 0; }
.pap-sheet-items th, .pap-sheet-items td { padding: 3pt 6pt; border: 1px solid #9aa0b4; vertical-align: top; }
.pap-sheet-items th { background: #eef0f7; font-size: 9.5pt; }
.pap-sheet-items .r { text-align: right; }
.pap-sheet-items .c { text-align: center; }
.pap-sheet-items .spec { color: #444; font-size: 9.5pt; }
.pap-sheet-items tfoot td { font-weight: bold; }
.pap-sheet-items tr.grand td { background: #eef0f7; font-size: 11pt; }
.pap-sheet-note { color: #444; font-style: italic; }
h3 { margin: 10pt 0 2pt; font-size: 10.5pt; }
.pre { white-space: pre-wrap; margin: 0; }
.pap-sheet-sign { width: 100%; margin-top: 12pt; border-collapse: collapse; }
.pap-sheet-sign td { width: 50%; text-align: center; vertical-align: top; }
.pap-sheet-sign p { margin: 0; }
.pap-sheet-sign .space { height: 50pt; }
.pap-sheet-sign .sig { height: 60pt; }
.pap-sheet-sign .sig img { height: 56pt; width: auto; }
.pap-sheet-sign .sig-note { margin-top: 3pt; color: #667; font-size: 7pt; }
`
