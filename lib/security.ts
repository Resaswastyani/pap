// Pengaman umum: anti-CSRF (cek asal request) dan tipe file yang aman dibuka di browser (anti-XSS lewat file unggahan).
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// Anti-CSRF: request yang mengubah data (POST/PUT/PATCH/DELETE) dari browser harus berasal dari situs ini sendiri.
// - Sec-Fetch-Site dikirim semua browser modern: 'cross-site' / 'same-site' (situs lain, termasuk subdomain lain
//   *.pandawaamerta.co.id) ditolak; cookie SameSite=Lax tidak melindungi dari subdomain lain.
// - Origin (bila ada) harus sama dengan host yang diminta.
// - Panggilan server-ke-server (gateway WA, cron, skrip) tidak membawa header ini dan tetap dilayani; endpoint itu
//   memakai rahasia / sesi sendiri.
// Mengembalikan pesan penolakan, atau null bila request boleh diproses.
export function originError(request: Request): string | null {
  if (SAFE_METHODS.has(request.method)) return null
  const site = request.headers.get('sec-fetch-site')
  if (site === 'cross-site' || site === 'same-site') return 'Permintaan ditolak: berasal dari situs lain.'
  const origin = request.headers.get('origin')
  if (!origin) return null
  const hosts = [request.headers.get('x-forwarded-host'), request.headers.get('host'), new URL(request.url).host].filter(Boolean)
  let originHost = ''
  try { originHost = new URL(origin).host } catch { /* Origin "null" / tidak valid */ }
  return originHost && hosts.includes(originHost) ? null : 'Permintaan ditolak: asal permintaan tidak sah.'
}

// Tipe file yang boleh tampil langsung di browser. SVG, HTML, XML, dsb. bisa berisi skrip, jadi selalu diunduh.
const INLINE_TYPES = /^(image\/(png|jpe?g|gif|webp|bmp|avif|heic|heif)|application\/pdf|video\/[\w.+-]+|audio\/[\w.+-]+)$/i

export function isInlineSafe(mime: string | null | undefined) {
  return INLINE_TYPES.test(String(mime ?? '').split(';')[0].trim())
}

// Content-Type yang dikirim untuk file unggahan: tipe aman apa adanya, selain itu dipaksa jadi unduhan biner
export function safeContentType(mime: string | null | undefined) {
  return isInlineSafe(mime) ? String(mime).split(';')[0].trim() : 'application/octet-stream'
}
