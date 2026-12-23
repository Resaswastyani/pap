// Gambar untuk dokumen Word (server-only): logo dan tanda tangan digital dibaca langsung, bukan lewat link.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { prSignatureImage } from '@/lib/purchase-requests'
import { signatureImage } from '@/lib/quotation-signature'
import { taSignatureImage } from '@/lib/tech-analysis-signature'

// Tanda tangan digital: Penawaran, Analisa Teknik, lalu Pengajuan Pembelian (token acak unik di masing-masing tabel)
export const ttdImage = async (token: string) => (await signatureImage(token)) ?? (await taSignatureImage(token)) ?? (await prSignatureImage(token))

// Logo dari folder public; bila server dijalankan dari folder lain, diambil lewat alamat aplikasi
export async function loadLogo(origin: string) {
  try {
    return await readFile(path.join(process.cwd(), 'public', 'logo-pap.png'))
  } catch {
    const res = await fetch(`${origin}/logo-pap.png`)
    if (!res.ok) throw new Error(`Logo dokumen tidak bisa dibaca (${res.status}).`)
    return Buffer.from(await res.arrayBuffer())
  }
}
