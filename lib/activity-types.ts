// Konstanta & tipe log aktivitas sistem (aman dipakai di komponen client)
export const ACTIVITY_ACTIONS = {
  create: 'Tambah',
  update: 'Ubah',
  delete: 'Hapus',
  upload: 'Unggah file',
  // aislop-ignore-next-line security/hardcoded-secret -- label aksi log aktivitas, bukan kata sandi
  password: 'Ganti password',
  permission: 'Ubah permission',
  checkin: 'Check-in',
  import: 'Impor',
  sync: 'Sinkron',
  login: 'Login',
  login_failed: 'Login gagal',
  logout: 'Logout',
  restore: 'Pulihkan',
} as const
export type ActivityAction = keyof typeof ACTIVITY_ACTIONS

export const ACTIVITY_MODULES = [
  'Autentikasi', 'Manajemen User', 'Manajemen Role', 'Planning', 'Meeting', 'Action Plan', 'Prospek', 'Jadwal Visit',
  'Request Sample', 'Request Desain', 'Simulator Kalkulator Harga Jual', 'Quotation', 'Dokumen Order', 'HPP', 'Repeat Order', 'Customer', 'Data Produk', 'Master Data',
  'Rencana Produksi', 'Kendala Customer', 'Order Custom', 'Analisa Teknik Order', 'Kapasitas Produksi', 'Info Harga Bahan Baku', 'Faktur Produksi', 'Pengiriman', 'Ekspedisi', 'Karyawan', 'Jobdesk', 'Training', 'Izin & Cuti', 'KPI Karyawan', 'Perizinan', 'Accounting', 'Grade & Gaji', 'Laporan BPJS', 'Jadwal Shift', 'Data Mesin', 'Perawatan Mesin', 'SOP Mesin', 'Sparepart & Peralatan', 'Pengajuan Pembelian', 'Data GA', 'Inventaris', 'Jadwal Service Inventaris', 'Pengajuan GA', 'Supplier', 'PO Pembelian', 'Harga Bahan', 'Catatan', 'Accurate', 'Data Terhapus',
] as const

export type ActivityChange = { field: string; from: string | null; to: string | null }
export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'lainnya'
