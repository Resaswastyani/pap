'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { MENU_KEYS, menuName } from '@/lib/menus'
import type { UserProfile } from '@/lib/users'
import { DashboardPage } from './dashboard-page'
import { NotificationCenter, unsubscribePush, type NotificationTarget } from './notifications'
import { VersionBanner } from './version-banner'
import { getCaptchaConfig, getRecaptchaToken, loadRecaptcha, primeCaptchaConfig } from './recaptcha'
import { ConfirmHost, Modal, ReasonHost, requestQuickAction, ToastHost, useCardTables } from './ui'
import { QuickReport } from './quick-report'
import type { ThemeMode } from './settings-page'
import { clientHintHeaders } from './client-hints'
import { GlobalSearch } from './global-search'
import { ThemeMenu } from './theme-picker'
import { ChristmasTree, useIdlePicture } from './christmas'
import { GreetingPopup } from './greeting-popup'
import { Bot, ListTodo, Calculator, Ruler, MessageSquareWarning, ArchiveRestore, LifeBuoy, ArrowLeft, ShoppingBag, Radar, CalendarOff, ShieldPlus, Stamp, Boxes, Weight, CalendarRange, ReceiptText, PieChart, Landmark, HandCoins, FileSpreadsheet as FileSheetIcon, ChartNoAxesCombined, Percent, Package, CalendarDays, ChevronDown, ChevronRight, ClipboardList, Factory, LayoutDashboard, Menu, PackageCheck, Search, Settings, Users, X, LogOut, CheckCircle2, Clock3, UserRound, FileText, Wrench, Handshake, UserCheck, ListChecks, UserCog, ShieldCheck, Eye, EyeOff, Target, MapPinned, FlaskConical, Palette, Database, Repeat, Gauge, Megaphone, CalendarClock, ClipboardCheck, CalendarCheck, Cog, ShoppingCart, MonitorPlay, Building2, Truck, Tags, Wallet, GraduationCap } from 'lucide-react'

// Halaman dimuat saat dibuka (code splitting) agar pembukaan awal SIMPAP lebih cepat
function PageLoading() {
  return <div className="pap-empty">Memuat halaman...</div>
}
const ContentPage = dynamic(() => import('./content-page').then((m) => m.ContentPage), { loading: PageLoading })
const CustomerPage = dynamic(() => import('./customer-page').then((m) => m.CustomerPage), { loading: PageLoading })
const MonthlyOrdersPage = dynamic(() => import('./monthly-orders-page').then((m) => m.MonthlyOrdersPage), { loading: PageLoading })
const KpiPage = dynamic(() => import('./kpi-page').then((m) => m.KpiPage), { loading: PageLoading })
const MachinePage = dynamic(() => import('./machine-page').then((m) => m.MachinePage), { loading: PageLoading })
const MasterDataPage = dynamic(() => import('./master-data-page').then((m) => m.MasterDataPage), { loading: PageLoading })
const QuotationPage = dynamic(() => import('./quotation-page').then((m) => m.QuotationPage), { loading: PageLoading })
const RepeatOrderPage = dynamic(() => import('./repeat-order-page').then((m) => m.RepeatOrderPage), { loading: PageLoading })
const MeetingPage = dynamic(() => import('./meeting-page').then((m) => m.MeetingPage), { loading: PageLoading })
const PlanningPage = dynamic(() => import('./planning-page').then((m) => m.PlanningPage), { loading: PageLoading })
const ProductPage = dynamic(() => import('./product-page').then((m) => m.ProductPage), { loading: PageLoading })
const FinishedGoodsPage = dynamic(() => import('./accurate-production').then((m) => m.FinishedGoodsPage), { loading: PageLoading })
const ProductionPlanPage = dynamic(() => import('./accurate-production').then((m) => m.ProductionPlanPage), { loading: PageLoading })
const TechAnalysisPage = dynamic(() => import('./tech-analysis').then((m) => m.TechAnalysisPage), { loading: PageLoading })
const TechAnalysisMarketingPage = dynamic(() => import('./tech-analysis').then((m) => m.TechAnalysisMarketingPage), { loading: PageLoading })
const TechAnalysisPpicPage = dynamic(() => import('./tech-analysis').then((m) => m.TechAnalysisPpicPage), { loading: PageLoading })
const OrderCustomPage = dynamic(() => import('./order-custom-page').then((m) => m.OrderCustomPage), { loading: PageLoading })
const ComplaintPage = dynamic(() => import('./complaint-page').then((m) => m.ComplaintPage), { loading: PageLoading })
const MaterialAnalysisPage = dynamic(() => import('./material-analysis').then((m) => m.MaterialAnalysisPage), { loading: PageLoading })
const KerusakanMesinPage = dynamic(() => import('./damage-log').then((m) => m.KerusakanMesinPage), { loading: PageLoading })
const PerawatanMesinPage = dynamic(() => import('./maintenance-sheet').then((m) => m.PerawatanMesinPage), { loading: PageLoading })
const PurchaseRequestPage = dynamic(() => import('./purchase-request-page').then((m) => m.PurchaseRequestPage), { loading: PageLoading })
const KARYAWAN_GAJI_ACTION = 'karyawan-grade-gaji' // sama dengan hrd-page (konstanta disalin agar halaman tetap lazy)
const KaryawanMenuPage = dynamic(() => import('./hrd-page').then((m) => m.KaryawanMenuPage), { loading: PageLoading })
const JobdeskPage = dynamic(() => import('./jobdesk').then((m) => m.JobdeskPage), { loading: PageLoading })
const GaDataPage = dynamic(() => import('./ga-page').then((m) => m.GaDataPage), { loading: PageLoading })
const GaRequestPage = dynamic(() => import('./ga-page').then((m) => m.GaRequestPage), { loading: PageLoading })
const ServicePage = dynamic(() => import('./ga-service-page').then((m) => m.ServicePage), { loading: PageLoading })
const LemburPage = dynamic(() => import('./payroll-page').then((m) => m.LemburPage), { loading: PageLoading })
const BelanjaPage = dynamic(() => import('./belanja-page').then((m) => m.BelanjaPage), { loading: PageLoading })
const AbsensiPage = dynamic(() => import('./attendance-page').then((m) => m.AbsensiPage), { loading: PageLoading })
const TrainingPage = dynamic(() => import('./training-page').then((m) => m.TrainingPage), { loading: PageLoading })
const MaterialPricePage = dynamic(() => import('./purchasing-page').then((m) => m.MaterialPricePage), { loading: PageLoading })
const PayablePage = dynamic(() => import('./purchasing-page').then((m) => m.PayablePage), { loading: PageLoading })
const PurchaseOrderPage = dynamic(() => import('./purchasing-page').then((m) => m.PurchaseOrderPage), { loading: PageLoading })
const SupplierPage = dynamic(() => import('./purchasing-page').then((m) => m.SupplierPage), { loading: PageLoading })
const SopPage = dynamic(() => import('./sop-page').then((m) => m.SopPage), { loading: PageLoading })
const SparepartPage = dynamic(() => import('./sparepart-page').then((m) => m.SparepartPage), { loading: PageLoading })
const PriceSimulatorPage = dynamic(() => import('./price-simulator-page').then((m) => m.PriceSimulatorPage), { loading: PageLoading })
const ResinPricePage = dynamic(() => import('./resin-price-page').then((m) => m.ResinPricePage), { loading: PageLoading })
const FormulationPage = dynamic(() => import('./formulation-page').then((m) => m.FormulationPage), { loading: PageLoading })
const ProspectPage = dynamic(() => import('./prospect-page').then((m) => m.ProspectPage), { loading: PageLoading })
const DesignPage = dynamic(() => import('./request-page').then((m) => m.DesignPage), { loading: PageLoading })
const SamplePage = dynamic(() => import('./request-page').then((m) => m.SamplePage), { loading: PageLoading })
const RolesPage = dynamic(() => import('./roles-page').then((m) => m.RolesPage), { loading: PageLoading })
const CapacityPage = dynamic(() => import('./capacity-page').then((m) => m.CapacityPage), { loading: PageLoading })
const FakturPage = dynamic(() => import('./faktur-page').then((m) => m.FakturPage), { loading: PageLoading })
const ExpeditionPage = dynamic(() => import('./logistik-page').then((m) => m.ExpeditionPage), { loading: PageLoading })
const ShipmentPage = dynamic(() => import('./logistik-page').then((m) => m.ShipmentPage), { loading: PageLoading })
const DokumenOrderPage = dynamic(() => import('./dokumen-order-page').then((m) => m.DokumenOrderPage), { loading: PageLoading })
const MonitoringPage = dynamic(() => import('./monitoring-page').then((m) => m.MonitoringPage), { loading: PageLoading })
const BpjsPage = dynamic(() => import('./sdm-page').then((m) => m.BpjsPage), { loading: PageLoading })
const EmployeeKpiPage = dynamic(() => import('./sdm-page').then((m) => m.EmployeeKpiPage), { loading: PageLoading })
const LeavePage = dynamic(() => import('./sdm-page').then((m) => m.LeavePage), { loading: PageLoading })
const PermitPage = dynamic(() => import('./sdm-page').then((m) => m.PermitPage), { loading: PageLoading })
const CashBankPage = dynamic(() => import('./accounting-page').then((m) => m.CashBankPage), { loading: PageLoading })
const CashFlowPage = dynamic(() => import('./accounting-page').then((m) => m.CashFlowPage), { loading: PageLoading })
const FinanceSummaryPage = dynamic(() => import('./accounting-page').then((m) => m.FinanceSummaryPage), { loading: PageLoading })
const FinancialReportPage = dynamic(() => import('./accounting-page').then((m) => m.FinancialReportPage), { loading: PageLoading })
const ReceivablePage = dynamic(() => import('./accounting-page').then((m) => m.ReceivablePage), { loading: PageLoading })
const TaxPage = dynamic(() => import('./accounting-page').then((m) => m.TaxPage), { loading: PageLoading })
const ShiftPage = dynamic(() => import('./shift-page').then((m) => m.ShiftPage), { loading: PageLoading })
const StockPage = dynamic(() => import('./stock-page').then((m) => m.StockPage), { loading: PageLoading })
const SettingsPage = dynamic(() => import('./settings-page').then((m) => m.SettingsPage), { loading: PageLoading })
const RecycleBinPage = dynamic(() => import('./recycle-bin-page').then((m) => m.RecycleBinPage), { loading: PageLoading })
const TicketPage = dynamic(() => import('./ticket-page').then((m) => m.TicketPage), { loading: PageLoading })
const ActionPlanPage = dynamic(() => import('./action-plan-page').then((m) => m.ActionPlanPage), { loading: PageLoading })
const AiAssistant = dynamic(() => import('./ai-assistant').then((m) => m.AiAssistant), { loading: PageLoading })
const UsersPage = dynamic(() => import('./users-page').then((m) => m.UsersPage), { loading: PageLoading })
const VisitPage = dynamic(() => import('./visit-page').then((m) => m.VisitPage), { loading: PageLoading })
const WaAgentPage = dynamic(() => import('./wa-agent').then((m) => m.WaAgentPage), { loading: PageLoading })

type MenuItem = { label: string; icon: typeof LayoutDashboard; badge?: string }
const groups: { label: string; items: MenuItem[] }[] = [
  { label: 'RINGKASAN', items: [{ label: 'Dashboard', icon: LayoutDashboard }, { label: 'Tiket Kendala', icon: LifeBuoy }, { label: 'Monitoring', icon: Radar }, { label: 'Action Plan', icon: Target }] },
  { label: 'MARKETING', items: [{ label: 'Prospek', icon: Target }, { label: 'Jadwal Visit', icon: MapPinned }, { label: 'Request Sample', icon: FlaskConical }, { label: 'Request Desain', icon: Palette }, { label: 'Customer', icon: Users }, { label: 'Order Bulanan', icon: CalendarRange }, { label: 'Repeat Order', icon: Repeat }, { label: 'Kendala Customer', icon: MessageSquareWarning }, { label: 'Data Produk', icon: Package }, { label: 'Simulator Kalkulator Harga Jual', icon: Calculator }, { label: 'Quotation', icon: ClipboardList }, { label: 'Dokumen Order', icon: FileText }, { label: 'Pengajuan Analisa Teknik', icon: Ruler }, { label: 'Form Order Custom', icon: ListTodo }, { label: 'Kalender Konten', icon: Megaphone }, { label: 'KPI Marketing', icon: Gauge }] },
  { label: 'PRODUKSI', items: [{ label: 'Rencana Produksi', icon: CalendarDays }, { label: 'Analisa Teknik PPIC', icon: Ruler }, { label: 'Analisis Bahan Baku', icon: Calculator }, { label: 'Info Harga Bahan Baku', icon: ChartNoAxesCombined }, { label: 'Kapasitas Produksi', icon: Weight }, { label: 'Hasil Produksi', icon: ClipboardCheck }, { label: 'Faktur Produksi', icon: ReceiptText }, { label: 'Formulasi Produk', icon: FlaskConical }, { label: 'Jadwal Shift', icon: CalendarClock }, { label: 'Stok Bahan Baku', icon: Boxes }, { label: 'Stok Barang Jadi', icon: PackageCheck }] },
  { label: 'LOGISTIK', items: [{ label: 'Pengiriman', icon: Truck }, { label: 'Ekspedisi', icon: MapPinned }] },
  { label: 'TEKNIK', items: [{ label: 'Analisa Teknik Order', icon: Ruler }, { label: 'Data Mesin', icon: Factory }, { label: 'Kerusakan Mesin', icon: Wrench }, { label: 'Perawatan Mesin', icon: CalendarCheck }, { label: 'SOP Mesin', icon: MonitorPlay }, { label: 'Sparepart & Peralatan', icon: Cog }] },
  { label: 'PURCHASING', items: [{ label: 'Pengajuan Pembelian', icon: ShoppingCart }, { label: 'PO Pembelian', icon: Truck }, { label: 'Supplier', icon: Building2 }, { label: 'Harga Bahan', icon: Tags }, { label: 'Hutang Supplier', icon: Wallet }] },
  { label: 'ACCOUNTING', items: [{ label: 'Ringkasan Keuangan', icon: PieChart }, { label: 'Kas & Bank', icon: Landmark }, { label: 'Piutang Customer', icon: HandCoins }, { label: 'Laporan Keuangan', icon: FileSheetIcon }, { label: 'Arus Kas', icon: ChartNoAxesCombined }, { label: 'Pajak', icon: Percent }] },
  { label: 'SDM', items: [{ label: 'Karyawan', icon: UserRound }, { label: 'Jobdesk', icon: ClipboardList }, { label: 'Lembur', icon: Clock3 }, { label: 'Absensi', icon: UserCheck }, { label: 'Training', icon: GraduationCap }, { label: 'Izin & Cuti', icon: CalendarOff }, { label: 'KPI Karyawan', icon: Gauge }, { label: 'Laporan BPJS', icon: ShieldPlus }, { label: 'Perizinan', icon: Stamp }] },
  { label: 'GENERAL AFFAIR', items: [{ label: 'Data GA', icon: Package }, { label: 'Jadwal Service Inventaris', icon: Wrench }, { label: 'Pengajuan GA', icon: ShoppingBag }, { label: 'Belanja ATK & RTK', icon: ReceiptText }] },
  { label: 'KOLABORASI', items: [{ label: 'Planning', icon: ListChecks }, { label: 'Meeting', icon: Handshake }] },
  { label: 'SISTEM', items: [{ label: 'Master Data', icon: Database }, { label: 'Manajemen User', icon: UserCog }, { label: 'Manajemen Role', icon: ShieldCheck }, { label: 'AI Agent WhatsApp', icon: Bot }, { label: 'Pengaturan', icon: Settings }, { label: 'Data Terhapus', icon: ArchiveRestore }] },
]

const data: Record<string, { eyebrow: string; title: string; description: string; stats: [string, string, string][]; rows: string[][] }> = {
  Dashboard: { eyebrow: 'Selamat datang kembali, Anto', title: 'Dashboard', description: 'Ringkasan aktivitas operasional PAP hari ini.', stats: [['Order aktif', '24', '+12% bulan ini'], ['Produksi berjalan', '8', '3 selesai hari ini'], ['Pengiriman', '17', '92% tepat waktu']], rows: [['PO-2026-081', 'PT Sinar Jaya', 'Kemasan makanan', 'Produksi', '13 Okt 2026'], ['PO-2026-080', 'CV Maju Bersama', 'Label botol', 'QC', '12 Okt 2026'], ['PO-2026-079', 'PT Nusantara', 'Karton corrugated', 'Selesai', '11 Okt 2026']] },
  Customer: { eyebrow: 'MARKETING', title: 'Customer', description: 'Kelola relasi dan data pelanggan PAP.', stats: [['Total customer', '128', '+8 baru'], ['Customer aktif', '96', '75% dari total'], ['Prospek', '32', 'Perlu follow-up']], rows: [['CUS-001', 'PT Sinar Jaya', 'Packaging', 'Aktif', 'Budi Santoso'], ['CUS-002', 'CV Maju Bersama', 'Food & Beverage', 'Aktif', 'Rina Wijaya'], ['CUS-003', 'PT Nusantara Abadi', 'Retail', 'Prospek', 'Dimas Pratama']] },
  Quotation: { eyebrow: 'MARKETING', title: 'Quotation', description: 'Pantau penawaran harga dan peluang bisnis.', stats: [['Penawaran aktif', '18', 'Rp 2,4 M nilai'], ['Menunggu approval', '7', 'Perlu ditindaklanjuti'], ['Win rate', '68%', '+4,2% bulan ini']], rows: [['QT-2026-044', 'PT Sinar Jaya', 'Rp 185.000.000', 'Menunggu', '13 Okt 2026'], ['QT-2026-043', 'CV Maju Bersama', 'Rp 72.500.000', 'Disetujui', '12 Okt 2026'], ['QT-2026-042', 'PT Nusantara', 'Rp 310.000.000', 'Draft', '11 Okt 2026']] },
  'Rencana Produksi': { eyebrow: 'PRODUKSI', title: 'Rencana Produksi', description: 'Rencanakan kapasitas dan agenda produksi.', stats: [['Jadwal hari ini', '12', '4 prioritas tinggi'], ['Kapasitas terpakai', '78%', '+6% dari kemarin'], ['Mesin aktif', '9/11', '2 maintenance']], rows: [['07:00 - 10:00', 'Flexo 01', 'Cetak label Sinar Jaya', 'Anto Paul', 'Berjalan'], ['10:00 - 13:00', 'Die Cut 02', 'Karton Nusantara', 'Rizky Maulana', 'Terjadwal'], ['13:00 - 16:00', 'Laminasi 01', 'Pouch Maju Bersama', 'Sari Dewi', 'Terjadwal']] },
  'Data Mesin': { eyebrow: 'PRODUKSI', title: 'Data Mesin', description: 'Monitor kondisi dan performa mesin produksi.', stats: [['Total mesin', '11', '9 aktif'], ['OEE rata-rata', '86%', '+3,1% bulan ini'], ['Maintenance', '2', '1 terjadwal']], rows: [['MC-001', 'Flexo Printing 01', '86%', 'Aktif', '15 hari lagi'], ['MC-002', 'Die Cutting 02', '92%', 'Aktif', '42 hari lagi'], ['MC-003', 'Laminating 01', '0%', 'Maintenance', 'Selesai 14 Okt']] },
  Karyawan: { eyebrow: 'SDM', title: 'Karyawan', description: 'Data karyawan dan struktur organisasi PAP.', stats: [['Total karyawan', '86', '+3 bulan ini'], ['Hadir hari ini', '81', '94,2% kehadiran'], ['Cuti', '4', '1 izin sakit']], rows: [['EMP-001', 'Anto Paul', 'Operasional', 'Super Admin', 'Aktif'], ['EMP-002', 'Rizky Maulana', 'Produksi', 'Supervisor', 'Aktif'], ['EMP-003', 'Sari Dewi', 'Marketing', 'Sales Executive', 'Aktif']] },
  Absensi: { eyebrow: 'SDM', title: 'Absensi', description: 'Rekap kehadiran karyawan hari ini.', stats: [['Hadir', '81', '94,2%'], ['Terlambat', '5', '6% dari hadir'], ['Tidak hadir', '5', '2 cuti, 3 izin']], rows: [['08:01', 'Anto Paul', 'Operasional', 'Masuk', 'Tepat waktu'], ['08:17', 'Rizky Maulana', 'Produksi', 'Masuk', 'Terlambat'], ['07:55', 'Sari Dewi', 'Marketing', 'Masuk', 'Tepat waktu']] },
  Pengaturan: { eyebrow: 'SISTEM', title: 'Pengaturan', description: 'Kelola preferensi dan konfigurasi sistem.', stats: [['Pengguna aktif', '24', '3 admin'], ['Role tersedia', '6', 'Terakhir diubah 2 hari lalu'], ['Integrasi', '4', 'Semua terhubung']], rows: [['Profil perusahaan', 'PT Pandawa Amerta Packindo', 'Operasional', 'Diperbarui', '12 Okt 2026'], ['Notifikasi', 'Email & in-app', 'Sistem', 'Aktif', 'Default'], ['Keamanan', '2FA & session policy', 'Admin', 'Aktif', 'Direkomendasikan']] },
}

type User = UserProfile

// Menu yang sudah memakai data asli (bukan template dummy)
const PAGE_GROUP: Record<string, string> = { Jobdesk: 'SDM', Lembur: 'SDM', 'Data Terhapus': 'SISTEM', 'AI Agent WhatsApp': 'SISTEM', 'Tiket Kendala': 'RINGKASAN', 'Action Plan': 'RINGKASAN', 'Data GA': 'GENERAL AFFAIR', 'Pengajuan GA': 'GENERAL AFFAIR', Inventaris: 'GENERAL AFFAIR', 'Jadwal Service Inventaris': 'GENERAL AFFAIR', 'Belanja ATK & RTK': 'GENERAL AFFAIR', Monitoring: 'RINGKASAN', Prospek: 'MARKETING', 'Jadwal Visit': 'MARKETING', 'Request Sample': 'MARKETING', 'Request Desain': 'MARKETING', Customer: 'MARKETING', 'Order Bulanan': 'MARKETING', 'Data Produk': 'MARKETING', 'Simulator Kalkulator Harga Jual': 'MARKETING', Quotation: 'MARKETING', 'Repeat Order': 'MARKETING', 'Kendala Customer': 'MARKETING', 'KPI Marketing': 'MARKETING', 'Kalender Konten': 'MARKETING', Pembayaran: 'MARKETING', Stok: 'PRODUKSI', 'Stok Bahan Baku': 'PRODUKSI', 'Stok Bahan Pembantu': 'PRODUKSI', 'Stok Barang Jadi': 'PRODUKSI', 'Rencana Produksi': 'PRODUKSI', 'Analisis Bahan Baku': 'PRODUKSI', 'Info Harga Bahan Baku': 'PRODUKSI', 'Kapasitas Produksi': 'PRODUKSI', 'Hasil Produksi': 'PRODUKSI', 'Faktur Produksi': 'PRODUKSI', 'Izin & Cuti': 'SDM', 'KPI Karyawan': 'SDM', 'Laporan BPJS': 'SDM', Perizinan: 'SDM', 'Dokumen Order': 'MARKETING', 'Form Order Custom': 'MARKETING', 'Checklist Order Custom': 'PRODUKSI', Pengiriman: 'LOGISTIK', Ekspedisi: 'LOGISTIK', 'Ringkasan Keuangan': 'ACCOUNTING', 'Kas & Bank': 'ACCOUNTING', 'Piutang Customer': 'ACCOUNTING', 'Laporan Keuangan': 'ACCOUNTING', 'Arus Kas': 'ACCOUNTING', Pajak: 'ACCOUNTING', 'Formulasi Produk': 'PRODUKSI', 'Jadwal Shift': 'PRODUKSI', 'Data Mesin': 'TEKNIK', 'Kerusakan Mesin': 'TEKNIK', 'Perawatan Mesin': 'TEKNIK', 'SOP Mesin': 'TEKNIK', 'Sparepart & Peralatan': 'TEKNIK', 'Analisa Teknik Order': 'TEKNIK', 'Pengajuan Analisa Teknik': 'MARKETING', 'Analisa Teknik PPIC': 'PRODUKSI', 'Pengajuan Pembelian': 'PURCHASING', 'PO Pembelian': 'PURCHASING', Supplier: 'PURCHASING', 'Harga Bahan': 'PURCHASING', 'Hutang Supplier': 'PURCHASING', Karyawan: 'SDM', 'Grade & Gaji': 'SDM', Absensi: 'SDM', Training: 'SDM', Planning: 'KOLABORASI', Meeting: 'KOLABORASI', 'Master Data': 'SISTEM', 'Manajemen User': 'SISTEM', 'Manajemen Role': 'SISTEM' }

// Grade & Gaji kini tab di menu Karyawan: menu Karyawan terbuka bila punya salah satu aksesnya
// Label grup di breadcrumb: "MARKETING" -> "Marketing", singkatan (SDM) tetap huruf besar
const groupLabel = (value: string) => (/^(SDM|PPIC|HRD|IT)$/.test(value) ? value : value.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()))
// AI Agent WhatsApp: khusus divisi IT (super admin divisi lain pun tidak)
const canOpen = (user: User, label: string) => label === 'AI Agent WhatsApp' ? user.division.code === 'staff_it' && user.menus.includes('wa-agent') : label === 'Pengaturan' || user.menus.includes(MENU_KEYS[label as keyof typeof MENU_KEYS]) || (label === 'Karyawan' && user.menus.includes(MENU_KEYS['Grade & Gaji']))

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

const REMEMBER_KEY = 'pap-remember-email'

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  // "Ingat saya": email terakhir disimpan di perangkat ini; password tidak disimpan aplikasi (diisi pengelola sandi browser)
  const [email, setEmail] = useState('')
  const [remember, setRemember] = useState(false)
  useEffect(() => { try { const saved = localStorage.getItem(REMEMBER_KEY); if (saved) { setEmail(saved); setRemember(true) } } catch {} }, [])
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // Kotak "I'm not a robot" (v2) selalu tampil bila key v2 diset; token sekali pakai
  const [challenge, setChallenge] = useState(false)
  const [v2Token, setV2Token] = useState('')
  const challengeRef = useRef<HTMLDivElement>(null)
  const widgetId = useRef<number | null>(null)

  useEffect(() => {
    getCaptchaConfig().then(({ v2SiteKey }) => setChallenge(!!v2SiteKey))
    loadRecaptcha().catch(() => {})
  }, [])

  useEffect(() => {
    if (!challenge || !challengeRef.current || widgetId.current !== null) return
    Promise.all([loadRecaptcha(), getCaptchaConfig()]).then(([grecaptcha, { v2SiteKey }]) => {
      if (!challengeRef.current || widgetId.current !== null) return
      widgetId.current = grecaptcha.render(challengeRef.current, { sitekey: v2SiteKey, callback: setV2Token, 'expired-callback': () => setV2Token('') })
    }).catch((e: Error) => setError(e.message))
  }, [challenge])

  async function login(credentials: { email: string; password: string }) {
    setLoading(true)
    setError('')
    try {
      const captchaToken = challenge ? undefined : await getRecaptchaToken('login')
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await clientHintHeaders()) }, body: JSON.stringify({ ...credentials, remember, captchaToken, captchaV2Token: challenge ? v2Token : undefined }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (challenge && widgetId.current !== null) {
          window.grecaptcha?.reset(widgetId.current)
          setV2Token('')
        }
        return setError(json.error ?? 'Gagal masuk. Coba lagi.')
      }
      try { if (remember) localStorage.setItem(REMEMBER_KEY, credentials.email.trim()); else localStorage.removeItem(REMEMBER_KEY) } catch {}
      onLogin(json.user)
    } catch (e) {
      setError(e instanceof Error && e.message.includes('reCAPTCHA') ? e.message : 'Tidak dapat terhubung ke server.')
    } finally {
      setLoading(false)
    }
  }
  return <main className="pap-auth"><section className="pap-auth-hero" aria-label="PT. Pandawa Amerta Packindo"><div className="pap-auth-hero-content"><span className="pap-auth-hero-logo"><img src="/logo-mark.png" alt="" /></span><p className="pap-auth-tagline">Focus on Quality</p><h2>PT. Pandawa Amerta Packindo</h2><p className="pap-auth-sub">Flexible Plastic Packaging Manufacture</p><p className="pap-auth-desc">Produsen kantong plastik HD, PP, dan PE dari biji plastik melalui proses blow, cetak rotogravure, hingga bag making (gusset, cut seal, dan side seal). Melayani produk custom B2B dari berbagai sektor usaha, plastik laundry, serta mika rigid.</p></div></section><section className="pap-auth-panel"><div className="pap-login-card"><img className="pap-login-logo" src="/logo-pap.png" alt="PT. Pandawa Amerta Packindo — Flexible Plastic Packaging Manufacture" /><p className="pap-eyebrow">PAP MANAGEMENT SYSTEM</p><form onSubmit={(e) => { e.preventDefault(); login({ email, password }) }}><label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@perusahaan.com" /></label><label>Password<span className="pap-password-field"><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /><button type="button" className="pap-password-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'} aria-pressed={showPassword}>{showPassword ? <EyeOff /> : <Eye />}</button></span></label><div className="pap-login-options"><label className="pap-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Ingat saya</label><a className="pap-forgot-link" href="/lupa-password">Lupa password?</a></div>{challenge && <div className="pap-captcha" ref={challengeRef} />}{error && <p className="pap-login-error" role="alert">{error}</p>}<button type="submit" className="pap-primary-button pap-login-button" disabled={loading || (challenge && !v2Token)}>{loading ? 'Memproses...' : 'Masuk'} <ChevronRight /></button></form></div></section></main>
}

// Sesi per tab: tiap tab punya slot acak di sessionStorage yang dikirim di setiap request ke server sendiri,
// sehingga beberapa tab di browser yang sama bisa login dengan akun berbeda (lihat lib/auth.ts)
const SLOT_KEY = 'pap-tab-slot'
// Menu terakhir di tab ini (dibuka lagi saat halaman dimuat ulang)
const MENU_KEY = 'pap-active-menu'
let tabSlot: string | null = null
function installTabSession() {
  if (tabSlot) return
  try { tabSlot = sessionStorage.getItem(SLOT_KEY) } catch {}
  if (!tabSlot || !/^[a-z0-9]{8,24}$/.test(tabSlot)) {
    tabSlot = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('')
    try { sessionStorage.setItem(SLOT_KEY, tabSlot) } catch {}
  }
  const slot = tabSlot
  const original = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (new URL(url, window.location.href).origin !== window.location.origin) return original(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set('X-PAP-Slot', slot)
    return original(input, { ...init, headers })
  }
}
// Jadikan sesi tab ini sesi aktif browser (dipakai link cetak/unduh/gambar yang dibuka dari tab ini).
// Tab yang sudah logout tidak mengambil lagi sesi tab lain sampai login sendiri.
const LOGGED_OUT_KEY = 'pap-tab-logged-out'
const markLoggedOut = (out: boolean) => { try { if (out) sessionStorage.setItem(LOGGED_OUT_KEY, '1'); else sessionStorage.removeItem(LOGGED_OUT_KEY) } catch {} }
const isLoggedOut = () => { try { return sessionStorage.getItem(LOGGED_OUT_KEY) === '1' } catch { return false } }
const syncTabSession = () => (isLoggedOut() ? Promise.resolve() : fetch('/api/auth/slot', { method: 'POST' }).then(() => {}, () => {}))

export function AppShell() {
  const [user, setUser] = useState<User | null>(null)
  useIdlePicture(user?.id)
  const userRef = useRef<User | null>(null)
  userRef.current = user
  const [sessionError, setSessionError] = useState('')
  const [checking, setChecking] = useState(true)
  const [active, setActive] = useState('Dashboard')
  // Riwayat menu: tiap pindah menu dicatat di history browser, sehingga tombol kembali
  // (di aplikasi, browser, maupun tombol back HP) membuka menu sebelumnya
  const navIndex = useRef(0)
  const fromHistory = useRef(false)
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const state = e.state as { papMenu?: string; i?: number } | null
      if (!state?.papMenu) return
      fromHistory.current = true
      navIndex.current = state.i ?? 0
      setActive(state.papMenu)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // Reload / buka ulang: kembali ke menu terakhir di tab ini (history.state bertahan saat reload; sessionStorage cadangan),
  // kecuali URL membawa tujuan sendiri (tautan notifikasi, ?buka=...)
  const restored = useRef(false)
  useEffect(() => {
    if (!user || restored.current) return
    restored.current = true
    if (window.location.search) return
    const state = window.history.state as { papMenu?: string; i?: number } | null
    let saved = state?.papMenu ?? null
    if (!saved) try { saved = sessionStorage.getItem(MENU_KEY) } catch {}
    if (!saved || saved === 'Dashboard' || !canOpen(user, saved)) return
    fromHistory.current = true
    navIndex.current = state?.papMenu ? state.i ?? 0 : 0
    if (!state?.papMenu) window.history.replaceState({ ...(window.history.state ?? {}), papMenu: saved, i: 0 }, '', window.location.pathname)
    setActive(saved)
  }, [user])
  useEffect(() => { try { sessionStorage.setItem(MENU_KEY, active) } catch {} }, [active])
  useEffect(() => {
    if (!user) return
    if (fromHistory.current) { fromHistory.current = false; return }
    const state = window.history.state as { papMenu?: string } | null
    if (!state?.papMenu) { navIndex.current = 0; window.history.replaceState({ papMenu: active, i: 0 }, '', window.location.pathname); return }
    if (state.papMenu === active) return
    navIndex.current += 1
    window.history.pushState({ papMenu: active, i: navIndex.current }, '', window.location.pathname)
  }, [active, user])
  const goBack = () => { if (navIndex.current > 0) window.history.back(); else setActive('Dashboard') }
  const [mobileOpen, setMobileOpen] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>('light')
  const [systemDark, setSystemDark] = useState(false)
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('pap-theme')
      if (saved === 'light' || saved === 'dark' || saved === 'system') setTheme(saved)
    } catch {}
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(mql.matches)
    update()
    mql.addEventListener('change', update)
    return () => mql.removeEventListener('change', update)
  }, [])
  const changeTheme = (mode: ThemeMode) => {
    setTheme(mode)
    try { localStorage.setItem('pap-theme', mode) } catch {}
  }
  const [quickOpen, setQuickOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  // Konfirmasi sebelum keluar, agar klik tidak sengaja masih bisa dibatalkan
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [focus, setFocus] = useState<{ key: number; meetingId: number | null; planningId: number | null; prospectId: number | null; visitId: number | null; sampleId: number | null; designId: number | null; customerId: number | null; paymentId: number | null; quotationId: number | null; repairId: number | null; pageId: number | null }>({ key: 0, pageId: null, meetingId: null, planningId: null, prospectId: null, visitId: null, sampleId: null, designId: null, customerId: null, paymentId: null, quotationId: null, repairId: null })
  const openRef = useRef<(target: NotificationTarget) => void>(() => {})
  useCardTables()
  // Sidebar sticky: menu aktif digulir agar terlihat di daftar menu
  useEffect(() => { document.querySelector('.pap-nav-item.active')?.scrollIntoView({ block: 'nearest' }) }, [active])

  // Klik pop-up sistem: dari service worker (tab terbuka) atau ?meeting= / ?planning= (tab baru)
  useEffect(() => {
    if (!user) return
    const params = new URLSearchParams(window.location.search)
    const meetingId = Number(params.get('meeting')) || null
    const planningId = Number(params.get('planning')) || null
    const prospectId = Number(params.get('prospek')) || null
    const visitId = Number(params.get('visit')) || null
    const sampleId = Number(params.get('sample')) || null
    const designId = Number(params.get('desain')) || null
    const customerId = Number(params.get('customer')) || null
    const paymentId = Number(params.get('bayar')) || null
    const quotationId = Number(params.get('quotation')) || null
    const repairId = Number(params.get('perbaikan')) || null
    // Tujuan umum dari notifikasi: ?buka=<nama menu>&id=<id data>
    const page = params.get('buka')
    const pageId = Number(params.get('id')) || null
    // Kembali dari halaman izin Google (Hubungkan akun Google di Master Data)
    const drive = params.get('drive')
    if (drive) {
      try {
        sessionStorage.setItem('pap-drive-result', drive)
        localStorage.setItem('pap-master-tab', 'desain')
      } catch {}
      setActive('Master Data')
      window.history.replaceState(null, '', window.location.pathname)
    }
    if (meetingId || planningId || prospectId || visitId || sampleId || designId || customerId || paymentId || quotationId || repairId || page) {
      openRef.current({ meetingId, planningId, prospectId, visitId, sampleId, designId, customerId, paymentId, quotationId, repairId, page, pageId })
      window.history.replaceState(null, '', window.location.pathname)
    }
    const onMessage = (e: MessageEvent) => e.data?.type === 'pap-open' && openRef.current({ meetingId: e.data.meetingId, planningId: e.data.planningId, prospectId: e.data.prospectId, visitId: e.data.visitId, sampleId: e.data.sampleId, designId: e.data.designId, customerId: e.data.customerId, paymentId: e.data.paymentId, quotationId: e.data.quotationId, repairId: e.data.repairId, page: e.data.page, pageId: e.data.pageId })
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [user])

  // Cek sesi. Hanya 401 yang berarti belum login; gangguan koneksi/database (500, jaringan) dicoba ulang
  // agar tab baru tidak terlempar ke halaman login padahal sesinya masih berlaku.
  const checkSession = useCallback(async (attempts = 4) => {
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' })
        const json = await res.json().catch(() => ({}))
        if (res.ok && json.user) { setUser(json.user); setSessionError(''); return }
        if (res.status === 401 || (res.ok && !json.user)) {
          // Belum login: langsung muat reCAPTCHA sebelum form login dirender
          if (json.captcha) {
            primeCaptchaConfig(json.captcha)
            loadRecaptcha().catch(() => {})
          }
          setUser(null)
          setSessionError('')
          return
        }
      } catch {}
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 800 * (i + 1)))
    }
    setSessionError('Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.')
  }, [])
  useEffect(() => {
    installTabSession()
    syncTabSession().then(() => checkSession()).finally(() => setChecking(false))
  }, [checkSession])
  // Tab yang kembali aktif menjadi sesi browser untuk link cetak/unduh
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible' && userRef.current) syncTabSession() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible) }
  }, [])
  const onLogin = (next: User) => { markLoggedOut(false); setUser(next) }
  async function logout() {
    setLoggingOut(true)
    // Perangkat ini berhenti menerima notifikasi akun yang logout
    await unsubscribePush()
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    markLoggedOut(true)
    setUser(null)
    setProfileOpen(false)
    setActive('Dashboard')
    setConfirmLogout(false)
    setLoggingOut(false)
  }
  const askLogout = () => { setProfileOpen(false); setConfirmLogout(true) }
  if (checking) return <main className="pap-login"><span className="pap-login-loading">Memuat...</span></main>
  if (!user && sessionError) return (
    <main className="pap-login">
      <div className="pap-login-loading pap-session-error">
        <p>{sessionError}</p>
        <button className="pap-primary-button" onClick={() => { setChecking(true); checkSession().finally(() => setChecking(false)) }}>Coba lagi</button>
      </div>
    </main>
  )
  if (!user) return <Login onLogin={onLogin} />
  const current = active === 'Dashboard' ? { ...data.Dashboard, eyebrow: `Selamat datang kembali, ${user.name.split(' ')[0]}` } : data[active] ?? { ...data.Dashboard, eyebrow: PAGE_GROUP[active] ?? '', title: active }
  const userInitials = initials(user.name)
  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => canOpen(user, item.label)) })).filter((group) => group.items.length > 0)
  const go = (label: string) => {
    if (label === 'Grade & Gaji') { if (canOpen(user, label)) { requestQuickAction(KARYAWAN_GAJI_ACTION); setActive('Karyawan') } return }
    if (canOpen(user, label)) setActive(label)
  }
  // Buka detail meeting/planning/prospek/visit dari notifikasi atau tautan antar menu
  function openTarget(target: NotificationTarget) {
    const found = target.meetingId ? 'Meeting' : target.planningId ? 'Planning' : target.visitId ? 'Jadwal Visit' : target.sampleId ? 'Request Sample' : target.designId ? 'Request Desain' : target.customerId ? 'Repeat Order' : target.quotationId ? 'Quotation' : target.repairId ? 'Kerusakan Mesin' : target.prospectId ? 'Prospek' : target.page && target.page in MENU_KEYS ? target.page : null
    // Menu Inventaris lama kini tab "Inventaris lainnya" di menu Inventaris (kunci Data GA)
    const label = found === 'Inventaris' ? 'Data GA' : found
    if (target.page === 'Inventaris') target = { ...target, page: 'Data GA' }
    if (!user || !label || !canOpen(user, label)) return
    setActive(label)
    setMobileOpen(false)
    setFocus({
      key: Date.now(),
      meetingId: label === 'Meeting' ? target.meetingId ?? null : null,
      planningId: label === 'Planning' ? target.planningId ?? null : null,
      prospectId: label === 'Prospek' ? target.prospectId ?? null : null,
      visitId: label === 'Jadwal Visit' ? target.visitId ?? null : null,
      sampleId: label === 'Request Sample' ? target.sampleId ?? null : null,
      designId: label === 'Request Desain' ? target.designId ?? null : null,
      customerId: label === 'Repeat Order' ? target.customerId ?? null : null,
      paymentId: null, // menu Pembayaran disembunyikan
      quotationId: label === 'Quotation' ? target.quotationId ?? null : null,
      repairId: label === 'Kerusakan Mesin' ? target.repairId ?? null : null,
      pageId: label === target.page ? target.pageId ?? null : null,
    })
  }
  openRef.current = openTarget
  return <div className={dark ? 'pap-shell dark' : 'pap-shell'}><aside className={`pap-sidebar ${mobileOpen ? 'pap-sidebar-open' : ''}`}><div className="pap-brand"><span className="pap-brand-logo"><img src="/logo-mark.png" alt="" /></span><span className="pap-brand-text"><span><span className="pap-brand-muted">SIM</span>PAP</span><small>Focus on Quality</small></span><button className="pap-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Tutup menu"><X /></button></div><nav className="pap-nav" aria-label="Navigasi utama">{visibleGroups.map((group) => <div className="pap-nav-group" key={group.label}><p>{group.label}</p>{group.items.map(({ label, icon: Icon, badge }) => <button className={`pap-nav-item ${label === active ? 'active' : ''}`} key={label} title={menuName(label)} onClick={() => { setActive(label); setMobileOpen(false) }}><Icon /><span>{menuName(label)}</span>{badge && <span className="pap-nav-badge">{badge}</span>}</button>)}</div>)}</nav><div className="pap-sidebar-bottom"><ChristmasTree scene /><div className="pap-user"><div className="pap-avatar">{user.avatar ? <img src={`/api/account/avatar/${user.id}?v=${user.avatar}`} alt="" /> : userInitials}</div><div><strong>{user.name}</strong><span>{user.role.name} · {user.division.name}</span></div><button className="pap-user-logout" onClick={askLogout} aria-label="Keluar" title="Keluar"><LogOut /></button></div></div></aside>{confirmLogout && <Modal title="Keluar dari SIMPAP?" subtitle={`${user.name} · ${user.email}`} onClose={() => !loggingOut && setConfirmLogout(false)} footer={<><span className="pap-spacer" /><button className="pap-btn" autoFocus disabled={loggingOut} onClick={() => setConfirmLogout(false)}>Batal</button><button className="pap-btn danger" disabled={loggingOut} onClick={logout}><LogOut /> {loggingOut ? 'Keluar...' : 'Ya, keluar'}</button></>}><p className="pap-muted">Anda perlu masuk lagi dengan email dan password untuk memakai SIMPAP. Notifikasi di perangkat ini juga berhenti sampai Anda masuk kembali.</p></Modal>}{mobileOpen && <button className="pap-overlay" onClick={() => setMobileOpen(false)} aria-label="Tutup menu" />}<main className="pap-main"><VersionBanner /><header className="pap-topbar"><button className="pap-mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Buka menu"><Menu /></button><div className="pap-breadcrumb">{active !== 'Dashboard' && <button className="pap-back-button" onClick={goBack} aria-label="Kembali ke halaman sebelumnya" title="Kembali"><ArrowLeft /></button>}<span>{active === 'Dashboard' ? 'Ringkasan' : groupLabel(current.eyebrow)}</span><ChevronRight /><strong>{menuName(active)}</strong><ChristmasTree /></div><GlobalSearch menus={visibleGroups.flatMap((g) => g.items.map((i) => i.label))} active={active} onGo={(label) => { go(label); setMobileOpen(false) }} onOpen={openTarget} /><div className="pap-top-actions"><ThemeMenu theme={theme} dark={dark} onTheme={changeTheme} /><NotificationCenter userId={user.id} onOpen={openTarget} /><button className="pap-top-avatar" onClick={() => setProfileOpen(!profileOpen)}>{user.avatar ? <img src={`/api/account/avatar/${user.id}?v=${user.avatar}`} alt="" /> : userInitials}</button><button className="pap-chevron" onClick={() => setProfileOpen(!profileOpen)} aria-label="Menu profil"><ChevronDown /></button>{profileOpen && <div className="pap-profile-menu"><strong>{user.name}</strong><span>{user.email}</span><button className="pap-profile-link" onClick={() => { setProfileOpen(false); go('Pengaturan') }}><Settings /> Pengaturan akun</button><button className="pap-profile-link" onClick={() => { setProfileOpen(false); go('Tiket Kendala') }}><LifeBuoy /> Laporkan kendala</button><button onClick={askLogout}><LogOut /> Keluar</button></div>}</div></header><section className="pap-content">{active === 'Dashboard' ? <DashboardPage key={`dash-${focus.key}`} user={user} onNavigate={(label, target) => (target ? openTarget(target) : go(label))} /> : active === 'KPI Marketing' ? <KpiPage user={user} /> : active === 'Kalender Konten' ? <ContentPage user={user} /> : active === 'Repeat Order' ? <RepeatOrderPage key={`ro-${focus.key}`} user={user} focusId={focus.customerId} /> : active === 'Quotation' ? <QuotationPage key={`q-${focus.key}`} user={user} focusId={focus.quotationId} /> :  active === 'Master Data' ? <MasterDataPage user={user} /> : active === 'Request Sample' ? <SamplePage key={`s-${focus.key}`} user={user} focusId={focus.sampleId} /> : active === 'Request Desain' ? <DesignPage key={`d-${focus.key}`} user={user} focusId={focus.designId} /> : active === 'Prospek' ? <ProspectPage key={`pr-${focus.key}`} user={user} focusId={focus.prospectId} /> : active === 'Jadwal Visit' ? <VisitPage key={`v-${focus.key}`} user={user} focusId={focus.visitId} onOpenProspect={(id) => openTarget({ prospectId: id })} /> : active === 'Customer' ? <CustomerPage user={user} /> : active === 'Order Bulanan' ? <MonthlyOrdersPage user={user} /> : active === 'Data Produk' ? <ProductPage user={user} /> : active === 'Stok Bahan Baku' ? <StockPage key="stok-bahan" user={user} jenis="bahan" /> : active === 'Stok Bahan Pembantu' ? <StockPage key="stok-pembantu" user={user} jenis="pembantu" /> : active === 'Stok Barang Jadi' || active === 'Stok' ? <StockPage key="stok-jadi" user={user} jenis="jadi" /> : active === 'Rencana Produksi' ? <ProductionPlanPage user={user} /> : active === 'Analisa Teknik Order' ? <TechAnalysisPage key={`at-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Pengajuan Analisa Teknik' ? <TechAnalysisMarketingPage key={`atm-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Analisa Teknik PPIC' ? <TechAnalysisPpicPage key={`atp-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Form Order Custom' || active === 'Checklist Order Custom' ? <OrderCustomPage key={`oc-${active}-${focus.key}`} user={user} focusId={focus.pageId} group={active === 'Checklist Order Custom' ? 'PRODUKSI' : 'MARKETING'} /> : active === 'Kendala Customer' ? <ComplaintPage key={`kc-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Analisis Bahan Baku' ? <MaterialAnalysisPage user={user} /> : active === 'Simulator Kalkulator Harga Jual' ? <PriceSimulatorPage key={`simharga${focus?.pageId ? focus.key : ''}`} user={user} focusId={focus?.pageId} /> : active === 'Info Harga Bahan Baku' ? <ResinPricePage /> : active === 'Kapasitas Produksi' ? <CapacityPage user={user} /> : active === 'Hasil Produksi' ? <FinishedGoodsPage user={user} /> : active === 'Faktur Produksi' ? <FakturPage user={user} /> : active === 'Pengiriman' ? <ShipmentPage user={user} /> : active === 'Dokumen Order' ? <DokumenOrderPage user={user} /> : active === 'Monitoring' ? <MonitoringPage user={user} onNavigate={(label, target) => (target ? openTarget(target) : go(label))} /> : active === 'Izin & Cuti' ? <LeavePage user={user} /> : active === 'KPI Karyawan' ? <EmployeeKpiPage user={user} /> : active === 'Laporan BPJS' ? <BpjsPage user={user} /> : active === 'Perizinan' ? <PermitPage user={user} /> : active === 'Ekspedisi' ? <ExpeditionPage user={user} /> : active === 'Ringkasan Keuangan' ? <FinanceSummaryPage user={user} /> : active === 'Kas & Bank' ? <CashBankPage user={user} /> : active === 'Piutang Customer' ? <ReceivablePage user={user} /> : active === 'Laporan Keuangan' ? <FinancialReportPage user={user} /> : active === 'Arus Kas' ? <CashFlowPage user={user} /> : active === 'Pajak' ? <TaxPage user={user} /> : active === 'Formulasi Produk' ? <FormulationPage user={user} /> : active === 'Jadwal Shift' ? <ShiftPage user={user} /> : active === 'Data Mesin' ? <MachinePage user={user} /> : active === 'Kerusakan Mesin' ? <KerusakanMesinPage key={`rp-${focus.key}`} user={user} focusId={focus.repairId} /> : active === 'Perawatan Mesin' ? <PerawatanMesinPage key={`pm-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'SOP Mesin' ? <SopPage user={user} /> : active === 'Sparepart & Peralatan' ? <SparepartPage key={`sp-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Pengajuan Pembelian' ? <PurchaseRequestPage key={`pr-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'PO Pembelian' ? <PurchaseOrderPage user={user} /> : active === 'Supplier' ? <SupplierPage user={user} /> : active === 'Harga Bahan' ? <MaterialPricePage user={user} /> : active === 'Hutang Supplier' ? <PayablePage user={user} /> : active === 'Planning' ? <PlanningPage key={`p-${focus.key}`} user={user} focusId={focus.planningId} onOpenMeeting={(id) => openTarget({ meetingId: id })} /> : active === 'Meeting' ? <MeetingPage key={`m-${focus.key}`} user={user} focusId={focus.meetingId} onOpenPlanning={(id) => openTarget({ planningId: id })} /> : active === 'Data GA' || active === 'Inventaris' ? <GaDataPage key={`gad-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Jadwal Service Inventaris' ? <ServicePage key={`svc-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Belanja ATK & RTK' ? <BelanjaPage user={user} /> : active === 'Pengajuan GA' ? <GaRequestPage key={`ga-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Karyawan' || active === 'Grade & Gaji' ? <KaryawanMenuPage key={active} user={user} /> : active === 'Jobdesk' ? <JobdeskPage /> : active === 'Lembur' ? <LemburPage /> : active === 'Absensi' ? <AbsensiPage user={user} /> : active === 'Training' ? <TrainingPage user={user} /> : active === 'Manajemen User' ? <UsersPage user={user} /> : active === 'Manajemen Role' ? <RolesPage /> : active === 'Data Terhapus' ? <RecycleBinPage user={user} /> : active === 'Action Plan' ? <ActionPlanPage key={`ap-${focus.key}`} user={user} focusId={focus.pageId} />: active === 'AI Agent WhatsApp' ? <WaAgentPage key={`wa-${focus.key}`} user={user} focusId={focus.pageId} /> : active === 'Tiket Kendala' ? <TicketPage key={`tk-${focus.key}`} user={user} focusId={focus.pageId} menus={visibleGroups.flatMap((g) => g.items.map((i) => i.label)).filter((l) => l !== 'Tiket Kendala')} /> : active === 'Pengaturan' ? <SettingsPage user={user} theme={theme} onTheme={changeTheme} onNavigate={go} onProfileChanged={() => checkSession(1)} focusIt={active === 'Pengaturan' && focus?.pageId === 1 ? focus.key : undefined} /> : <><div className="pap-page-heading"><div><p className="pap-eyebrow">{current.eyebrow}</p><h1>{current.title}</h1><span>{current.description}</span></div><button className="pap-date-button"><CalendarDays /> 13 Okt 2026 <ChevronDown /></button></div><div className="pap-stat-grid">{current.stats.map(([label, value, note], index) => <div className="pap-stat-card" key={label}><div><span>{label}</span><strong>{value}</strong><small className={index === 1 ? 'neutral' : ''}>{note}</small></div><div className={`pap-stat-icon stat-${index}`}><CheckCircle2 /></div></div>)}</div><div className="pap-table-card"><div className="pap-card-head"><div><h2>Data {active}</h2><p>Data dummy untuk akun demo</p></div><button className="pap-primary-button"><span>+</span> Tambah data</button></div><div className="pap-table-toolbar"><div className="pap-table-search"><Search /><span>Cari data...</span></div><button className="pap-filter-button"><Clock3 /> Terbaru</button></div><div className="pap-table-wrap"><table><thead><tr>{['ID / Waktu', 'Nama / Deskripsi', 'Kategori', 'Status', 'Keterangan'].map((head) => <th key={head}>{head}</th>)}</tr></thead><tbody>{current.rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => <td key={cell}>{index === 3 ? <span className={`pap-status ${cell.toLowerCase().includes('selesai') || cell.toLowerCase().includes('aktif') || cell.toLowerCase().includes('tepat') || cell === '100%' ? 'success' : cell.toLowerCase().includes('pending') || cell.toLowerCase().includes('menunggu') || cell.toLowerCase().includes('berjalan') ? 'warning' : 'info'}`}>{cell}</span> : cell}</td>)}</tr>)}</tbody></table></div></div></>}</section></main><nav className="pap-bottom-nav"><button className={active === 'Dashboard' ? 'active' : ''} onClick={() => go('Dashboard')}><LayoutDashboard /><span>Beranda</span></button><button className={active === 'Planning' ? 'active' : ''} onClick={() => go('Planning')}><ListChecks /><span>Planning</span></button><button className="pap-bottom-fab" onClick={() => setQuickOpen(true)} aria-haspopup="dialog"><span>+</span><span>Lapor</span></button><button className={active === 'Meeting' ? 'active' : ''} onClick={() => go('Meeting')}><CalendarDays /><span>Meeting</span></button><button onClick={() => setMobileOpen(true)}><Menu /><span>Menu</span></button></nav><AiAssistant userId={user.id} userName={user.name} /><GreetingPopup /><ConfirmHost /><ReasonHost /><ToastHost />{quickOpen && <QuickReport user={user} canOpen={(label) => canOpen(user, label)} onClose={() => setQuickOpen(false)} onPick={(menu, action) => { setQuickOpen(false); setMobileOpen(false); requestQuickAction(action); go(menu) }} />}</div>
}

export default AppShell
