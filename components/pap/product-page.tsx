'use client'

import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, Download, ExternalLink, FileText, ImageIcon, Package, Pencil, Plus, Printer, Search, Trash2, Upload } from 'lucide-react'
import { PRODUCT_FILE_ACCEPT, PRODUCT_FILE_MAX_BYTES } from '@/lib/permissions'
import type { UserProfile } from '@/lib/users'
import { compressImage, isCompressibleImage } from './compress'
import { AccurateSyncBar, formatNumber, formatRupiah } from './accurate'
import { api, Field, formatDate, formatSize, Modal, Notice, Pager, RowActions, confirmDialog, FreshBadge } from './ui'
import { loadProductTeknik, TechAnalysisView, TeknikMintaCheck, TeknikSpecPanel, teknikForSave, uploadTeknikFiles, type TeknikSpec } from './tech-analysis'

export type Product = {
  id: number
  customer_id: number | null
  customer_name: string | null
  customer_no: string | null
  accurate_item_id: number | null
  last_order: string | null
  customer_count: number
  stock: number | null
  unit: string | null
  kode: string | null
  nama: string
  jenis: string | null
  qty?: number | null
  qty_satuan?: string | null
  spesifikasi: string | null
  bahan: string | null
  keterangan: string | null
  status: 'aktif' | 'nonaktif'
  created_by_name: string
  updated_by_name: string | null
  created_at: string
  updated_at: string
  file_count: number
}
type Buyer = { id: number; name: string; customer_no: string | null; order_count: number; last_order: string | null }
type OrderLine = { number: string | null; trans_date: string | null; status: string | null; customer_id: number | null; customer_name: string | null; quantity: number | null; unit: string | null; unit_price: number | null; notes: string | null }
type ProductFile = { id: number; name: string; mime: string; size: number; uploaded_by_name: string; created_at: string }
export type CustomerOption = { id: number; name: string; customer_no: string | null; bill_city: string | null }

const JENIS_DEFAULT = ['HD', 'PP', 'PE', 'Mika rigid', 'Plastik laundry', 'Lainnya']
const ACCEPT = PRODUCT_FILE_ACCEPT.join(',')

function validateFile(file: File) {
  if (!(PRODUCT_FILE_ACCEPT as readonly string[]).includes(file.type)) return `${file.name}: format harus PDF atau gambar (JPG/PNG/WEBP).`
  if (file.size > PRODUCT_FILE_MAX_BYTES && !isCompressibleImage(file)) return `${file.name}: ukuran maksimal 4 MB. Kompres PDF terlebih dahulu.`
  return ''
}

// Unggah satu per satu (batas ukuran request server)
async function uploadFiles(productId: number, files: File[]) {
  const failed: string[] = []
  for (const file of files) {
    const form = new FormData()
    try {
      // Gambar > 2 MB dikompres otomatis
      form.append('files', await compressImage(file))
      await api(`/api/products/${productId}/files`, { method: 'POST', body: form })
    } catch (e) {
      failed.push(`${file.name}: ${(e as Error).message}`)
    }
  }
  return failed
}

export function ProductPage({ user, focusId }: { user: UserProfile; focusId?: number | null }) {
  const [items, setItems] = useState<Product[]>([])
  const [jenisList, setJenisList] = useState<string[]>(JENIS_DEFAULT)
  const [canManage, setCanManage] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [q, setQ] = useState('')
  const [jenis, setJenis] = useState('')
  const [status, setStatus] = useState('aktif')
  const [incomplete, setIncomplete] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(50)
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(50)
  const [form, setForm] = useState<Product | 'new' | null>(null)
  const [detailId, setDetailId] = useState<number | null>(focusId ?? null)
  // Tab: daftar produk | status pengajuan analisa teknik dari Data Produk
  const [tab, setTab] = useState<'produk' | 'analisa'>('produk')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(size) })
      if (q.trim()) params.set('q', q.trim())
      if (jenis) params.set('jenis', jenis)
      if (status) params.set('status', status)
      if (incomplete) params.set('lengkap', '0')
      const res = await api<{ items: Product[]; jenis: string[]; canManage: boolean; total: number; pageSize: number }>(`/api/products?${params}`)
      setItems(res.items)
      setJenisList(res.jenis)
      setCanManage(res.canManage)
      setTotal(res.total)
      setPageSize(res.pageSize)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [q, jenis, status, incomplete, page, size])
  useEffect(() => setPage(1), [q, jenis, status, incomplete])

  useEffect(() => {
    const timer = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])

  const flash = (text: string) => {
    setMessage(text)
    setTimeout(() => setMessage(''), 5000)
  }

  return (
    <>
      <div className="pap-page-heading">
        <div>
          <p className="pap-eyebrow">PRODUK</p>
          <h1>Data Produk</h1>
          <span>Produk dari barang yang dipesan customer di Accurate (Sales Order). Lengkapi spesifikasi, bahan, dan desain sebagai acuan PPIC & Produksi.</span>
        </div>
        {canManage && <button className="pap-primary-button" onClick={() => setForm('new')}><Plus /> Tambah produk</button>}
      </div>
      <AccurateSyncBar entities={['sales-order', 'sales-order-items']} canSync={canManage || user.role.isAdmin} onSynced={load} />
      {message && <Notice kind="success" onClose={() => setMessage('')}>{message}</Notice>}
      <div className="pap-segmented pap-page-tabs" role="tablist" aria-label="Data Produk">
        <button role="tab" aria-selected={tab === 'produk'} className={tab === 'produk' ? 'active' : ''} onClick={() => setTab('produk')}><Package /> Daftar produk</button>
        <button role="tab" aria-selected={tab === 'analisa'} className={tab === 'analisa' ? 'active' : ''} onClick={() => setTab('analisa')}><ClipboardList /> Analisa Teknik</button>
      </div>
      {tab === 'analisa' ? <TechAnalysisView user={user} sumber="produk" allowCreate={false} /> : <>
      <div className="pap-table-card pap-pl-card">
        <div className="pap-card-head"><div><h2>Daftar produk <span className="pap-pl-count">{formatNumber(total)}</span></h2><p>Diurutkan dari pesanan terakhir · klik produk untuk melihat spesifikasi, desain, dan riwayat pesanan</p></div></div>
        <div className="pap-filters pap-pl-filters">
          <label className="pap-filter-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk, kode, customer, bahan..." /></label>
          <select className="pap-select" value={jenis} onChange={(e) => setJenis(e.target.value)} aria-label="Filter jenis">
            <option value="">Semua jenis</option>
            {jenisList.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
          <select className="pap-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter status">
            <option value="aktif">Produk aktif</option>
            <option value="nonaktif">Produk nonaktif</option>
            <option value="">Semua status</option>
          </select>
          <label className="pap-check"><input type="checkbox" checked={incomplete} onChange={(e) => setIncomplete(e.target.checked)} /> Belum ada spesifikasi / desain</label>
        </div>
        {error && <div className="pap-card-notice"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        <div className="pap-table-wrap">
          <table className="pap-pl-table">
            <thead><tr><th>Produk</th><th>Customer</th><th className="pap-pl-jenis-col">Jenis</th><th className="pap-num pap-pl-qty-col">Qty</th><th className="pap-num">Stok</th><th>Pesanan terakhir</th><th>Desain</th><th className="pap-actions-col">Aksi</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="pap-row-link" onClick={() => setDetailId(item.id)}>
                  <td className="pap-pl-produk"><div className="pap-cell-title">{item.nama}<FreshBadge item={item} /></div><div className="pap-pl-meta"><code>{item.kode ?? 'Tanpa kode'}</code><span className={`pap-pl-tag${item.accurate_item_id ? ' acc' : ''}`}>{item.accurate_item_id ? 'Accurate' : 'Manual'}</span>{item.status === 'nonaktif' && <span className="pap-pl-tag off">Nonaktif</span>}{item.jenis && <span className="pap-pl-tag pap-pl-jenis-sub">{item.jenis}</span>}</div></td>
                  <td className="pap-pl-cust"><div>{item.customer_name ?? <span className="pap-muted">—</span>}</div>{item.customer_count > 1 && <div className="pap-cell-sub">+{item.customer_count - 1} customer lain</div>}</td>
                  <td className="pap-pl-jenis-col">{item.jenis ? <span className="pap-pl-jenis">{item.jenis}</span> : <span className="pap-muted">—</span>}</td>
                  <td className="pap-num pap-nowrap pap-pl-qty-col">{item.qty == null ? <span className="pap-muted">—</span> : `${formatNumber(item.qty)} ${item.qty_satuan ?? ''}`}</td>
                  <td className={`pap-num pap-nowrap${!item.stock ? ' pap-pl-zero' : ''}`}>{item.stock === null ? '—' : `${formatNumber(item.stock)} ${item.unit ?? ''}`}{item.qty != null && <div className="pap-cell-sub pap-pl-qty-sub">pesan {formatNumber(item.qty)} {item.qty_satuan ?? ''}</div>}</td>
                  <td className="pap-nowrap">{item.last_order ? formatDate(item.last_order) : <span className="pap-muted">—</span>}</td>
                  <td className="pap-nowrap">{item.file_count ? <span className="pap-pl-design ok"><FileText /> {item.file_count} file</span> : item.spesifikasi ? <span className="pap-muted">—</span> : <span className="pap-pl-design warn">Belum lengkap</span>}</td>
                  <td className="pap-actions-cell"><RowActions label={item.nama} onView={() => setDetailId(item.id)} onEdit={canManage ? () => setForm(item) : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && !items.length && <div className="pap-empty">{q || jenis || incomplete ? 'Tidak ada produk yang cocok dengan filter.' : 'Belum ada produk. Klik "Sinkron sekarang" untuk mengambil dari Sales Order Accurate.'}</div>}
          {loading && !items.length && <div className="pap-empty">Memuat produk...</div>}
        </div>
        <Pager page={page} pageSize={pageSize} total={total} onPage={setPage} onPageSize={(v) => { setSize(v); setPage(1) }} />
      </div>
      </>}
      {form && (
        <ProductForm
          initial={form === 'new' ? null : form}
          jenisList={jenisList}
          onClose={() => setForm(null)}
          onSaved={(text, id) => { setForm(null); flash(text); load(); if (id) setDetailId(id) }}
        />
      )}
      {detailId && (
        <ProductDetail
          id={detailId}
          onClose={() => setDetailId(null)}
          onEdit={(item) => { setDetailId(null); setForm(item) }}
          onChanged={load}
          onDeleted={() => { setDetailId(null); flash('Produk dihapus.'); load() }}
        />
      )}
    </>
  )
}

// Pilih customer dengan pencarian (data customer hasil sinkron Accurate)
export function CustomerSelect({ value, onChange, optional = false }: { value: CustomerOption | null; onChange: (c: CustomerOption) => void; optional?: boolean }) {
  const [term, setTerm] = useState('')
  const [options, setOptions] = useState<CustomerOption[]>([])
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      api<{ items: CustomerOption[] }>(`/api/customers?q=${encodeURIComponent(term)}`).then((res) => setOptions(res.items)).catch(() => {})
    }, 250)
    return () => clearTimeout(timer)
  }, [term, open])
  return (
    <div className="pap-combo">
      <input
        className="pap-input"
        value={open ? term : value ? `${value.name}${value.customer_no ? ` (${value.customer_no})` : ''}` : ''}
        placeholder="Ketik nama customer..."
        onFocus={() => { setOpen(true); setTerm('') }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setTerm(e.target.value)}
        required={!value && !optional}
      />
      {open && (
        <ul className="pap-combo-list">
          {options.map((c) => (
            <li key={c.id}><button type="button" onMouseDown={() => { onChange(c); setOpen(false) }}><strong>{c.name}</strong><small>{[c.customer_no, c.bill_city].filter(Boolean).join(' · ')}</small></button></li>
          ))}
          {!options.length && <li className="pap-combo-empty">Customer tidak ditemukan. Pastikan sudah disinkron dari Accurate.</li>}
        </ul>
      )}
    </div>
  )
}

export function ProductForm({ initial, customer, jenisList = JENIS_DEFAULT, onClose, onSaved }: { initial: Product | null; customer?: CustomerOption; jenisList?: string[]; onClose: () => void; onSaved: (message: string, id?: number) => void }) {
  const [selected, setSelected] = useState<CustomerOption | null>(
    customer ?? (initial?.customer_id ? { id: initial.customer_id, name: initial.customer_name ?? '', customer_no: initial.customer_no, bill_city: null } : null),
  )
  const [values, setValues] = useState({
    nama: initial?.nama ?? '',
    kode: initial?.kode ?? '',
    jenis: initial?.jenis ?? '',
    qty: initial?.qty != null ? String(initial.qty) : '',
    qty_satuan: initial?.qty_satuan ?? 'kg',
    spesifikasi: initial?.spesifikasi ?? '',
    bahan: initial?.bahan ?? '',
    keterangan: initial?.keterangan ?? '',
    status: initial?.status ?? 'aktif',
  })
  const [files, setFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Analisa teknik (opsional) seperti di form Prospek: diserahkan ke Dept Teknik saat produk disimpan
  const [teknik, setTeknik] = useState<TeknikSpec | null>(null)
  useEffect(() => {
    if (!initial) return
    let alive = true
    loadProductTeknik(initial.id).then((t) => alive && t && setTeknik(t)).catch(() => {})
    return () => { alive = false }
  }, [initial])
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const analisaText = (a?: { status: string; nomor: string } | null) =>
    !a ? '' : a.status === 'diajukan' ? ` Analisa teknik ${a.nomor} diserahkan ke Dept Teknik.` : a.status === 'diperbarui' ? ` Spek analisa teknik ${a.nomor} diperbarui.` : ` Analisa ${a.nomor} sudah dianalisa Teknik, spek tidak diubah.`

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!initial && !selected) return setError('Pilih customer terlebih dahulu.')
    setSaving(true)
    setError('')
    try {
      const teknikBody = teknik?.minta && !teknik.analysis?.status?.match(/dianalisa|selesai/) ? teknikForSave(teknik) : null
      // Gambar analisa: diunggah ke analisa terakhir produk ini setelah tersimpan
      const gambar = (id: number) => uploadTeknikFiles([{ label: '_', teknik: teknikBody ? teknik : null }], async () => {
        const t = await loadProductTeknik(id)
        return new Map(t ? [['_', t]] : [])
      })
      if (initial) {
        const r = await api<{ analisa?: { status: string; nomor: string } | null }>(`/api/products/${initial.id}`, { method: 'PATCH', json: { ...values, teknik: teknikBody } })
        onSaved(`Produk diperbarui.${analisaText(r.analisa)}${await gambar(initial.id)}`)
        return
      }
      const res = await api<{ item: Product; analisa?: { status: string; nomor: string } | null }>('/api/products', { method: 'POST', json: { ...values, customer_id: selected!.id, teknik: teknikBody } })
      const failed = await uploadFiles(res.item.id, files)
      onSaved(`${failed.length ? `Produk dibuat, tetapi ${failed.length} desain gagal diunggah: ${failed.join(' ')}` : 'Produk ditambahkan.'}${analisaText(res.analisa)}${await gambar(res.item.id)}`, res.item.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      wide
      title={initial ? 'Edit produk' : 'Tambah produk'}
      subtitle={selected ? selected.name : initial ? initial.kode ?? '' : 'Data produk untuk acuan PPIC & Produksi'}
      onClose={onClose}
      footer={<><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="submit" form="product-form" className="pap-primary-button" disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan produk'}</button></>}
    >
      <form id="product-form" className="pap-form-grid" onSubmit={submit}>
        {error && <div className="full"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        <Field label="Customer" full>
          {initial || customer ? <input className="pap-input" value={selected?.name ?? 'Dari Sales Order Accurate'} disabled /> : <CustomerSelect value={selected} onChange={setSelected} />}
        </Field>
        <Field label="Nama produk"><input className="pap-input" required maxLength={255} value={values.nama} onChange={set('nama')} placeholder="Contoh: Kantong HD 30x45 cetak 2 warna" /></Field>
        <Field label="Kode barang Accurate (opsional)"><input className="pap-input" maxLength={80} value={values.kode} onChange={set('kode')} placeholder="Contoh: BRG-00123" /></Field>
        <Field label="Qty produk">
          <div className="pap-proj-unit">
            <input className="pap-input" inputMode="decimal" value={values.qty} onChange={(e) => setValues((v) => ({ ...v, qty: e.target.value.replace(/[^\d.,]/g, '') }))} placeholder="mis. 500" />
            <select className="pap-select" value={values.qty_satuan} onChange={set('qty_satuan')} aria-label="Satuan qty">{['kg', 'pcs', 'lembar', 'roll', 'pack'].map((u) => <option key={u} value={u}>{u}</option>)}</select>
          </div>
        </Field>
        <Field label="Jenis">
          <select className="pap-select" value={values.jenis} onChange={set('jenis')}>
            <option value="">— Pilih jenis —</option>
            {jenisList.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select className="pap-select" value={values.status} onChange={set('status')}>
            <option value="aktif">Aktif</option>
            <option value="nonaktif">Nonaktif</option>
          </select>
        </Field>
{/* Spesifikasi tidak diisi saat tambah produk (spek teknik lewat Analisa teknik); tetap bisa diubah saat edit */}
        {initial &&         <Field label="Spesifikasi" full><textarea className="pap-input" rows={5} maxLength={10000} value={values.spesifikasi} onChange={set('spesifikasi')} placeholder={'Ukuran: 30 x 45 cm\nKetebalan: 0,05 mm\nModel: gusset / cut seal / side seal\nCetak: rotogravure 2 warna (merah, biru)\nKemasan: 100 pcs/pak'} /></Field>}
        <div className="pap-field full pap-prod-teknik">
          <span>Analisa teknik (opsional)</span>
          <div className="pap-prod-teknik-box">
            <TeknikMintaCheck saat="produk" value={teknik} onChange={setTeknik} />
            <TeknikSpecPanel value={teknik} onChange={setTeknik} />
          </div>
        </div>
        <Field label="Keterangan bahan" full><textarea className="pap-input" rows={3} maxLength={10000} value={values.bahan} onChange={set('bahan')} placeholder="Biji plastik HD, campuran, masterbatch warna, tinta, dll." /></Field>
        <Field label="Keterangan lain" full><textarea className="pap-input" rows={2} maxLength={10000} value={values.keterangan} onChange={set('keterangan')} placeholder="Catatan khusus untuk PPIC / Produksi" /></Field>
        {!initial && (
          <div className="full">
            <div className="pap-attach-actions">
              <span className="pap-attach-label">Desain (PDF / gambar)</span>
              <label className="pap-btn">
                <Upload /> Pilih file
                <input type="file" hidden multiple accept={ACCEPT} onChange={(e) => {
                  for (const file of Array.from(e.target.files ?? [])) {
                    const problem = validateFile(file)
                    if (problem) setError(problem)
                    else setFiles((list) => [...list, file])
                  }
                  e.target.value = ''
                }} />
              </label>
            </div>
            <small className="pap-hint">PDF desain atau gambar, maks. 4 MB per file.</small>
            {files.length > 0 && (
              <ul className="pap-file-list">
                {files.map((file, index) => (
                  <li key={index}>
                    <FileText />
                    <div><strong>{file.name}</strong><span>{formatSize(file.size)}</span></div>
                    <button type="button" className="pap-icon-button" aria-label="Hapus" onClick={() => setFiles((list) => list.filter((_, i) => i !== index))}><Trash2 /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}

export function ProductDetail({ id, onClose, onEdit, onChanged, onDeleted }: { id: number; onClose: () => void; onEdit: (item: Product) => void; onChanged: () => void; onDeleted: () => void }) {
  const [item, setItem] = useState<Product | null>(null)
  const [files, setFiles] = useState<ProductFile[]>([])
  const [orders, setOrders] = useState<OrderLine[]>([])
  const [buyers, setBuyers] = useState<Buyer[]>([])
  const [canManage, setCanManage] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await api<{ item: Product; files: ProductFile[]; orders: OrderLine[]; buyers: Buyer[]; canManage: boolean }>(`/api/products/${id}`)
      setItem(res.item)
      setFiles(res.files)
      setOrders(res.orders)
      setBuyers(res.buyers)
      setCanManage(res.canManage)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      await load()
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!item) return <Modal title="Detail produk" onClose={onClose}>{error ? <Notice>{error}</Notice> : <p className="pap-muted">Memuat...</p>}</Modal>
  const block = (title: string, value: string | null) => (
    <section className="pap-detail-section">
      <h3>{title}</h3>
      <p className="pap-prewrap">{value || <span className="pap-muted">Belum diisi.</span>}</p>
    </section>
  )

  return (
    <Modal
      wide
      title={item.nama}
      subtitle={[item.kode, item.customer_name].filter(Boolean).join(' · ')}
      onClose={onClose}
      footer={
        <>
          {canManage && !item.accurate_item_id && <button className="pap-btn danger" disabled={busy} onClick={async () => (await confirmDialog(`Hapus produk "${item.nama}" beserta desainnya?`)) && run(async () => { await api(`/api/products/${item.id}`, { method: 'DELETE' }); onDeleted() })}><Trash2 /> Hapus</button>}
          <span className="pap-spacer" />
          <a className="pap-btn" href={`/cetak/produk/${item.id}`} target="_blank" rel="noreferrer"><Printer /> Dokumen spek / PDF</a>
          {canManage && <button className="pap-btn" onClick={() => onEdit(item)}><Pencil /> Edit</button>}
        </>
      }
    >
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-detail-badges">
        <span className={`pap-status ${item.status === 'aktif' ? 'success' : 'neutral'}`}>{item.status === 'aktif' ? 'Aktif' : 'Nonaktif'}</span>
        {item.jenis && <span className="pap-status info">{item.jenis}</span>}
        <span className="pap-status neutral">{item.accurate_item_id ? 'Barang Accurate' : 'Produk manual'}</span>
      </div>
      <dl className="pap-detail-grid">
        <div><dt>Customer utama</dt><dd>{item.customer_name ?? '—'}{item.customer_no ? ` (${item.customer_no})` : ''}</dd></div>
        <div><dt>Kode barang</dt><dd>{item.kode ?? '—'}</dd></div>
        <div><dt>Qty produk</dt><dd>{item.qty == null ? '—' : `${formatNumber(item.qty)} ${item.qty_satuan ?? ''}`}</dd></div>
        <div><dt>Stok (fisik)</dt><dd>{item.stock === null ? '—' : `${formatNumber(item.stock)} ${item.unit ?? ''}`}</dd></div>
        <div><dt>Pesanan terakhir</dt><dd>{item.last_order ? formatDate(item.last_order) : '—'}</dd></div>
        <div><dt>Dibuat</dt><dd>{item.created_by_name} · {formatDate(item.created_at, true)}</dd></div>
        <div><dt>Diperbarui</dt><dd>{item.updated_by_name ?? item.created_by_name} · {formatDate(item.updated_at, true)}</dd></div>
      </dl>
      {block('Spesifikasi', item.spesifikasi)}
      {block('Keterangan bahan', item.bahan)}
      {block('Keterangan lain', item.keterangan)}
      <section className="pap-detail-section">
        <h3>Desain ({files.length})</h3>
        {files.length > 0 ? (
          <ul className="pap-file-list">
            {files.map((file) => (
              <li key={file.id}>
                {file.mime === 'application/pdf' ? <FileText /> : <ImageIcon />}
                <div>
                  <a href={`/api/products/files/${file.id}`} target="_blank" rel="noopener noreferrer">{file.name} <ExternalLink className="pap-inline-icon" /></a>
                  <span>{formatSize(file.size)} · {file.uploaded_by_name} · {formatDate(file.created_at, true)}</span>
                </div>
                <a className="pap-icon-button" href={`/api/products/files/${file.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Lihat & cetak ${file.name}`} title="Lihat & cetak"><Printer /></a>
                <a className="pap-icon-button" href={`/api/products/files/${file.id}?download=1`} aria-label={`Unduh ${file.name}`} title="Unduh"><Download /></a>
                {canManage && <button className="pap-icon-button" aria-label={`Hapus ${file.name}`} disabled={busy} onClick={async () => (await confirmDialog(`Hapus desain "${file.name}"?`)) && run(() => api(`/api/products/files/${file.id}`, { method: 'DELETE' }))}><Trash2 /></button>}
              </li>
            ))}
          </ul>
        ) : <p className="pap-muted">Belum ada desain.</p>}
        {canManage && (
          <div className="pap-attach-actions">
            <label className={`pap-btn ${busy ? 'disabled' : ''}`}>
              <Upload /> {busy ? 'Mengunggah...' : 'Unggah desain'}
              <input type="file" hidden multiple accept={ACCEPT} disabled={busy} onChange={(e) => {
                const picked = Array.from(e.target.files ?? [])
                e.target.value = ''
                const problems = picked.map(validateFile).filter(Boolean)
                if (problems.length) return setError(problems.join(' '))
                run(async () => {
                  const failed = await uploadFiles(item.id, picked)
                  if (failed.length) throw new Error(failed.join(' '))
                })
              }} />
            </label>
            <small className="pap-hint">PDF / JPG / PNG, maks. 4 MB per file.</small>
          </div>
        )}
      </section>
      {buyers.length > 0 && (
        <section className="pap-detail-section">
          <h3>Customer pemesan ({buyers.length})</h3>
          <div className="pap-participants">
            {buyers.map((b) => <span key={b.id} className="pap-participant"><strong>{b.name}</strong><small>{b.order_count}× pesan · terakhir {formatDate(b.last_order)}</small></span>)}
          </div>
        </section>
      )}
      {orders.length > 0 && (
        <section className="pap-detail-section">
          <h3>Riwayat pesanan (Sales Order)</h3>
          <div className="pap-table-wrap pap-compact-table">
            <table>
              <thead><tr><th>No. SO</th><th>Tanggal</th><th>Customer</th><th className="pap-num">Jumlah</th><th className="pap-num">Harga</th><th>Status</th></tr></thead>
              <tbody>
                {orders.map((o, i) => (
                  <tr key={i}><td className="pap-nowrap">{o.number ?? '—'}</td><td className="pap-nowrap">{formatDate(o.trans_date)}</td><td>{o.customer_name ?? '—'}</td><td className="pap-num pap-nowrap">{formatNumber(o.quantity)} {o.unit ?? ''}</td><td className="pap-num pap-nowrap">{formatRupiah(o.unit_price)}</td><td>{o.status ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="pap-hint"><Package className="pap-inline-icon" /> Klik ikon printer pada desain untuk membuka file dan mencetaknya sebagai acuan produksi.</p>
    </Modal>
  )
}
