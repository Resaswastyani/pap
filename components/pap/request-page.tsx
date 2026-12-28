'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Ban, CheckCircle2, Download, FileText, Hammer, Link2, Paperclip, Pencil, Plus, RotateCcw, Search, Send, Trash2, Truck, Upload } from 'lucide-react'
import type { UserProfile } from '@/lib/users'
import { ProspectSelect, type ProspectOption } from './marketing'
import { CustomerSelect, type CustomerOption } from './product-page'
import { compressImage, isCompressibleImage } from './compress'
import { AttachmentInput, AttachmentPanel, emptyAttachments, NoteFiles, pendingCount, uploadNoteAttachments, uploadPendingAttachments, type NoteAttachment, type PendingAttachments } from './attachments'
import { api, askReason, Field, formatDate, formatSize, Modal, Notice, Pager, RowActions, usePaged, useQuickAction, confirmDialog, FreshBadge } from './ui'

// ---------------- Konstanta ----------------
type SampleStatus = 'diajukan' | 'dijadwalkan' | 'diproduksi' | 'selesai' | 'lolos_review' | 'dikirim' | 'disetujui' | 'revisi' | 'batal'
const SAMPLE_LABEL: Record<SampleStatus, string> = {
  diajukan: 'Diajukan', dijadwalkan: 'Disetujui & dijadwalkan', diproduksi: 'Diproduksi', selesai: 'Selesai produksi', lolos_review: 'Lolos review Marketing',
  dikirim: 'Dikirim ke customer', disetujui: 'Disetujui customer', revisi: 'Revisi spek', batal: 'Batal',
}
const SAMPLE_TONE: Record<SampleStatus, string> = { diajukan: 'warning', dijadwalkan: 'info', diproduksi: 'info', selesai: 'warning', lolos_review: 'info', dikirim: 'info', disetujui: 'success', revisi: 'danger', batal: 'neutral' }
const SAMPLE_FLOW: SampleStatus[] = ['diajukan', 'dijadwalkan', 'diproduksi', 'selesai', 'lolos_review', 'dikirim', 'disetujui']

type DesignStatus = 'diajukan' | 'dikerjakan' | 'review' | 'revisi' | 'disetujui' | 'batal'
const DESIGN_LABEL: Record<DesignStatus, string> = { diajukan: 'Diajukan', dikerjakan: 'Dikerjakan', review: 'Review customer', revisi: 'Revisi', disetujui: 'Disetujui', batal: 'Batal' }
const DESIGN_TONE: Record<DesignStatus, string> = { diajukan: 'warning', dikerjakan: 'info', review: 'info', revisi: 'danger', disetujui: 'success', batal: 'neutral' }
const DESIGN_FLOW: DesignStatus[] = ['diajukan', 'dikerjakan', 'review', 'disetujui']

const JENIS = ['HD', 'PP', 'PE', 'Mika rigid', 'Plastik laundry', 'Lainnya']
const Badge = ({ tone, label }: { tone: string; label: string }) => <span className={`pap-status ${tone}`}>{label}</span>

type Log = { id: number; status_from: string | null; status_to: string | null; catatan: string | null; created_at: string; user_name: string; division_name: string; attachments?: NoteAttachment[] }
type PrefillProspect = { id: number; nama_usaha: string; kota: string | null; alamat: string | null; kontak_nama: string | null; kebutuhan?: string | null; products?: { product_id: number | null; label: string; jenis?: string | null; spesifikasi?: string | null; bahan?: string | null }[] }

// Langkah alur (stepper) dengan status batal/revisi ditandai
function Track<T extends string>({ flow, labels, status }: { flow: T[]; labels: Record<T, string>; status: T }) {
  const index = flow.indexOf(status)
  return (
    <ol className="pap-track">
      {flow.map((s, i) => <li key={s} className={i < index || (status === flow[flow.length - 1] && i === index) ? 'done' : i === index ? 'current' : ''}><span>{i + 1}</span>{labels[s]}</li>)}
    </ol>
  )
}

function Timeline({ logs, labels, user, onChanged }: { logs: Log[]; labels: Record<string, string>; user: UserProfile; onChanged: () => void }) {
  return (
    <section className="pap-detail-section">
      <h3>Riwayat</h3>
      <ol className="pap-note-list">
        {logs.map((l) => (
          <li key={l.id} className="pap-note-item">
            <div className="pap-note-head">
              {l.status_to && <span className="pap-note-progress">{labels[l.status_to] ?? l.status_to}</span>}
              <span className="pap-note-meta"><strong>{l.user_name}</strong> · {l.division_name} · {formatDate(l.created_at, true)}</span>
            </div>
            {l.catatan && <p className="pap-prewrap">{l.catatan}</p>}
            <NoteFiles items={l.attachments} currentUserId={user.id} isAdmin={user.role.isAdmin} onChanged={onChanged} />
          </li>
        ))}
      </ol>
    </section>
  )
}

// Prospek atau customer yang dituju
function TargetPicker({ prospect, onChange }: { prospect?: PrefillProspect | null; onChange: (t: { prospect_id: number | null; customer_id: number | null }) => void }) {
  const [mode, setMode] = useState<'prospek' | 'customer'>('prospek')
  const [p, setP] = useState<ProspectOption | null>(null)
  const [c, setC] = useState<CustomerOption | null>(null)
  if (prospect) return <input className="pap-input" value={prospect.nama_usaha} disabled />
  return (
    <div className="pap-target-picker">
      <div className="pap-segmented">
        <button type="button" className={mode === 'prospek' ? 'active' : ''} onClick={() => { setMode('prospek'); onChange({ prospect_id: p?.id ?? null, customer_id: null }) }}>Prospek</button>
        <button type="button" className={mode === 'customer' ? 'active' : ''} onClick={() => { setMode('customer'); onChange({ prospect_id: null, customer_id: c?.id ?? null }) }}>Customer</button>
      </div>
      {mode === 'prospek'
        ? <ProspectSelect value={p} onChange={(v) => { setP(v); onChange({ prospect_id: v.id, customer_id: null }) }} />
        : <CustomerSelect value={c} onChange={(v) => { setC(v); onChange({ prospect_id: null, customer_id: v.id }) }} />}
    </div>
  )
}

// Produk acuan dari Data Produk (opsional)
type ProductRef = { id: number; nama: string; jenis: string | null; spesifikasi: string | null; bahan: string | null; customer_name: string | null }
function ProductRefSelect({ value, onChange }: { value: ProductRef | null; onChange: (p: ProductRef | null) => void }) {
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<ProductRef[]>([])
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => api<{ items: ProductRef[] }>(`/api/products?status=aktif&q=${encodeURIComponent(term)}`).then((r) => setOptions(r.items.slice(0, 15))).catch(() => {}), 250)
    return () => clearTimeout(timer)
  }, [term, open])
  return (
    <div className="pap-combo">
      <input
        className="pap-input"
        value={open ? term : value?.nama ?? ''}
        placeholder="Opsional: cari produk di Data Produk..."
        onFocus={() => { setOpen(true); setTerm('') }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setTerm(e.target.value)}
      />
      {open && (
        <ul className="pap-combo-list">
          {value && <li><button type="button" onMouseDown={() => onChange(null)}><strong>Tanpa produk acuan</strong><small>Produk baru / custom</small></button></li>}
          {options.map((p) => <li key={p.id}><button type="button" onMouseDown={() => { onChange(p); setOpen(false) }}><strong>{p.nama}</strong><small>{[p.jenis, p.spesifikasi, p.customer_name].filter(Boolean).join(' · ')}</small></button></li>)}
          {!options.length && <li className="pap-combo-empty">Ketik untuk mencari produk.</li>}
        </ul>
      )}
    </div>
  )
}

// ================================================================
// REQUEST SAMPLE
// ================================================================
type Sample = {
  id: number; nomor: string; prospect_id: number | null; customer_id: number | null; product_id: number | null
  nama_produk: string; jenis: string | null; ukuran: string | null; ketebalan: string | null; bahan: string | null; warna_cetak: string | null
  jumlah: string | null; spesifikasi: string | null; special_request: string | null; tenggat: string | null; status: SampleStatus
  jadwal_produksi: string | null; pengiriman: string | null; feedback: string | null; revisi_ke: number; produksi_ulang?: number; requested_by: number
  requested_name: string; target_name: string | null; customer_no: string | null; product_name: string | null; created_at: string; item_count: number
}
type SampleItemRow = {
  id: number; product_id: number | null; nama_produk: string; jenis: string | null; ukuran: string | null; ketebalan: string | null
  bahan: string | null; warna_cetak: string | null; jumlah: string | null; catatan: string | null; product_name: string | null
}
type SampleRoles = { canRequest: boolean; ppic: boolean; produksi: boolean; approve?: boolean; isRequester?: boolean; review?: boolean }

export function SamplePage({ user, focusId }: { user: UserProfile; focusId?: number | null }) {
  const [items, setItems] = useState<Sample[]>([])
  const [counts, setCounts] = useState({ todo: 0, aktif: 0 })
  const [summary, setSummary] = useState<Partial<Record<SampleStatus, number>>>({})
  const [roles, setRoles] = useState<SampleRoles>({ canRequest: false, ppic: false, produksi: false })
  const [status, setStatus] = useState('aktif')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [form, setForm] = useState(false)
  useQuickAction('request-sample', () => setForm(true))
  const [detailId, setDetailId] = useState<number | null>(focusId ?? null)
  const statusInit = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ status })
      if (q.trim()) params.set('q', q.trim())
      const res = await api<{ items: Sample[]; counts: typeof counts; summary: typeof summary; roles: SampleRoles }>(`/api/samples?${params}`)
      setItems(res.items)
      setCounts(res.counts)
      setSummary(res.summary)
      setRoles(res.roles)
      // Pertama dibuka: langsung tampilkan yang perlu ditindaklanjuti bila ada
      if (!statusInit.current) {
        statusInit.current = true
        if (res.counts.todo && status === 'aktif') setStatus('todo')
      }
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [status, q])
  useEffect(() => {
    const timer = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])
  const flash = (text: string) => { setMessage(text); setTimeout(() => setMessage(''), 5000); load() }

  const paged = usePaged(items, items.length)
  return (
    <>
      <div className="pap-page-heading">
        <div>
          <p className="pap-eyebrow">MARKETING · PPIC · PRODUKSI</p>
          <h1>Request Sample</h1>
          <span>Sales mengajukan sample, Kepala Produksi / Kepala PPIC / GM menyetujui &amp; menjadwalkan, Produksi membuat, sample dikirim, lalu customer menyetujui atau minta revisi spek.</span>
        </div>
        {roles.canRequest && <button className="pap-primary-button" onClick={() => setForm(true)}><Plus /> Request sample</button>}
      </div>
      {message && <Notice kind="success" onClose={() => setMessage('')}>{message}</Notice>}
      <RequestFilters
        status={status} setStatus={setStatus} q={q} setQ={setQ} counts={counts} summary={summary}
        labels={SAMPLE_LABEL} order={[...SAMPLE_FLOW, 'revisi', 'batal']} placeholder="Cari nomor, produk, prospek/customer..."
      />
      <div className="pap-table-card">
        {error && <div className="pap-card-notice"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        <div className="pap-table-wrap">
          <table className="pap-sample-table">
            <thead><tr><th>Nomor</th><th>Produk sample</th><th>Untuk</th><th>Diajukan</th><th>Dibutuhkan</th><th>Status</th></tr></thead>
            <tbody>
              {paged.items.map((s) => (
                <tr key={s.id} className="pap-row-link" onClick={() => setDetailId(s.id)}>
                  <td><div className="pap-cell-title">{s.nomor}</div>{s.revisi_ke > 0 && <div className="pap-cell-sub">Revisi {s.revisi_ke}</div>}</td>
                  <td className="pap-req-produk"><div className="pap-cell-title">{s.nama_produk}<FreshBadge item={s} /></div><div className="pap-cell-sub">{s.item_count > 1 ? `${s.item_count} produk` : [s.jenis, s.ukuran, s.jumlah].filter(Boolean).join(' · ')}</div></td>
                  <td className="pap-sample-untuk">{s.target_name ?? '—'}</td>
                  <td>{s.requested_name}<div className="pap-cell-sub">{formatDate(s.created_at)}</div></td>
                  <td className={s.tenggat && s.tenggat < new Date().toISOString().slice(0, 10) && !['disetujui', 'batal', 'dikirim'].includes(s.status) ? 'pap-followup overdue' : ''}>{formatDate(s.tenggat)}<div className="pap-cell-sub">{s.jadwal_produksi ? `Produksi ${formatDate(s.jadwal_produksi)}` : 'Belum dijadwalkan'}</div></td>
                  <td><Badge tone={SAMPLE_TONE[s.status]} label={SAMPLE_LABEL[s.status]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && !items.length && <div className="pap-empty">{status === 'todo' ? 'Tidak ada sample yang menunggu tindakan Anda.' : 'Belum ada request sample.'}</div>}
          {loading && !items.length && <div className="pap-empty">Memuat...</div>}
        </div>
        <Pager {...paged.pager} noun="request sample" />
      </div>
      {form && <SampleForm onClose={() => setForm(false)} onSaved={(text, id) => { setForm(false); flash(text); setDetailId(id) }} />}
      {detailId && <SampleDetail id={detailId} user={user} onClose={() => setDetailId(null)} onChanged={(text) => flash(text)} />}
    </>
  )
}

function RequestFilters({ status, setStatus, q, setQ, counts, summary, labels, order, placeholder }: {
  status: string; setStatus: (s: string) => void; q: string; setQ: (q: string) => void
  counts: { todo: number; aktif: number }; summary: Record<string, number | undefined>; labels: Record<string, string>; order: string[]; placeholder: string
}) {
  return (
    <div className="pap-request-filters">
      <div className="pap-chip-tabs">
        <button className={status === 'todo' ? 'active todo' : 'todo'} onClick={() => setStatus('todo')}>Perlu tindakan saya <b>{counts.todo}</b></button>
        <button className={status === 'aktif' ? 'active' : ''} onClick={() => setStatus('aktif')}>Sedang berjalan <b>{counts.aktif}</b></button>
        {order.map((s) => <button key={s} className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>{labels[s]} <b>{summary[s] ?? 0}</b></button>)}
        <button className={status === '' ? 'active' : ''} onClick={() => setStatus('')}>Semua</button>
      </div>
      <label className="pap-filter-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} /></label>
    </div>
  )
}

// Form pengajuan sample baru, atau ajukan ulang dengan spek revisi (resubmit).
// Produk sample full custom: diketik bebas dengan spesifikasinya (tidak diambil dari Data Produk / Accurate).
// Satu request bisa berisi beberapa produk, plus lampiran (file apa pun maks 500 MB, di atas 10 MB ke Google Drive; foto langsung; link).
type SampleItemForm = {
  key: string; nama_produk: string; jenis: string; ukuran: string; ketebalan: string
  bahan: string; warna_cetak: string; jumlah: string; catatan: string
}
let itemSeq = 0
const newItem = (src: Partial<SampleItemForm> = {}): SampleItemForm => ({
  key: `i${++itemSeq}`, nama_produk: '', jenis: '', ukuran: '', ketebalan: '', bahan: '', warna_cetak: '', jumlah: '', catatan: '', ...src,
})

export function SampleForm({ prospect, resubmit, resubmitItems, onClose, onSaved }: {
  prospect?: PrefillProspect | null
  resubmit?: Sample
  resubmitItems?: SampleItemRow[]
  onClose: () => void
  onSaved: (message: string, id: number) => void
}) {
  const [progress, setProgress] = useState('') // unggah file besar ke Google Drive
  const [target, setTarget] = useState<{ prospect_id: number | null; customer_id: number | null }>({ prospect_id: prospect?.id ?? null, customer_id: null })
  const [items, setItems] = useState<SampleItemForm[]>(() =>
    resubmitItems?.length
      ? resubmitItems.map((r) => newItem({ nama_produk: r.nama_produk, jenis: r.jenis ?? '', ukuran: r.ukuran ?? '', ketebalan: r.ketebalan ?? '', bahan: r.bahan ?? '', warna_cetak: r.warna_cetak ?? '', jumlah: r.jumlah ?? '', catatan: r.catatan ?? '' }))
      : [newItem()],
  )
  const [values, setValues] = useState({
    tenggat: resubmit?.tenggat ?? '',
    spesifikasi: resubmit?.spesifikasi ?? '',
    special_request: resubmit?.special_request ?? '',
    catatan: '',
  })
  const [attachments, setAttachments] = useState<PendingAttachments>(emptyAttachments)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const update = (key: string, patch: Partial<SampleItemForm>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      if (!items.length) throw new Error('Tambahkan minimal satu produk sample.')
      const payload = { ...values, items: items.map(({ key: _key, ...rest }) => rest) }
      let id: number
      let message: string
      if (resubmit) {
        await api(`/api/samples/${resubmit.id}/status`, { method: 'POST', json: { ...payload, status: 'diajukan' } })
        id = resubmit.id
        message = 'Sample diajukan ulang ke PPIC dengan spek revisi.'
      } else {
        const res = await api<{ id: number; nomor: string }>('/api/samples', { method: 'POST', json: { ...payload, ...target } })
        id = res.id
        message = `Request sample ${res.nomor} terkirim ke PPIC.`
      }
      const failed = await uploadPendingAttachments(`/api/samples/${id}/attachments`, attachments, { onProgress: setProgress })
      onSaved(failed.length ? `${message} Sebagian lampiran gagal diunggah: ${failed.join(' ')}` : message, id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={resubmit ? `Ajukan ulang ${resubmit.nomor}` : 'Request sample'}
      subtitle={resubmit ? `Revisi dari customer: ${resubmit.feedback ?? '—'}` : 'Produk custom, dikirim ke Kepala Produksi / Kepala PPIC / GM untuk disetujui'}
      wide
      onClose={onClose}
      footer={<><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="submit" form="sample-form" className="pap-primary-button" disabled={saving}><Send /> {saving ? 'Mengirim...' : resubmit ? 'Ajukan ulang' : `Kirim ke PPIC (${items.length} produk)`}</button></>}
    >
      <form id="sample-form" className="pap-form-grid" onSubmit={submit}>
        {error && <div className="full"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        {!resubmit && <Field label="Untuk" full><TargetPicker prospect={prospect} onChange={setTarget} /></Field>}

        <div className="pap-field full">
          <span>Produk sample custom ({items.length})</span>
          <div className="pap-sample-items">
            {items.map((it, index) => (
              <div key={it.key} className="pap-sample-item">
                <div className="pap-sample-item-head">
                  <b>{index + 1}</b>
                  <input className="pap-input" required maxLength={255} value={it.nama_produk} onChange={(e) => update(it.key, { nama_produk: e.target.value })} placeholder="Nama produk sample" aria-label={`Nama produk ${index + 1}`} />
                  {items.length > 1 && <button type="button" className="pap-icon-button" aria-label={`Hapus produk ${index + 1}`} onClick={() => setItems((list) => list.filter((i) => i.key !== it.key))}><Trash2 /></button>}
                </div>
                <div className="pap-sample-spec-grid">
                  <input className="pap-input" list="pap-jenis-sample" maxLength={80} value={it.jenis} onChange={(e) => update(it.key, { jenis: e.target.value })} placeholder="Jenis (HD/PE/PP...)" aria-label="Jenis" />
                  <input className="pap-input" maxLength={150} value={it.ukuran} onChange={(e) => update(it.key, { ukuran: e.target.value })} placeholder="Ukuran, mis. 40 x 60 cm" aria-label="Ukuran" />
                  <input className="pap-input" maxLength={80} value={it.ketebalan} onChange={(e) => update(it.key, { ketebalan: e.target.value })} placeholder="Ketebalan, mis. 40 mikron" aria-label="Ketebalan" />
                  <input className="pap-input" maxLength={255} value={it.bahan} onChange={(e) => update(it.key, { bahan: e.target.value })} placeholder="Bahan, mis. HDPE" aria-label="Bahan" />
                  <input className="pap-input" maxLength={255} value={it.warna_cetak} onChange={(e) => update(it.key, { warna_cetak: e.target.value })} placeholder="Warna / cetak" aria-label="Warna / cetak" />
                  <input className="pap-input" maxLength={80} value={it.jumlah} onChange={(e) => update(it.key, { jumlah: e.target.value })} placeholder="Jumlah, mis. 50 pcs" aria-label="Jumlah" />
                  <input className="pap-input full" maxLength={1000} value={it.catatan} onChange={(e) => update(it.key, { catatan: e.target.value })} placeholder="Catatan / spek lain (model, seal, lubang...)" aria-label="Catatan produk" />
                </div>
              </div>
            ))}
            <button type="button" className="pap-btn pap-add-item" onClick={() => setItems((list) => [...list, newItem()])}><Plus /> Tambah produk lain</button>
          </div>
        </div>

        <Field label="Dibutuhkan tanggal"><input className="pap-input" type="date" required value={values.tenggat} onChange={set('tenggat')} /></Field>
        <span />
        <Field label="Catatan umum (opsional)" full><textarea className="pap-input" rows={2} maxLength={5000} value={values.spesifikasi} onChange={set('spesifikasi')} /></Field>
        <Field label="Special request customer (opsional)" full><textarea className="pap-input" rows={2} maxLength={5000} value={values.special_request} onChange={set('special_request')} /></Field>
        {resubmit && <Field label="Catatan untuk PPIC" full><input className="pap-input" maxLength={1000} value={values.catatan} onChange={set('catatan')} placeholder="Apa yang berubah dari sample sebelumnya" /></Field>}
        <Field label="Lampiran (opsional)" full><AttachmentInput value={attachments} onChange={setAttachments} drive /></Field>
        {progress && <p className="pap-muted full" role="status">{progress}</p>}
        <datalist id="pap-jenis-sample">{JENIS.map((j) => <option key={j} value={j} />)}</datalist>
      </form>
    </Modal>
  )
}

function SampleDetail({ id, user, onClose, onChanged }: { id: number; user: UserProfile; onClose: () => void; onChanged: (message: string) => void }) {
  const [item, setItem] = useState<Sample | null>(null)
  const [items, setItems] = useState<SampleItemRow[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [roles, setRoles] = useState<SampleRoles>({ canRequest: false, ppic: false, produksi: false })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [jadwal, setJadwal] = useState('')
  const [catatan, setCatatan] = useState('')
  const [noteFiles, setNoteFiles] = useState<PendingAttachments>(emptyAttachments)
  const [pengiriman, setPengiriman] = useState('')
  const [resubmit, setResubmit] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api<{ item: Sample; items: SampleItemRow[]; logs: Log[]; roles: SampleRoles }>(`/api/samples/${id}`)
      setItem(res.item)
      setItems(res.items)
      setLogs(res.logs)
      setRoles(res.roles)
      setJadwal(res.item.jadwal_produksi ?? res.item.tenggat ?? '')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  async function act(json: Record<string, unknown>, text: string) {
    setBusy(true)
    setError('')
    try {
      const res = await api<{ logId?: number }>(`/api/samples/${id}/status`, { method: 'POST', json })
      const failed = res.logId ? await uploadNoteAttachments('request_log', res.logId, noteFiles) : []
      setCatatan('')
      setNoteFiles(emptyAttachments())
      await load()
      onChanged(failed.length ? `${text} Sebagian lampiran gagal: ${failed.join(' ')}` : text)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!item) return <Modal title="Request sample" onClose={onClose}>{error ? <Notice>{error}</Notice> : <p className="pap-muted">Memuat...</p>}</Modal>
  const s = item.status
  const requester = !!roles.isRequester
  // Pada tahap diajukan, penyetuju memakai tombol Tolak di panel persetujuan; sales pengaju tetap bisa membatalkan
  const canCancel = !['disetujui', 'batal', 'dikirim'].includes(s) && (requester || (s !== 'diajukan' && (roles.ppic || !!roles.approve)))
  const note = <><textarea className="pap-input" rows={2} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan (opsional)" /><div className="pap-note-attach"><AttachmentInput value={noteFiles} onChange={setNoteFiles} large /></div></>

  return (
    <>
      <Modal
        title={`${item.nomor} · ${item.nama_produk}`}
        subtitle={`Untuk ${item.target_name ?? '—'} · diajukan ${item.requested_name}, ${formatDate(item.created_at, true)}`}
        wide
        onClose={onClose}
        footer={<>{canCancel && <button className="pap-btn danger" disabled={busy} onClick={async () => { const a = await askReason({ title: 'Batalkan request sample', label: 'Alasan pembatalan', confirmLabel: 'Batalkan request' }); if (a) act({ status: 'batal', catatan: a }, 'Request sample dibatalkan.') }}><Ban /> Batalkan</button>}<span className="pap-spacer" /><button className="pap-btn" onClick={onClose}>Tutup</button></>}
      >
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-detail-badges"><Badge tone={SAMPLE_TONE[s]} label={SAMPLE_LABEL[s]} />{item.revisi_ke > 0 && <span className="pap-status warning">Revisi ke-{item.revisi_ke}</span>}{Number(item.produksi_ulang ?? 0) > 0 && <span className="pap-status danger">Produksi ulang {item.produksi_ulang}x</span>}</div>
        {s !== 'batal' && <Track flow={SAMPLE_FLOW} labels={SAMPLE_LABEL} status={s === 'revisi' ? 'dikirim' : s} />}

        {/* Panel tindakan sesuai peran & tahap */}
        {s === 'diajukan' && roles.approve && (
          <div className="pap-inline-panel">
            <strong>Persetujuan: setujui &amp; jadwalkan produksi sample</strong>
            <div className="pap-activity-row two"><label className="pap-activity-date"><span>Tanggal produksi</span><input className="pap-input" type="date" value={jadwal} onChange={(e) => setJadwal(e.target.value)} /></label>{note}</div>
            <div className="pap-inline-actions pap-wrap">
              <button className="pap-btn danger" disabled={busy} onClick={async () => { const a = await askReason({ title: 'Tolak pengajuan sample', label: 'Alasan menolak', placeholder: 'Mis. spek belum lengkap, mesin penuh, bahan tidak tersedia', confirmLabel: 'Tolak pengajuan' }); if (a) act({ status: 'batal', catatan: `Ditolak: ${a}` }, 'Pengajuan sample ditolak, sales diberi tahu.') }}><Ban /> Tolak</button>
              <span className="pap-spacer" />
              <button className="pap-primary-button" disabled={busy || !jadwal} onClick={() => act({ status: 'dijadwalkan', jadwal_produksi: jadwal, catatan }, 'Sample disetujui & dijadwalkan, PPIC dan Produksi diberi tahu.')}><CheckCircle2 /> Setujui &amp; jadwalkan</button>
            </div>
          </div>
        )}
        {s === 'diajukan' && !roles.approve && <p className="pap-muted">Menunggu persetujuan Kepala Produksi, Kepala PPIC, atau General Manager.</p>}
        {s === 'dijadwalkan' && (roles.produksi || roles.ppic) && (
          <div className="pap-inline-panel">
            <strong>{roles.produksi ? 'Produksi' : 'PPIC'}: sample dijadwalkan {formatDate(item.jadwal_produksi)}</strong>
            {note}
            <div className="pap-inline-actions pap-wrap">
              {(roles.ppic || roles.approve) && <button className="pap-btn" disabled={busy || !jadwal} onClick={() => act({ status: 'dijadwalkan', jadwal_produksi: jadwal, catatan: catatan || 'Jadwal diubah' }, 'Jadwal produksi diubah.')}>Ubah jadwal ke</button>}
              {(roles.ppic || roles.approve) && <input className="pap-input pap-date-inline" type="date" value={jadwal} onChange={(e) => setJadwal(e.target.value)} />}
              <span className="pap-spacer" />
              <button className="pap-primary-button" disabled={busy} onClick={() => act({ status: 'diproduksi', catatan }, 'Produksi sample dimulai.')}><Hammer /> Mulai produksi</button>
            </div>
          </div>
        )}
        {s === 'diproduksi' && (roles.produksi || roles.ppic) && (
          <div className="pap-inline-panel">
            <strong>Produksi: sample sedang dibuat</strong>
            {note}
            <div className="pap-inline-actions"><button className="pap-primary-button" disabled={busy} onClick={() => act({ status: 'selesai', catatan }, 'Sample selesai diproduksi, sales diberi tahu.')}><CheckCircle2 /> Selesai produksi</button></div>
          </div>
        )}
        {s === 'selesai' && roles.review && (
          <div className="pap-inline-panel">
            <strong>Review Marketing: cek hasil sample sebelum dikirim ke customer</strong>
            <p className="pap-muted">Bila hasilnya bagus, loloskan lalu kirim. Bila jelek (warna, ukuran, cetakan, kerapian), minta produksi ulang: sample kembali dijadwalkan dan PPIC &amp; Produksi diberi tahu.</p>
            <textarea className="pap-input" rows={2} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan review. Wajib diisi bila produksi ulang: bagian hasil yang jelek." />
            <div className="pap-note-attach"><AttachmentInput value={noteFiles} onChange={setNoteFiles} large /></div>
            <div className="pap-inline-actions pap-wrap">
              <button className="pap-btn danger" disabled={busy || !catatan.trim() || !jadwal} onClick={() => act({ status: 'dijadwalkan', jadwal_produksi: jadwal, catatan }, 'Produksi ulang dijadwalkan, PPIC & Produksi diberi tahu.')}><RotateCcw /> Produksi ulang</button>
              <label className="pap-activity-date pap-inline-date"><span>Tanggal produksi ulang</span><input className="pap-input pap-date-inline" type="date" value={jadwal} onChange={(e) => setJadwal(e.target.value)} /></label>
              <span className="pap-spacer" />
              <button className="pap-primary-button" disabled={busy} onClick={() => act({ status: 'lolos_review', catatan }, 'Sample lolos review Marketing, siap dikirim.')}><CheckCircle2 /> Lolos review</button>
            </div>
          </div>
        )}
        {s === 'selesai' && !roles.review && <p className="pap-muted">Sample selesai diproduksi; menunggu review hasil oleh Marketing sebelum dikirim ke customer.</p>}
        {s === 'lolos_review' && (requester || roles.ppic) && (
          <div className="pap-inline-panel">
            <strong>Kirim sample ke customer</strong>
            <input className="pap-input" maxLength={255} value={pengiriman} onChange={(e) => setPengiriman(e.target.value)} placeholder="Diantar sales / nama kurir + nomor resi" />
            {note}
            <div className="pap-inline-actions"><button className="pap-primary-button" disabled={busy || !pengiriman.trim()} onClick={() => act({ status: 'dikirim', pengiriman, catatan }, 'Sample ditandai dikirim.')}><Truck /> Tandai dikirim</button></div>
          </div>
        )}
        {s === 'dikirim' && requester && (
          <div className="pap-inline-panel">
            <strong>Tanggapan customer atas sample</strong>
            <textarea className="pap-input" rows={3} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Tanggapan customer. Wajib diisi bila minta revisi: bagian spek apa yang diubah." />
            <div className="pap-note-attach"><AttachmentInput value={noteFiles} onChange={setNoteFiles} large /></div>
            <div className="pap-inline-actions pap-wrap">
              <button className="pap-btn danger" disabled={busy || !catatan.trim()} onClick={() => act({ status: 'revisi', catatan }, 'Revisi spek dicatat, PPIC & Produksi diberi tahu.')}><RotateCcw /> Minta revisi spek</button>
              <span className="pap-spacer" />
              <button className="pap-primary-button" disabled={busy} onClick={() => act({ status: 'disetujui', catatan }, 'Sample disetujui customer.')}><CheckCircle2 /> Customer setuju</button>
            </div>
          </div>
        )}
        {s === 'revisi' && requester && (
          <div className="pap-inline-panel">
            <strong>Customer minta revisi spek</strong>
            <p className="pap-prewrap">{item.feedback}</p>
            <div className="pap-inline-actions"><button className="pap-primary-button" onClick={() => setResubmit(true)}><Send /> Ubah spek & ajukan ulang</button></div>
          </div>
        )}

        <section className="pap-detail-section pap-sample-table">
          <h3>Produk sample ({items.length})</h3>
          <div className="pap-table-wrap">
            <table>
              <thead><tr><th>#</th><th>Produk</th><th>Jenis</th><th>Ukuran</th><th>Ketebalan</th><th>Bahan</th><th>Warna / cetak</th><th>Jumlah</th></tr></thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={it.id}>
                    <td>{i + 1}</td>
                    <td><div className="pap-cell-title">{it.nama_produk}</div>{it.product_name && <div className="pap-cell-sub">Data Produk: {it.product_name}</div>}{it.catatan && <div className="pap-cell-sub pap-prewrap">{it.catatan}</div>}</td>
                    <td>{it.jenis ?? '—'}</td><td>{it.ukuran ?? '—'}</td><td>{it.ketebalan ?? '—'}</td><td>{it.bahan ?? '—'}</td><td>{it.warna_cetak ?? '—'}</td><td>{it.jumlah ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <dl className="pap-detail-grid">
          <div><dt>Dibutuhkan</dt><dd>{formatDate(item.tenggat)}</dd></div>
          <div><dt>Jadwal produksi</dt><dd>{formatDate(item.jadwal_produksi)}</dd></div>
          {item.pengiriman && <div><dt>Pengiriman</dt><dd>{item.pengiriman}</dd></div>}
          {item.spesifikasi && <div className="full"><dt>Catatan umum</dt><dd className="pap-prewrap">{item.spesifikasi}</dd></div>}
          {item.special_request && <div className="full"><dt>Special request</dt><dd className="pap-prewrap">{item.special_request}</dd></div>}
          {item.feedback && s !== 'revisi' && <div className="full"><dt>Tanggapan customer</dt><dd className="pap-prewrap">{item.feedback}</dd></div>}
        </dl>
        <AttachmentPanel drive title="Lampiran sample" basePath={`/api/samples/${item.id}/attachments`} fileBase="/api/samples/attachments" canAdd={item.status !== 'batal'} currentUserId={user.id} isAdmin={user.role.isAdmin} />
        <Timeline logs={logs} labels={SAMPLE_LABEL} user={user} onChanged={load} />
      </Modal>
      {resubmit && <SampleForm resubmit={item} resubmitItems={items} onClose={() => setResubmit(false)} onSaved={(text) => { setResubmit(false); load(); onChanged(text) }} />}
    </>
  )
}

// ================================================================
// REQUEST DESAIN
// ================================================================
type Design = {
  id: number; nomor: string; prospect_id: number | null; customer_id: number | null; product_id: number | null
  judul: string; jenis: string | null; ukuran: string | null; warna_cetak: string | null; brief: string; deadline: string | null
  status: DesignStatus; designer_id: number | null; revisi_ke: number; feedback: string | null; final_file_id: number | null
  requested_by: number; requested_name: string; designer_name: string | null; target_name: string | null; customer_no: string | null
  product_name: string | null; design_count: number; created_at: string; updated_at?: string; can_delete?: boolean; kategori: 'klise' | 'konten'; jenis_konten: string | null
}
type DesignFile = { id: number; kind: 'referensi' | 'desain'; versi: number; name: string; mime: string; url?: string | null; size: number; created_at: string; uploaded_by_name: string }
type DesignRoles = { canRequest: boolean; designer: boolean; canAccept?: boolean; isRequester?: boolean; isDesignerOf?: boolean; canDelete?: boolean; canEdit?: boolean }

export function DesignPage({ user, focusId }: { user: UserProfile; focusId?: number | null }) {
  const [items, setItems] = useState<Design[]>([])
  const [counts, setCounts] = useState({ todo: 0, aktif: 0 })
  const [summary, setSummary] = useState<Partial<Record<DesignStatus, number>>>({})
  const [roles, setRoles] = useState<DesignRoles>({ canRequest: false, designer: false })
  const [status, setStatus] = useState('aktif')
  const [kategori, setKategori] = useState('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [form, setForm] = useState(false)
  useQuickAction('request-desain', () => setForm(true))
  const [detailId, setDetailId] = useState<number | null>(focusId ?? null)
  const statusInit = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ status })
      if (q.trim()) params.set('q', q.trim())
      if (kategori) params.set('kategori', kategori)
      const res = await api<{ items: Design[]; counts: typeof counts; summary: typeof summary; roles: DesignRoles }>(`/api/designs?${params}`)
      setItems(res.items)
      setCounts(res.counts)
      setSummary(res.summary)
      setRoles(res.roles)
      if (!statusInit.current) {
        statusInit.current = true
        if (res.counts.todo && status === 'aktif') setStatus('todo')
      }
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [status, q, kategori])
  useEffect(() => {
    const timer = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])
  const flash = (text: string) => { setMessage(text); setTimeout(() => setMessage(''), 5000); load() }

  const paged = usePaged(items, items.length)
  async function removeDesign(d: Design) {
    if (!(await confirmDialog(`Hapus request desain ${d.nomor} · ${d.judul}? File desain & riwayatnya ikut dihapus (masuk Data Terhapus, bisa dipulihkan admin).`))) return
    try {
      await api(`/api/designs/${d.id}`, { method: 'DELETE' })
      if (detailId === d.id) setDetailId(null)
      flash(`Request desain ${d.nomor} dihapus.`)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <div className="pap-page-heading">
        <div>
          <p className="pap-eyebrow">MARKETING · DIGITAL MARKETING</p>
          <h1>Request Desain</h1>
          <span>Klise cetakan (desain final masuk Data Produk) dan konten lainnya untuk Marketing Digital (masuk Bank Konten). Tim Digital Marketing mengunggah desain per versi sampai disetujui.</span>
        </div>
        {roles.canRequest && <button className="pap-primary-button" onClick={() => setForm(true)}><Plus /> Request desain</button>}
      </div>
      {message && <Notice kind="success" onClose={() => setMessage('')}>{message}</Notice>}
      <RequestFilters
        status={status} setStatus={setStatus} q={q} setQ={setQ} counts={counts} summary={summary}
        labels={DESIGN_LABEL} order={[...DESIGN_FLOW, 'revisi', 'batal']} placeholder="Cari nomor, judul, prospek/customer..."
      />
      <div className="pap-segmented pap-page-tabs" role="tablist" aria-label="Kategori desain">
        <button className={kategori === '' ? 'active' : ''} onClick={() => setKategori('')}>Semua</button>
        <button className={kategori === 'klise' ? 'active' : ''} onClick={() => setKategori('klise')}>Klise cetakan</button>
        <button className={kategori === 'konten' ? 'active' : ''} onClick={() => setKategori('konten')}>Konten Lainnya</button>
      </div>
      <div className="pap-table-card">
        {error && <div className="pap-card-notice"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        <div className="pap-table-wrap">
          <table className="pap-design-table">
            <thead><tr><th>Nomor</th><th>Desain</th><th>Untuk</th><th>Sales</th><th className="pap-dsn-desainer">Desainer</th><th>Deadline</th><th>Status</th><th className="pap-actions-col">Aksi</th></tr></thead>
            <tbody>
              {paged.items.map((d) => (
                <tr key={d.id} className="pap-row-link" onClick={() => setDetailId(d.id)}>
                  <td><div className="pap-cell-title">{d.nomor}</div>{d.revisi_ke > 0 && <div className="pap-cell-sub">Revisi {d.revisi_ke}</div>}</td>
                  <td className="pap-dsn-judul"><div className="pap-cell-title">{d.judul}<FreshBadge item={d} /> <span className={`pap-chip ${d.kategori === 'konten' ? 'konten' : ''}`}>{d.kategori === 'konten' ? `Konten ${d.jenis_konten ?? ''}` : 'Klise'}</span></div><div className="pap-cell-sub">{[d.jenis, d.ukuran, d.design_count ? `${d.design_count} file desain` : null].filter(Boolean).join(' · ')}</div><div className="pap-cell-sub pap-dsn-desainer-sub">Desainer: {d.designer_name ?? 'belum diambil'}</div></td>
                  <td className="pap-dsn-untuk">{d.target_name ?? (d.kategori === 'konten' ? 'Marketing Digital' : '—')}</td>
                  <td>{d.requested_name}<div className="pap-cell-sub">{formatDate(d.created_at)}</div></td>
                  <td className="pap-dsn-desainer">{d.designer_name ?? <span className="pap-muted">Belum diambil</span>}</td>
                  <td className={d.deadline && d.deadline < new Date().toISOString().slice(0, 10) && !['disetujui', 'batal'].includes(d.status) ? 'pap-followup overdue' : ''}>{formatDate(d.deadline)}</td>
                  <td><Badge tone={DESIGN_TONE[d.status]} label={DESIGN_LABEL[d.status]} /></td>
                  <td className="pap-actions-cell"><RowActions label={`${d.nomor} ${d.judul}`} onView={() => setDetailId(d.id)} onDelete={d.can_delete ? () => removeDesign(d) : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && !items.length && <div className="pap-empty">{status === 'todo' ? 'Tidak ada desain yang menunggu tindakan Anda.' : 'Belum ada request desain.'}</div>}
          {loading && !items.length && <div className="pap-empty">Memuat...</div>}
        </div>
        <Pager {...paged.pager} noun="request desain" />
      </div>
      {form && <DesignForm onClose={() => setForm(false)} onSaved={(text, id) => { setForm(false); flash(text); setDetailId(id) }} />}
      {detailId && <DesignDetail id={detailId} user={user} onClose={() => setDetailId(null)} onChanged={flash} onDeleted={(text) => { setDetailId(null); flash(text) }} />}
    </>
  )
}

// File desain & referensi: semua format (PDF, gambar, AI, CDR, PSD, ZIP, dll.), maks 4 MB; file lebih besar ditempel sebagai link.
const DESIGN_FILE_ACCEPT = ''
const DESIGN_FILE_MAX = 4 * 1024 * 1024
const MAX_REF_FILES = 20
export function checkDesignFiles(files: File[]) {
  const problems = files.flatMap((f) => {
    // Gambar besar dikompres otomatis ke 2 MB saat diunggah
    if (f.size > DESIGN_FILE_MAX && !isCompressibleImage(f)) return [`${f.name} (${formatSize(f.size)}, maks 4 MB)`]
    return []
  })
  return problems.length ? `File ditolak: ${problems.join(', ')}. Maks 4 MB per file; untuk file besar tempel sebagai link (Google Drive, Canva, dll.).` : ''
}

async function uploadDesignLink(designId: number, kind: 'referensi' | 'desain', url: string) {
  const form = new FormData()
  form.append('kind', kind)
  form.append('url', url)
  await api(`/api/designs/${designId}/files`, { method: 'POST', body: form })
}

async function uploadDesignFile(designId: number, kind: 'referensi' | 'desain', file: File) {
  const form = new FormData()
  form.append('kind', kind)
  form.append('file', await compressImage(file))
  await api(`/api/designs/${designId}/files`, { method: 'POST', body: form })
}

export type DesignPreset = { judul: string; brief: string; deadline?: string; jenis_konten?: string; content_plan_id?: number }

// edit: ubah isi request yang sudah ada (judul, brief, deadline, ukuran/jenis konten); file & link referensi tetap di detail
export function DesignForm({ prospect, preset, edit, onClose, onSaved }: { prospect?: PrefillProspect | null; preset?: DesignPreset; edit?: Design; onClose: () => void; onSaved: (message: string, id: number) => void }) {
  // Klise cetakan (prospek/customer, hasil ke Data Produk) atau konten digital (Marketing Digital, hasil ke bank konten)
  const [kategori, setKategori] = useState<'klise' | 'konten'>(edit ? edit.kategori : preset ? 'konten' : 'klise')
  const [jenisKonten, setJenisKonten] = useState(edit?.jenis_konten ?? preset?.jenis_konten ?? 'gambar')
  const [target, setTarget] = useState<{ prospect_id: number | null; customer_id: number | null }>({ prospect_id: prospect?.id ?? null, customer_id: null })
  const [product, setProduct] = useState<ProductRef | null>(null)
  const [values, setValues] = useState(edit
    ? { judul: edit.judul, ukuran: edit.ukuran ?? '', deadline: edit.deadline ? String(edit.deadline).slice(0, 10) : '', brief: edit.brief }
    : { judul: preset?.judul ?? prospect?.kebutuhan?.split(';')[0]?.trim() ?? '', ukuran: '', deadline: preset?.deadline ?? '', brief: preset?.brief ?? '' })
  const [files, setFiles] = useState<File[]>([])
  const fileInput = useRef<HTMLInputElement | null>(null)
  const [links, setLinks] = useState<string[]>([])
  const [linkDraft, setLinkDraft] = useState('')
  // File referensi bisa ditambah berkali-kali (pilihan baru menambah, bukan mengganti); file > 4 MB ditolak satu per satu
  function addFiles(list: FileList | null) {
    const picked = [...(list ?? [])]
    const rejected = checkDesignFiles(picked)
    const ok = picked.filter((f) => !checkDesignFiles([f]))
    setError(rejected)
    setFiles((prev) => [...prev, ...ok.filter((f) => !prev.some((p) => p.name === f.name && p.size === f.size))].slice(0, MAX_REF_FILES))
  }
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }))
  const konten = kategori === 'konten'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      if (edit) {
        const res = await api<{ changed: string[] }>(`/api/designs/${edit.id}`, { method: 'PATCH', json: { ...values, jenis_konten: jenisKonten } })
        onSaved(res.changed.length ? `Request desain ${edit.nomor} diperbarui (${res.changed.join(', ')}).` : 'Tidak ada perubahan.', edit.id)
        return
      }
      const invalid = checkDesignFiles(files)
      if (invalid) throw new Error(invalid)
      const payload = konten
        ? { ...values, kategori, jenis_konten: jenisKonten, content_plan_id: preset?.content_plan_id ?? null }
        : { judul: values.judul, deadline: values.deadline, brief: values.brief, ...target, kategori, product_id: product?.id ?? null }
      const res = await api<{ id: number; nomor: string }>('/api/designs', { method: 'POST', json: payload })
      const failed: string[] = []
      for (const file of files) await uploadDesignFile(res.id, 'referensi', file).catch((err: Error) => failed.push(err.message))
      for (const url of [...links, ...(linkDraft.trim() ? [linkDraft.trim()] : [])]) await uploadDesignLink(res.id, 'referensi', url).catch((err: Error) => failed.push(err.message))
      onSaved(`Request desain ${res.nomor} terkirim ke Lead Digital Marketing.${failed.length ? ` Sebagian referensi gagal diunggah: ${failed.join('; ')}` : ''}`, res.id)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      title={edit ? `Ubah request ${edit.nomor}` : konten ? 'Request konten lainnya' : 'Request desain klise'}
      subtitle={konten ? 'Gambar / video untuk sosial media, iklan, atau blasting — dikerjakan tim Digital Marketing' : 'Brief dikirim ke tim Digital Marketing'}
      wide
      onClose={onClose}
      footer={<><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="submit" form="design-form" className="pap-primary-button" disabled={saving}>{edit ? (saving ? 'Menyimpan...' : 'Simpan perubahan') : <><Send /> {saving ? 'Mengirim...' : 'Kirim ke Digital Marketing'}</>}</button></>}
    >
      <form id="design-form" className="pap-form-grid" onSubmit={submit}>
        {error && <div className="full"><Notice onClose={() => setError('')}>{error}</Notice></div>}
        {!prospect && !preset && !edit && (
          <div className="pap-field full">
            <span>Kategori</span>
            <div className="pap-segmented">
              <button type="button" className={!konten ? 'active' : ''} onClick={() => setKategori('klise')}>Klise cetakan (order)</button>
              <button type="button" className={konten ? 'active' : ''} onClick={() => setKategori('konten')}>Konten Lainnya</button>
            </div>
          </div>
        )}
        {!konten && !edit && <Field label="Untuk" full><TargetPicker prospect={prospect} onChange={setTarget} /></Field>}
        {!konten && edit && <Field label="Untuk" full><input className="pap-input" disabled value={edit.target_name ?? '—'} /></Field>}
        {!konten && !edit && (
          <Field label="Produk yang sudah ada" full hint="Pilih bila ini revisi desain produk lama; desain final akan ditambahkan ke produk tersebut. Kosongkan untuk produk baru.">
            <ProductRefSelect value={product} onChange={(p) => { setProduct(p); if (p) setValues((v) => ({ ...v, judul: p.nama })) }} />
          </Field>
        )}
        <Field label={konten ? 'Judul konten' : 'Nama produk / desain'} full><input className="pap-input" required maxLength={255} value={values.judul} onChange={set('judul')} placeholder={konten ? 'Contoh: Promo kantong laundry custom Oktober' : 'Contoh: Kantong laundry Bersih Jaya 40x60'} /></Field>
        {konten && (
          <Field label="Jenis konten">
            <select className="pap-select" value={jenisKonten} onChange={(e) => setJenisKonten(e.target.value)}>
              <option value="gambar">Gambar / feed</option><option value="carousel">Carousel</option><option value="video">Video / reels</option><option value="lainnya">Lainnya</option>
            </select>
          </Field>
        )}
        {konten && <Field label="Ukuran / format"><input className="pap-input" maxLength={150} value={values.ukuran} onChange={set('ukuran')} placeholder="Contoh: 1080x1350 (4:5), video 9:16 30 detik" /></Field>}
        <Field label="Deadline"><input className="pap-input" type="date" value={values.deadline} onChange={set('deadline')} /></Field>
        <Field label={konten ? 'Brief konten' : 'Brief desain'} full><textarea className="pap-input" rows={4} required maxLength={10000} value={values.brief} onChange={set('brief')} placeholder={konten ? 'Pesan utama, teks/caption di gambar, CTA (nomor WA), gaya visual, referensi akun yang disukai...' : 'Isi teks (nama usaha, alamat, nomor WA), logo, posisi, gaya, warna dominan, contoh yang disukai customer...'} /></Field>
        {!edit && <><Field label="File referensi (opsional)" full hint={`Bisa lebih dari satu (maks ${MAX_REF_FILES}): pilih beberapa sekaligus atau tambah lagi. Logo, foto produk, contoh, sketsa — semua format (PDF, gambar, AI, CDR, PSD, ZIP, dll.). Gambar > 2 MB dikompres otomatis; file lain maks 4 MB.`}>
          <div className="pap-design-links">
            {files.map((f, i) => <span key={`${f.name}-${f.size}`} className="pap-chip"><Paperclip className="pap-inline-icon" /> {f.name} <small className="pap-muted">{formatSize(f.size)}</small><button type="button" aria-label={`Hapus ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button></span>)}
            <input ref={fileInput} type="file" multiple hidden accept={DESIGN_FILE_ACCEPT} onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            <div className="pap-design-link-row">
              <button type="button" className="pap-btn" disabled={files.length >= MAX_REF_FILES} onClick={() => fileInput.current?.click()}><Upload /> {files.length ? 'Tambah file lagi' : 'Pilih file'}</button>
              <span className="pap-muted pap-ref-count">{files.length ? `${files.length} file dipilih` : 'Belum ada file'}</span>
            </div>
          </div>
        </Field>
        <Field label="Link referensi (opsional)" full hint="Google Drive, Canva, Dropbox, contoh di Instagram, dll. Bisa lebih dari satu.">
          <div className="pap-design-links">
            {links.map((l, i) => <span key={l} className="pap-chip"><Link2 className="pap-inline-icon" /> {l.replace(/^https?:\/\//, '').slice(0, 48)}<button type="button" aria-label="Hapus link" onClick={() => setLinks(links.filter((_, j) => j !== i))}>×</button></span>)}
            <div className="pap-design-link-row">
              <input className="pap-input" type="url" inputMode="url" value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} placeholder="https://drive.google.com/..." onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (/^https?:\/\/\S+$/.test(linkDraft.trim())) { setLinks([...links, linkDraft.trim()]); setLinkDraft('') } } }} />
              <button type="button" className="pap-btn" disabled={!/^https?:\/\/\S+$/.test(linkDraft.trim())} onClick={() => { setLinks([...links, linkDraft.trim()]); setLinkDraft('') }}><Plus /> Tambah link</button>
            </div>
          </div>
        </Field></>}
        {edit && <p className="full pap-muted">File & link referensi ditambahkan di detail request.</p>}
      </form>
    </Modal>
  )
}

function DesignDetail({ id, user, onClose, onChanged, onDeleted }: { id: number; user: UserProfile; onClose: () => void; onChanged: (message: string) => void; onDeleted?: (message: string) => void }) {
  const [item, setItem] = useState<Design | null>(null)
  const [files, setFiles] = useState<DesignFile[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [roles, setRoles] = useState<DesignRoles>({ canRequest: false, designer: false })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [catatan, setCatatan] = useState('')
  const [noteFiles, setNoteFiles] = useState<PendingAttachments>(emptyAttachments)
  const [finalId, setFinalId] = useState<number | null>(null)
  const designInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const refInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const res = await api<{ item: Design; files: DesignFile[]; logs: Log[]; roles: DesignRoles }>(`/api/designs/${id}`)
      setItem(res.item)
      setFiles(res.files)
      setLogs(res.logs)
      setRoles(res.roles)
      const latest = res.files.find((f) => f.kind === 'desain')
      setFinalId(latest?.id ?? null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => { load() }, [load])

  async function act(json: Record<string, unknown>, text: string) {
    setBusy(true)
    setError('')
    try {
      const res = await api<{ logId?: number }>(`/api/designs/${id}/status`, { method: 'POST', json })
      const failed = res.logId ? await uploadNoteAttachments('request_log', res.logId, noteFiles) : []
      setCatatan('')
      setNoteFiles(emptyAttachments())
      await load()
      onChanged(failed.length ? `${text} Sebagian lampiran gagal: ${failed.join(' ')}` : text)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function addLink(kind: 'referensi' | 'desain') {
    const url = (await askReason({ title: kind === 'desain' ? 'Tempel link hasil desain' : 'Tempel link referensi', label: 'Link (https://...)', placeholder: 'https://drive.google.com/...', confirmLabel: 'Tambah link', danger: false }))?.trim()
    if (!url) return
    setBusy(true)
    setError('')
    try {
      await uploadDesignLink(id, kind, url)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function upload(kind: 'referensi' | 'desain', list: FileList | null) {
    if (!list?.length) return
    const invalid = checkDesignFiles([...list])
    if (invalid) return setError(invalid)
    setBusy(true)
    setError('')
    try {
      for (const file of list) await uploadDesignFile(id, kind, file)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function removeFile(f: DesignFile) {
    if (!(await confirmDialog(`Hapus file ${f.name}?`))) return
    try {
      await api(`/api/designs/files/${f.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!item) return <Modal title="Request desain" onClose={onClose}>{error ? <Notice>{error}</Notice> : <p className="pap-muted">Memuat...</p>}</Modal>
  const s = item.status
  const currentVersi = item.revisi_ke + 1
  const designs = files.filter((f) => f.kind === 'desain')
  const refs = files.filter((f) => f.kind === 'referensi')
  const versions = [...new Set(designs.map((f) => f.versi))]
  const latestVersi = versions[0]
  const open = !['disetujui', 'batal'].includes(s)
  const lampiranCount = pendingCount(noteFiles)

  const fileRow = (f: DesignFile, selectable = false) => (
    <li key={f.id} className={item.final_file_id === f.id ? 'final' : ''}>
      {selectable && !f.url ? <input type="radio" name="final" checked={finalId === f.id} onChange={() => setFinalId(f.id)} aria-label={`Pilih ${f.name} sebagai final`} /> : f.url ? <Link2 /> : <FileText />}
      {f.mime.startsWith('image/') && <a href={`/api/designs/files/${f.id}`} target="_blank" rel="noreferrer"><img className="pap-file-thumb" src={`/api/designs/files/${f.id}`} alt="" /></a>}
      <div>
        <a href={`/api/designs/files/${f.id}`} target="_blank" rel="noreferrer">{f.name}</a>
        <span>{f.url ? 'Link' : formatSize(f.size)} · {f.uploaded_by_name} · {formatDate(f.created_at, true)}{item.final_file_id === f.id ? ' · DESAIN FINAL' : ''}</span>
      </div>
      {!f.url && <a className="pap-icon-button" href={`/api/designs/files/${f.id}?download=1`} aria-label={`Unduh ${f.name}`}><Download /></a>}
      {open && <button className="pap-icon-button" onClick={() => removeFile(f)} aria-label={`Hapus ${f.name}`}><Trash2 /></button>}
    </li>
  )

  return (
    <Modal
      title={`${item.nomor} · ${item.judul}`}
      subtitle={`Untuk ${item.target_name ?? '—'} · diajukan ${item.requested_name}, ${formatDate(item.created_at, true)}`}
      wide
      onClose={onClose}
      footer={<>{open && (roles.isRequester || roles.isDesignerOf) && <button className="pap-btn danger" disabled={busy} onClick={async () => { const a = await askReason({ title: 'Batalkan request desain', label: 'Alasan pembatalan', confirmLabel: 'Batalkan request' }); if (a) act({ status: 'batal', catatan: a }, 'Request desain dibatalkan.') }}><Ban /> Batalkan</button>}{roles.canDelete && onDeleted && item && <button className="pap-btn danger" disabled={busy} onClick={async () => { if (!(await confirmDialog(`Hapus request desain ${item.nomor}? File desain & riwayatnya ikut dihapus (masuk Data Terhapus).`))) return; try { await api(`/api/designs/${item.id}`, { method: 'DELETE' }); onDeleted(`Request desain ${item.nomor} dihapus.`) } catch (e) { setError((e as Error).message) } }}><Trash2 /> Hapus</button>}{roles.canEdit && item && <button className="pap-btn" disabled={busy} onClick={() => setEditing(true)}><Pencil /> Ubah request</button>}<span className="pap-spacer" /><button className="pap-btn" onClick={onClose}>Tutup</button></>}
    >
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-detail-badges"><Badge tone={DESIGN_TONE[s]} label={DESIGN_LABEL[s]} />{item.revisi_ke > 0 && <span className="pap-status warning">Revisi ke-{item.revisi_ke}</span>}{item.designer_name && <span className="pap-status neutral">Desainer: {item.designer_name}</span>}</div>
      {s !== 'batal' && <Track flow={DESIGN_FLOW} labels={DESIGN_LABEL} status={s === 'revisi' ? 'dikerjakan' : s} />}

      {s === 'diajukan' && roles.canAccept && (
        <div className="pap-inline-panel">
          <strong>Lead Digital Marketing: terima atau tolak request ini</strong>
          <p className="pap-muted">Setelah diterima (status menjadi Dikerjakan), staff Digital Marketing langsung bisa mengunggah dan mengirim desain. Bila tidak sesuai, tolak dengan alasan.</p>
          <textarea className="pap-input" rows={2} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan untuk tim Digital Marketing (opsional)" />
          <div className="pap-inline-actions pap-wrap">
            <button className="pap-btn danger" disabled={busy} onClick={async () => { const a = await askReason({ title: 'Tolak request desain', label: 'Alasan penolakan', confirmLabel: 'Tolak request' }); if (a) act({ status: 'batal', catatan: `Ditolak: ${a}` }, 'Request desain ditolak, pengaju diberi tahu.') }}><Ban /> Tolak</button>
            <span className="pap-spacer" />
            <button className="pap-primary-button" disabled={busy} onClick={() => act({ status: 'dikerjakan', catatan }, 'Request desain diterima dan diteruskan ke tim Digital Marketing.')}><CheckCircle2 /> Terima request</button>
          </div>
        </div>
      )}
      {s === 'diajukan' && !roles.canAccept && <p className="pap-muted">Menunggu diterima Lead Digital Marketing.</p>}
      {(s === 'dikerjakan' || s === 'revisi') && roles.isDesignerOf && (
        <div className="pap-inline-panel">
          <strong>Unggah desain versi {currentVersi}{s === 'revisi' ? ' (revisi)' : ''}</strong>
          {s === 'revisi' && item.feedback && <p className="pap-prewrap">Revisi dari customer: {item.feedback}</p>}
          <input ref={designInput} type="file" multiple hidden accept={DESIGN_FILE_ACCEPT} onChange={(e) => { upload('desain', e.target.files); e.target.value = '' }} />
          <p className="pap-muted">Kirim hasil desain lewat file, atau cukup lewat link (mis. Google Drive/Canva). Catatan opsional.</p>
          <textarea className="pap-input" rows={2} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan untuk sales (opsional)" />
          <div className="pap-note-attach"><AttachmentInput value={noteFiles} onChange={setNoteFiles} /></div>
          <div className="pap-inline-actions pap-wrap">
            <button className="pap-btn" disabled={busy} onClick={() => designInput.current?.click()}><Upload /> Unggah file desain</button>
            <button className="pap-btn" disabled={busy} onClick={() => addLink('desain')}><Link2 /> Tempel link desain</button>
            <span className="pap-spacer" />
            <button className="pap-primary-button" disabled={busy || (latestVersi !== currentVersi && !lampiranCount)} title={latestVersi !== currentVersi && !lampiranCount ? 'Unggah file desain atau tambahkan link hasil desain' : undefined} onClick={() => act({ status: 'review', catatan, lampiran: lampiranCount }, 'Desain dikirim ke sales untuk review customer.')}><Send /> Kirim untuk review</button>
          </div>
        </div>
      )}
      {s === 'review' && roles.isRequester && (
        <div className="pap-inline-panel">
          <strong>Tanggapan customer atas desain versi {latestVersi}</strong>
          <p className="pap-muted">{item.kategori === 'konten' ? 'Pilih file final bila konten disetujui; otomatis masuk Bank Konten dan rencana konten menjadi Siap tayang.' : 'Pilih file final di daftar desain di bawah bila customer setuju. Desain final otomatis masuk ke Data Produk.'}</p>
          <textarea className="pap-input" rows={3} maxLength={5000} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Tanggapan customer. Wajib diisi bila minta revisi." />
          <div className="pap-note-attach"><AttachmentInput value={noteFiles} onChange={setNoteFiles} /></div>
          <div className="pap-inline-actions pap-wrap">
            <button className="pap-btn danger" disabled={busy || !catatan.trim()} onClick={() => act({ status: 'revisi', catatan }, 'Revisi dikirim ke tim Digital Marketing.')}><RotateCcw /> Minta revisi</button>
            <span className="pap-spacer" />
            <button className="pap-primary-button" disabled={busy || (designs.length > 0 && !finalId)} onClick={() => act({ status: 'disetujui', catatan, file_id: finalId }, item.kategori === 'konten' ? 'Konten disetujui dan masuk Bank Konten.' : 'Desain disetujui dan masuk ke Data Produk.')}><CheckCircle2 /> {item.kategori === 'konten' ? 'Setujui konten' : 'Customer setuju'}</button>
          </div>
        </div>
      )}
      {s === 'disetujui' && (item.kategori === 'konten'
        ? <Notice kind="success">Konten final tersimpan di Bank Konten (menu Kalender Konten).</Notice>
        : <Notice kind="success">Desain final sudah masuk ke Data Produk{item.product_name ? `: ${item.product_name}` : ''}.{item.customer_id ? '' : ' Produk akan terhubung ke customer saat prospek dijadikan customer.'}</Notice>)}
      {s === 'disetujui' && roles.isRequester && (
        <div className="pap-inline-actions pap-wrap">
          <span className="pap-muted">Salah klik atau customer berubah pikiran?</span>
          <button className="pap-btn" disabled={busy} onClick={async () => {
            const a = await askReason({
              title: 'Kembalikan ke Review customer',
              label: 'Alasan membatalkan persetujuan',
              confirmLabel: 'Kembalikan ke review',
              placeholder: item.kategori === 'konten' ? 'Mis. customer belum final' : 'Mis. salah klik setuju, customer belum memberi keputusan',
            })
            if (a) act({ status: 'review', catatan: a }, item.kategori === 'konten' ? 'Persetujuan dibatalkan; konten kembali menunggu review.' : 'Persetujuan dibatalkan; desain kembali ke Review customer dan file final dilepas dari Data Produk.')
          }}><RotateCcw /> Kembalikan ke review customer</button>
        </div>
      )}

      <dl className="pap-detail-grid">
        {item.jenis && <div><dt>Jenis</dt><dd>{item.jenis}</dd></div>}
        {item.ukuran && <div><dt>Ukuran</dt><dd>{item.ukuran}</dd></div>}
        {item.warna_cetak && <div><dt>Warna cetak</dt><dd>{item.warna_cetak}</dd></div>}
        <div><dt>Deadline</dt><dd>{formatDate(item.deadline)}</dd></div>
        {item.product_name && <div><dt>Produk</dt><dd>{item.product_name}</dd></div>}
        <div className="full"><dt>Brief</dt><dd className="pap-prewrap">{item.brief}</dd></div>
        {item.feedback && s !== 'revisi' && <div className="full"><dt>Tanggapan customer</dt><dd className="pap-prewrap">{item.feedback}</dd></div>}
      </dl>

      <section className="pap-detail-section">
        <div className="pap-section-head">
          <h3>Desain ({designs.length})</h3>
        </div>
        {versions.map((v) => (
          <div key={v} className="pap-version">
            <span className="pap-version-label">Versi {v}{v === latestVersi ? ' (terbaru)' : ''}</span>
            <ul className="pap-file-list">{designs.filter((f) => f.versi === v).map((f) => fileRow(f, s === 'review' && roles.isRequester))}</ul>
          </div>
        ))}
        {!designs.length && <p className="pap-muted">Belum ada file desain.</p>}
      </section>
      <section className="pap-detail-section">
        <div className="pap-section-head">
          <h3>Referensi dari sales ({refs.length})</h3>
          {open && roles.isRequester && <><input ref={refInput} type="file" multiple hidden accept={DESIGN_FILE_ACCEPT} onChange={(e) => { upload('referensi', e.target.files); e.target.value = '' }} /><button className="pap-btn" disabled={busy} onClick={() => refInput.current?.click()}><Upload /> Tambah referensi</button><button className="pap-btn" disabled={busy} onClick={() => addLink('referensi')}><Link2 /> Tempel link</button></>}
        </div>
        <ul className="pap-file-list">{refs.map((f) => fileRow(f))}</ul>
        {!refs.length && <p className="pap-muted">Tidak ada file referensi.</p>}
      </section>
      <Timeline logs={logs} labels={DESIGN_LABEL} user={user} onChanged={load} />
      {editing && item && <DesignForm edit={item} onClose={() => setEditing(false)} onSaved={(text) => { setEditing(false); load(); onChanged(text) }} />}
    </Modal>
  )
}
