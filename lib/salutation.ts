// Sapaan kontak di surat, dari isian "Up. (nama kontak)": "Bu Puspa" -> "Ibu Puspa". Tanpa gelar tidak ditebak: "Bapak/Ibu Puspa".
const GELAR: [RegExp, string][] = [
  [/^(?:bapak|bpk|bp|pak)\s*(?:\/|&|dan|atau)\s*(?:ibu|bu)\b[\s.]*/i, 'Bapak/Ibu'],
  [/^(?:ibu|bu)\b[\s.]*/i, 'Ibu'],
  [/^(?:bapak|bpk|bp|pak)\b[\s.]*/i, 'Bapak'],
]
export function sapaan(kontak: string | null | undefined) {
  // Keterangan dalam kurung (jabatan) & tanda baca di ujung tidak ikut
  const teks = String(kontak ?? '').replace(/\([^)]*\)/g, ' ').replace(/^(?:up|u\.p)\b[\s.:]*/i, '').replace(/\s+/g, ' ').replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '')
  const gelar = GELAR.find(([re]) => re.test(teks))
  const nama = (gelar ? teks.replace(gelar[0], '') : teks).trim()
  if (/^(?:mr|mrs|ms|miss|kak|mas|mbak|sdr|sdri|saudara|saudari)\b/i.test(nama) && !gelar) return nama.charAt(0).toUpperCase() + nama.slice(1)
  const rapi = nama.replace(/(^|\s)(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  return `${gelar?.[1] ?? 'Bapak/Ibu'}${/\p{L}/u.test(rapi) ? ` ${rapi}` : ''}`
}
