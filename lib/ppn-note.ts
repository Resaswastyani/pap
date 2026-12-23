// Kalimat "Harga belum termasuk PPN" adalah baris biasa di Syarat & ketentuan (bisa diedit / dihapus Marketing).
// Dipakai form penawaran (browser) dan template dokumen (server).
export const PPN_NOTE = 'Harga belum termasuk PPN.'

const splitLines = (text: string) => text.split(/\r?\n/)
// Baris yang isinya hanya keterangan PPN; baris gabungan ("belum termasuk PPN dan ongkir") dianggap teks biasa
const ONLY_PPN = /^\W*harga\s+belum\s+termasuk\s+ppn[\s\d.,%()]*$/i
const MENTIONS_PPN = /belum\s+termasuk\s+ppn/i

export const ppnNoteLine = (syarat: string | null | undefined) => splitLines(syarat ?? '').find((l) => MENTIONS_PPN.test(l))?.trim() ?? null

// PPN dikenakan: baris keterangan dilepas. Tanpa PPN: baris dari template dipasang bila belum ada (template tanpa baris itu = tidak ditambah).
export function syncPpnNote(syarat: string, pakaiPpn: boolean, template: string | null | undefined) {
  if (pakaiPpn) return splitLines(syarat).filter((l) => !ONLY_PPN.test(l)).join('\n')
  const line = splitLines(template ?? '').find((l) => ONLY_PPN.test(l))?.trim()
  return !line || ppnNoteLine(syarat) ? syarat : [line, syarat].filter(Boolean).join('\n')
}

// Penawaran lama (ppn_note_auto): keterangannya dulu dicetak otomatis; saat diedit / direvisi dipindah ke teks syarat
export const withLegacyPpnNote = (syarat: string, legacy: boolean) => (legacy && !ppnNoteLine(syarat) ? [PPN_NOTE, syarat].filter(Boolean).join('\n') : syarat)
