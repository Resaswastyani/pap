// Rumus Simulator Kalkulator Harga Jual, sama dengan Excel "Simulator Kalkulator Harga Jual".
// Tanpa akses database: dipakai layar (hitung langsung) dan server (penentu status persetujuan).
export const PPN = 0.11
export const BAHAN = ['hd', 'pe', 'pp'] as const
export type Bahan = (typeof BAHAN)[number]
export const CETAK = ['Polos', 'Print 1W', 'Print 2W', 'Print 3W', 'Print 4W'] as const

export type Acuan = {
  judul: string; nama_order: string; lebar: number; tebal: number; kec_blow: number
  per_warna: number; tinta_persen?: number; gpf_polos: number; waste_persen: number; jumlah_order: number; supplier: string
}
// Harga dari menu Info Harga Bahan Baku (Rp/kg, belum PPN)
export type HargaBiji = { harga: number; tanggal: string; supplier: string }
// harga: per jenis cetak (urutan CETAK), null = tidak diisi
// Acuan yang boleh diubah Super Admin khusus untuk satu simulasi (acuan awal tidak berubah)
export const KHUSUS = [
  { key: 'kec_blow', label: 'Kec blow (cm/det)', min: 1, max: 1000, rupiah: false },
  { key: 'tinta_persen', label: 'HPP tinta solvent (%)', min: 0, max: 100, rupiah: false },
  { key: 'gpf_polos', label: 'GPF polos (Rp)', min: 0, max: 1_000_000, rupiah: true },
  { key: 'per_warna', label: 'HPP tinta per warna (Rp)', min: 0, max: 1_000_000, rupiah: true },
  { key: 'waste_persen', label: 'Waste & BS (%)', min: 0, max: 100, rupiah: false },
] as const
export type Khusus = Partial<Record<(typeof KHUSUS)[number]['key'], number>>
// include_ppn hanya true di simulasi lama; sekarang harga selalu sudah termasuk PPN
export type Isian = { lebar: number; tebal: number; jumlah_order: number; include_ppn: boolean; harga: (number | null)[] }

const DENSITAS = 0.9
const kecepatan = (blow: number, lebar: number, tebal: number) => {
  const meterPerJam = (blow / 100) * 3600
  const beratPerJam = (meterPerJam * lebar) / 100 * 2 * DENSITAS * tebal
  return { meterPerJam, beratPerJam, beratPerHari: beratPerJam * 24 }
}
const perCetak = (polos: number, perWarna: number) => CETAK.map((_, i) => polos + perWarna * i)
export const denganPpn = (harga: number) => Math.round(harga * (100 + PPN * 100)) / 100

// Tiap jenis bahan punya acuan sendiri. HPP tinta mengurangi GPF hasil hanya untuk HD & PE; di Excel PP tidak dikurangi
export function hitung(acuan: Acuan, biji: number, isian: Isian, bahan: Bahan) {
  // Simulasi dari sebelum revisi tidak punya tinta_persen: tetap dihitung dengan rumus lama
  const tintaPersen = (acuan.tinta_persen ?? 0) / 100
  const tintaStandar = acuan.per_warna * tintaPersen
  // Mengikuti Excel: 1W & 2W ditambah (per warna - tinta), 3W & 4W ditambah sebesar tinta. Hanya tampilan, tidak dipakai di hitungan order
  const gpfStandar = [0, 1, 2, 3, 4].map((w) => acuan.gpf_polos + Math.min(w, 2) * (acuan.per_warna - tintaStandar) + Math.max(w - 2, 0) * (tintaStandar || acuan.per_warna))
  const standar = { ...kecepatan(acuan.kec_blow, acuan.lebar, acuan.tebal), tinta: tintaStandar, gpf: gpfStandar }
  const laju = kecepatan(acuan.kec_blow, isian.lebar, isian.tebal)
  const perWarna = (acuan.tebal / isian.tebal) * acuan.per_warna
  const tinta = perWarna * tintaPersen
  const order = { ...laju, perWarna, tinta, gpf: perCetak((acuan.gpf_polos * standar.beratPerHari) / laju.beratPerHari, perWarna - tinta) }
  const bijiIncl = denganPpn(biji)
  const waste = (bijiIncl * acuan.waste_persen) / 100
  const hpp = bijiIncl + waste
  const hari = isian.jumlah_order / laju.beratPerHari
  const baris = CETAK.map((cetak, i) => {
    const batas = hpp + order.gpf[i] * (1 + PPN)
    const minimal = Math.round(batas)
    const diketik = isian.harga[i]
    if (!diketik) return { cetak, minimal, hargaIncl: null, indeks: null, gpf: null, selisih: null, dibawah: false }
    const hargaIncl = isian.include_ppn ? denganPpn(diketik) : diketik
    const gpf = (hargaIncl - hpp) * (1 - PPN) - (bahan !== 'pp' && i > 0 ? tinta : 0)
    // Toleransi pembulatan setengah rupiah, supaya mengetik harga minimal yang tampil pasti lolos
    const dibawah = hargaIncl < batas - 0.5
    return { cetak, minimal, hargaIncl, indeks: dibawah ? hargaIncl / batas : Math.max(1, hargaIncl / batas), gpf, selisih: gpf - order.gpf[i], dibawah }
  })
  const indeks = baris.flatMap((b) => (b.indeks === null ? [] : [b.indeks]))
  return {
    standar, order, bijiIncl, waste, hpp, baris,
    shift: Math.ceil(hari * 3), hari: Math.ceil(hari),
    indeksMin: indeks.length ? Math.min(...indeks) : null,
    // Indeks profit di bawah 1: wajib disetujui Direksi
    perluPersetujuan: baris.some((b) => b.dibawah),
  }
}
export type Hasil = ReturnType<typeof hitung>

// Indeks 0,998 tidak boleh tampil "1,00"
export const formatIndeks = (v: number) => (v < 1 ? Math.min(v, 0.99) : v).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const SIM_STATUS = { aman: 'Sesuai standar', menunggu: 'Menunggu Direksi', disetujui: 'Disetujui', ditolak: 'Ditolak' } as const
export type SimStatus = keyof typeof SIM_STATUS
