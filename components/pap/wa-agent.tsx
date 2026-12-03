'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Bot, CalendarClock, Copy, CreditCard, FileText, Link2, LogOut, Megaphone, MessageCircle, Paperclip, Pause, Play, Plus, QrCode, Search, Send, Settings, Ticket, X } from 'lucide-react'
import type { UserProfile } from '@/lib/users'
import { api, confirmDialog, Field, formatDate, Modal, Notice } from './ui'
import { ImageViewer, LampiranPicker, pastedFile, RekeningBox, sendable, toLampiran, type Lampiran } from './wa-agent-parts'

// Menu "AI Agent WhatsApp" (khusus divisi IT): inbox + label AI, tiket & janji temu, verifikasi pembayaran, broadcast, link UTM, koneksi.
const LABELS: Record<string, string> = {
  tanya_produk: 'Tanya produk / harga', minta_penawaran: 'Minta penawaran', order_baru: 'Order baru', status_order: 'Status order / pengiriman',
  komplain: 'Komplain', janji_temu: 'Janji temu', pembayaran: 'Pembayaran', lainnya: 'Lainnya',
}
const LABEL_TONE: Record<string, string> = { komplain: 'danger', pembayaran: 'success', janji_temu: 'info', order_baru: 'success', minta_penawaran: 'warning', status_order: 'info', tanya_produk: 'neutral', lainnya: 'neutral' }
const JENIS: Record<string, string> = { janji_temu: 'Janji temu', komplain: 'Komplain', order: 'Tanya order', pembayaran: 'Pembayaran', lainnya: 'Lainnya' }
const TK_TONE: Record<string, string> = { baru: 'warning', diproses: 'info', selesai: 'success', batal: 'neutral' }
const rp = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `Rp ${Number(n).toLocaleString('id-ID')}`)

type Tab = 'inbox' | 'tiket' | 'bayar' | 'broadcast' | 'link' | 'koneksi'
type WaNum = { id: number; nama: string; sales_id: number | null; sales_name: string | null; phone: string | null; auto_reply: boolean; aktif: boolean }
type Stat = { belum_dibaca: number; tiket_baru: number; bayar_menunggu: number; kontak: number }

export function WaAgentPage({ focusId }: { user: UserProfile; focusId?: number | null }) {
  const [tab, setTab] = useState<Tab>('inbox')
  const [stat, setStat] = useState<Stat | null>(null)
  const [numbers, setNumbers] = useState<WaNum[]>([])
  const loadNumbers = useCallback(() => { api<{ items: WaNum[] }>('/api/wa/numbers').then((r) => setNumbers(r.items)).catch(() => {}) }, [])
  useEffect(() => { loadNumbers() }, [loadNumbers])
  const TABS: [Tab, string, typeof MessageCircle, number?][] = [
    ['inbox', 'Inbox', MessageCircle, stat?.belum_dibaca], ['tiket', 'Tiket & janji temu', Ticket, stat?.tiket_baru], ['bayar', 'Pembayaran', CreditCard, stat?.bayar_menunggu],
    ['broadcast', 'Broadcast', Megaphone], ['link', 'Link UTM', Link2], ['koneksi', 'Koneksi & pengaturan', Settings],
  ]
  return (
    <>
      <div className="pap-page-heading">
        <div>
          <p className="pap-eyebrow">SISTEM · KHUSUS IT</p>
          <h1>AI Agent WhatsApp</h1>
          <span>Beberapa nomor WhatsApp Marketing dalam satu inbox. Chat diberi label otomatis oleh AI, janji temu masuk Jadwal Visit & Prospek, komplain jadi Kendala Customer, bukti transfer BCA / QRIS dicocokkan ke faktur Accurate (hanya baca), plus broadcast dan link UTM.</span>
        </div>
      </div>
      <div className="pap-segmented pap-page-tabs pap-wa-tabs" role="tablist" aria-label="Bagian AI Agent">
        {TABS.map(([k, label, Icon, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}><Icon /> {label}{!!n && <b className="pap-wa-badge">{n}</b>}</button>
        ))}
      </div>
      {tab === 'inbox' && <Inbox focusId={focusId} onStat={setStat} numbers={numbers} />}
      {tab === 'tiket' && <Tickets />}
      {tab === 'bayar' && <Payments />}
      {tab === 'broadcast' && <Broadcasts numbers={numbers} />}
      {tab === 'link' && <Links numbers={numbers} />}
      {tab === 'koneksi' && <Koneksi onNumbers={loadNumbers} />}
    </>
  )
}

// ---------- Inbox ----------
type ContactRow = { id: number; number_id: number; number_nama: string; phone: string | null; nama: string | null; push_name: string | null; label: string | null; unread: number; ai_paused: boolean; opt_out: boolean; utm_source: string | null; utm_campaign: string | null; last_message_at: string | null; last_preview: string | null; customer_name: string | null; prospect_name: string | null }
type Msg = { id: number; arah: 'in' | 'out'; sumber: string; teks: string | null; media_mime: string | null; media_nama: string | null; has_media: boolean; label: string | null; status: string | null; error: string | null; created_at: string; created_name: string | null; ai: Record<string, unknown> | null }
type Detail = {
  contact: { id: number; number_id: number; number_nama: string; number_phone: string | null; phone: string | null; nama: string | null; push_name: string | null; label: string | null; ai_paused: boolean; opt_out: boolean; customer_name: string | null; prospect_name: string | null; prospect_status: string | null; utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null; link_nama: string | null; display: string }
  messages: Msg[]; tickets: { id: number; nomor: string; jenis: string; judul: string; status: string; jadwal: string | null }[]
}
const nameOf = (c: ContactRow) => c.nama || c.customer_name || c.prospect_name || c.push_name || c.phone || 'Tanpa nama'

function Inbox({ focusId, onStat, numbers }: { focusId?: number | null; onStat: (s: Stat) => void; numbers: WaNum[] }) {
  const [items, setItems] = useState<ContactRow[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [q, setQ] = useState('')
  const [label, setLabel] = useState('')
  const [nomor, setNomor] = useState('')
  const [openId, setOpenId] = useState<number | null>(focusId ?? null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams()
      if (q.trim()) p.set('q', q.trim())
      if (label) p.set('label', label)
      if (nomor) p.set('nomor', nomor)
      const r = await api<{ items: ContactRow[]; labelCounts: Record<string, number>; stat: Stat }>(`/api/wa/contacts?${p}`)
      setItems(r.items); setCounts(r.labelCounts); onStat(r.stat); setError('')
    } catch (e) { setError((e as Error).message) }
  }, [q, label, nomor, onStat])
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])
  // Chat baru masuk: muat ulang tiap 15 detik
  useEffect(() => { const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])
  return (
    <div className="pap-wa-inbox">
      <div className="pap-table-card pap-wa-list">
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-filters">
          <label className="pap-filter-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, nomor, customer..." /></label>
          {numbers.length > 1 && (
            <select className="pap-select" value={nomor} onChange={(e) => setNomor(e.target.value)} aria-label="Nomor WhatsApp">
              <option value="">Semua nomor</option>{numbers.map((n) => <option key={n.id} value={n.id}>{n.nama}</option>)}
            </select>
          )}
        </div>
        <div className="pap-chip-tabs pap-wa-labels">
          <button type="button" className={!label ? 'active' : ''} onClick={() => setLabel('')}>Semua</button>
          {Object.entries(LABELS).map(([k, v]) => <button type="button" key={k} className={label === k ? 'active' : ''} onClick={() => setLabel(label === k ? '' : k)}>{v}{counts[k] ? ` (${counts[k]})` : ''}</button>)}
        </div>
        <div className="pap-wa-contacts">
          {(items ?? []).map((c) => (
            <button type="button" key={c.id} className={`pap-wa-contact ${openId === c.id ? 'active' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => setOpenId(c.id)}>
              <div className="pap-wa-contact-top"><b>{nameOf(c)}</b><small>{c.last_message_at ? formatDate(c.last_message_at, true) : ''}</small></div>
              <div className="pap-wa-contact-mid">{c.last_preview || '—'}</div>
              <div className="pap-wa-contact-tags">
                {numbers.length > 1 && <span className="pap-status neutral">{c.number_nama}</span>}
                {c.label && <span className={`pap-status ${LABEL_TONE[c.label] ?? 'neutral'}`}>{LABELS[c.label] ?? c.label}</span>}
                {c.customer_name && <span className="pap-status success">Customer</span>}
                {!c.customer_name && c.prospect_name && <span className="pap-status info">Prospek</span>}
                {c.utm_source && <span className="pap-status neutral">{c.utm_source}</span>}
                {c.ai_paused && <span className="pap-status warning">AI dijeda</span>}
                {!!c.unread && <b className="pap-wa-badge">{c.unread}</b>}
              </div>
            </button>
          ))}
          {items && !items.length && <div className="pap-empty">Belum ada chat. Tautkan nomor WhatsApp di tab Koneksi & pengaturan.</div>}
          {!items && !error && <div className="pap-empty">Memuat...</div>}
        </div>
      </div>
      <div className="pap-table-card pap-wa-chat">
        {openId ? <ChatView key={openId} id={openId} onChanged={load} onClose={() => setOpenId(null)} /> : <div className="pap-empty"><MessageCircle /> Pilih chat di sebelah kiri.</div>}
      </div>
    </div>
  )
}

function ChatView({ id, onChanged, onClose }: { id: number; onChanged: () => void; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null)
  const [text, setText] = useState('')
  const [file, setFile] = useState<Lampiran | null>(null)
  const [view, setView] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const end = useRef<HTMLDivElement | null>(null)
  const load = useCallback(async () => {
    try { setD(await api<Detail>(`/api/wa/contacts/${id}`)); setError('') } catch (e) { setError((e as Error).message) }
  }, [id])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat chat dari server saat dibuka & berkala
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t) }, [load])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [d?.messages.length])
  async function patch(body: Record<string, unknown>) {
    try { await api(`/api/wa/contacts/${id}`, { method: 'PATCH', json: body }); await load(); onChanged() } catch (e) { setError((e as Error).message) }
  }
  async function sendRekening(rekening: 'ppn' | 'nonppn') {
    if (!(await confirmDialog({ title: `Kirim rekening ${rekening === 'ppn' ? 'PPN' : 'Non PPN'}?`, message: 'Info rekening dan gambar QRIS dikirim ke chat ini.', confirmLabel: 'Kirim' }))) return
    setBusy(true)
    try { await api(`/api/wa/contacts/${id}`, { method: 'POST', json: { rekening } }); await load(); onChanged() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim() && !file) return
    setBusy(true)
    try { await api(`/api/wa/contacts/${id}`, { method: 'POST', json: { text, lampiran: sendable(file) }, toast: false }); setText(''); setFile(null); await load(); onChanged() } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  if (!d) return error ? <Notice>{error}</Notice> : <div className="pap-empty">Memuat chat...</div>
  const c = d.contact
  const utm = [c.utm_source && `source: ${c.utm_source}`, c.utm_medium && `medium: ${c.utm_medium}`, c.utm_campaign && `campaign: ${c.utm_campaign}`, c.utm_content && `content: ${c.utm_content}`, c.utm_term && `term: ${c.utm_term}`].filter(Boolean)
  const initials = c.display.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
  return (
    <div className="pap-wa-chatbox">
      <header className="pap-wa-chat-head">
        <div className="pap-wa-chat-who">
          <span className="pap-wa-avatar" aria-hidden>{initials}</span>
          <div>
            <b>{c.display}</b>
            <small>{[c.phone && `+${c.phone}`, `via ${c.number_nama}`, c.customer_name ? `Customer: ${c.customer_name}` : c.prospect_name ? `Prospek: ${c.prospect_name}` : null].filter(Boolean).join(' · ')}</small>
            {!!utm.length && <small className="pap-wa-utm"><Link2 className="pap-inline-icon" /> {c.link_nama ? `${c.link_nama} · ` : ''}{utm.join(' · ')}</small>}
          </div>
        </div>
        <div className="pap-wa-chat-tools">
          <span className={`pap-wa-ai-pill ${c.ai_paused ? 'off' : ''}`} title={c.ai_paused ? 'AI tidak membalas kontak ini' : 'AI membalas otomatis bila diaktifkan untuk nomor ini'}><Bot /> {c.ai_paused ? 'AI dijeda' : 'AI aktif'}</span>
          <select className="pap-select" value={c.label ?? ''} onChange={(e) => patch({ label: e.target.value || null })} aria-label="Label chat">
            <option value="">Tanpa label</option>{Object.entries(LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className="pap-btn" onClick={() => patch({ ai_paused: !c.ai_paused })} title={c.ai_paused ? 'AI kembali membalas otomatis' : 'Ambil alih: AI berhenti membalas kontak ini'}>{c.ai_paused ? <><Play /> Aktifkan AI</> : <><Pause /> Jeda AI</>}</button>
          <button type="button" className="pap-icon-button" onClick={onClose} aria-label="Tutup chat"><X /></button>
        </div>
      </header>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {!!d.tickets.length && (
        <div className="pap-wa-chat-tickets">{d.tickets.slice(0, 4).map((t) => <span key={t.id} className={`pap-status ${TK_TONE[t.status]}`}>{t.nomor} · {JENIS[t.jenis]}{t.jadwal ? ` · ${formatDate(t.jadwal, true)}` : ''}</span>)}</div>
      )}
      <div className="pap-wa-messages">
        {!d.messages.length && <div className="pap-empty">Belum ada pesan.</div>}
        {d.messages.map((m, i) => (
          <Fragment key={m.id}>
          {m.created_at.slice(0, 10) !== d.messages[i - 1]?.created_at.slice(0, 10) && <div className="pap-wa-day"><span>{formatDate(m.created_at)}</span></div>}
          <div className={`pap-wa-msg ${m.arah} ${m.sumber}`}>
            {/* aislop-ignore-next-line next/no-img-element -- gambar chat privat lewat API (bukan aset statis) */}
            {m.has_media && m.media_mime?.startsWith('image/') && <button type="button" className="pap-wa-img" onClick={() => setView(`/api/wa/media/${m.id}`)} title="Lihat gambar"><img src={`/api/wa/media/${m.id}`} alt="Gambar dari chat" /></button>}
            {m.media_mime && !(m.has_media && m.media_mime.startsWith('image/')) && (
              m.has_media
                ? <a className="pap-wa-file" href={`/api/wa/media/${m.id}`} target="_blank" rel="noreferrer"><FileText /> {m.media_nama ?? 'Lampiran'}</a>
                : <span className="pap-wa-file"><Paperclip /> {m.media_nama ?? 'Lampiran'}</span>
            )}
            {m.teks && <p>{m.teks}</p>}
            {typeof m.ai?.ringkasan_lampiran === 'string' && m.ai.ringkasan_lampiran && <p className="pap-wa-ai-note"><Bot className="pap-inline-icon" /> {m.ai.ringkasan_lampiran}</p>}
            <small>
              {m.label && <span className={`pap-status ${LABEL_TONE[m.label] ?? 'neutral'}`}>{LABELS[m.label] ?? m.label}</span>}
              {m.status === 'gagal' && <b className="pap-wa-fail">gagal{m.error ? `: ${m.error}` : ''}</b>}
              <span className="pap-wa-meta">{m.arah === 'out' ? `${m.sumber === 'ai' ? 'AI' : m.sumber === 'broadcast' ? 'Broadcast' : m.sumber === 'hp' ? 'dari HP' : m.created_name ?? 'Tim'} · ` : ''}{m.created_at.slice(11, 16)}</span>
            </small>
          </div>
          </Fragment>
        ))}
        <div ref={end} />
      </div>
      {view && <ImageViewer src={view} title={`Gambar dari ${c.display}`} onClose={() => setView(null)} />}
      <form className="pap-wa-composer" onSubmit={send}>
        <div className="pap-wa-toolbar">
          {!file && <LampiranPicker value={null} onChange={setFile} onError={setError} disabled={busy} />}
          <button type="button" className="pap-btn" disabled={busy} onClick={() => sendRekening('ppn')} title="Kirim info rekening & QRIS PPN"><CreditCard /> Rek. PPN</button>
          <button type="button" className="pap-btn" disabled={busy} onClick={() => sendRekening('nonppn')} title="Kirim info rekening & QRIS Non PPN"><CreditCard /> Rek. Non PPN</button>
          <span className="pap-spacer" />
          <small className="pap-wa-hint">Enter kirim · Shift+Enter baris baru · Ctrl+V tempel screenshot</small>
        </div>
        {file && <LampiranPicker value={file} onChange={setFile} onError={setError} disabled={busy} />}
        <div className="pap-wa-compose-row">
          <textarea className="pap-input" rows={1} maxLength={4000} value={text}
            onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px` }}
            placeholder={c.opt_out ? 'Kontak ini memilih STOP dari broadcast; balasan biasa tetap bisa…' : file ? 'Tulis keterangan lampiran (opsional)…' : 'Tulis balasan…'}
            onPaste={(e) => { const f = pastedFile(e); if (f) { e.preventDefault(); toLampiran(f).then(setFile).catch((err) => setError((err as Error).message)) } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit() } }} />
          <button className="pap-wa-send-btn" disabled={busy || (!text.trim() && !file)} aria-label="Kirim" title="Kirim"><Send /></button>
        </div>
      </form>
    </div>
  )
}

// ---------- Tiket & janji temu ----------
type TicketRow = { id: number; nomor: string; number_nama: string; contact_id: number; jenis: string; judul: string; detail: string | null; status: string; catatan: string | null; jadwal: string | null; created_at: string; kontak: string; assigned_name: string | null; complaint_nomor: string | null; visit_id: number | null }
function Tickets() {
  const [items, setItems] = useState<TicketRow[] | null>(null)
  const [jenis, setJenis] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams()
      if (jenis) p.set('jenis', jenis)
      if (status) p.set('status', status)
      setItems((await api<{ items: TicketRow[] }>(`/api/wa/tickets?${p}`)).items); setError('')
    } catch (e) { setError((e as Error).message) }
  }, [jenis, status])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat tiket dari server saat filter berubah
  useEffect(() => { load() }, [load])
  async function setTk(t: TicketRow, s: string) {
    try { await api(`/api/wa/tickets/${t.id}`, { method: 'PATCH', json: { status: s } }); load() } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="pap-table-card">
      <div className="pap-card-head"><div><h2>Tiket dari WhatsApp</h2><p>Janji temu otomatis masuk Jadwal Visit sales (dan Prospek bila nomor baru); komplain otomatis jadi Kendala Customer.</p></div></div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-filters">
        <select className="pap-select" value={jenis} onChange={(e) => setJenis(e.target.value)} aria-label="Jenis"><option value="">Semua jenis</option>{Object.entries(JENIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="pap-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Semua status</option>{['baru', 'diproses', 'selesai', 'batal'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
      </div>
      <div className="pap-table-wrap">
        <table>
          <thead><tr><th>Nomor</th><th>Jenis</th><th>Kontak & isi</th><th>Terhubung ke</th><th>Status</th></tr></thead>
          <tbody>
            {(items ?? []).map((t) => (
              <tr key={t.id}>
                <td><b>{t.nomor}</b><div className="pap-cell-sub">{formatDate(t.created_at, true)}</div></td>
                <td>{JENIS[t.jenis] ?? t.jenis}{t.jadwal && <div className="pap-cell-sub"><CalendarClock className="pap-inline-icon" /> {formatDate(t.jadwal, true)}</div>}</td>
                <td><div className="pap-cell-title">{t.judul}</div><div className="pap-cell-sub">{t.kontak} · via {t.number_nama}{t.detail ? ` · ${t.detail.slice(0, 140)}` : ''}</div></td>
                <td className="pap-cell-sub">{t.complaint_nomor ? `Kendala Customer ${t.complaint_nomor}` : t.visit_id ? `Jadwal Visit${t.assigned_name ? ` (${t.assigned_name})` : ''}` : '—'}</td>
                <td>
                  <select className="pap-select" value={t.status} onChange={(e) => setTk(t, e.target.value)} aria-label={`Status ${t.nomor}`}>{['baru', 'diproses', 'selesai', 'batal'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items && !items.length && <div className="pap-empty">Belum ada tiket.</div>}
      </div>
    </div>
  )
}

// ---------- Pembayaran ----------
type PayRow = { id: number; number_nama: string; contact_id: number; message_id: number | null; nominal: number | null; tanggal: string | null; bank: string | null; referensi: string | null; pengirim: string | null; faktur_number: string | null; faktur_owing: number | null; status: string; catatan: string | null; created_at: string; verified_at: string | null; kontak: string; customer_name: string | null; verified_name: string | null }
function Payments() {
  const [items, setItems] = useState<PayRow[] | null>(null)
  const [status, setStatus] = useState('menunggu')
  const [edit, setEdit] = useState<PayRow | null>(null)
  const [view, setView] = useState<PayRow | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setItems((await api<{ items: PayRow[] }>(`/api/wa/payments${status ? `?status=${status}` : ''}`)).items); setError('') } catch (e) { setError((e as Error).message) }
  }, [status])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat data pembayaran dari server saat filter berubah
  useEffect(() => { load() }, [load])
  return (
    <div className="pap-table-card">
      <div className="pap-card-head"><div><h2>Konfirmasi pembayaran (transfer BCA / QRIS)</h2><p>AI membaca nominal, tanggal & referensi dari foto bukti bayar lalu mencari faktur Accurate dengan sisa tagihan yang sama. Cek dulu di mutasi BCA, lalu verifikasi. Penerimaan di Accurate tetap diinput tim Accounting.</p></div></div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-filters">
        <select className="pap-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Semua</option><option value="menunggu">Menunggu verifikasi</option><option value="terverifikasi">Terverifikasi</option><option value="ditolak">Ditolak</option></select>
      </div>
      <div className="pap-table-wrap">
        <table>
          <thead><tr><th>Bukti</th><th>Kontak</th><th>Nominal & transfer</th><th>Faktur Accurate</th><th>Status</th><th aria-label="Aksi" /></tr></thead>
          <tbody>
            {(items ?? []).map((p) => (
              <tr key={p.id}>
                {/* aislop-ignore-next-line next/no-img-element -- bukti bayar privat lewat API */}
                <td>{p.message_id ? <button type="button" className="pap-wa-img" onClick={() => setView(p)} title="Lihat bukti bayar"><img className="pap-wa-proof" src={`/api/wa/media/${p.message_id}`} alt="Bukti bayar" /></button> : '—'}</td>
                <td><b>{p.kontak}</b><div className="pap-cell-sub">via {p.number_nama} · {p.customer_name ?? 'Belum terhubung ke customer'} · {formatDate(p.created_at, true)}</div></td>
                <td><b>{rp(p.nominal)}</b><div className="pap-cell-sub">{[p.bank, p.tanggal && formatDate(p.tanggal), p.referensi && `ref ${p.referensi}`, p.pengirim].filter(Boolean).join(' · ') || 'Tidak terbaca'}</div></td>
                <td>{p.faktur_number ? <><b>{p.faktur_number}</b><div className="pap-cell-sub">sisa {rp(p.faktur_owing)}</div></> : <span className="pap-muted">Belum cocok</span>}</td>
                <td><span className={`pap-status ${p.status === 'terverifikasi' ? 'success' : p.status === 'ditolak' ? 'danger' : 'warning'}`}>{p.status}</span>{p.verified_name && <div className="pap-cell-sub">{p.verified_name} {p.verified_at ? formatDate(p.verified_at, true) : ''}</div>}</td>
                <td><button type="button" className="pap-btn" onClick={() => setEdit(p)}>Verifikasi</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {items && !items.length && <div className="pap-empty">Tidak ada data pembayaran.</div>}
      </div>
      {view && <ImageViewer src={`/api/wa/media/${view.message_id}`} title={`Bukti bayar ${view.kontak}`} onClose={() => setView(null)} />}
      {edit && <VerifyDialog p={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load() }} />}
    </div>
  )
}

function VerifyDialog({ p, onClose, onDone }: { p: PayRow; onClose: () => void; onDone: () => void }) {
  const [faktur, setFaktur] = useState(p.faktur_number ?? '')
  const [catatan, setCatatan] = useState(p.catatan ?? '')
  const [kabari, setKabari] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(status: string) {
    setBusy(true)
    try { await api(`/api/wa/payments/${p.id}`, { method: 'PATCH', json: { status, faktur_number: faktur, catatan, kabari } }); onDone() } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <Modal title="Verifikasi pembayaran" subtitle={`${p.kontak} · ${rp(p.nominal)}`} onClose={onClose}
      footer={<><button type="button" className="pap-btn danger" disabled={busy} onClick={() => save('ditolak')}>Tolak</button><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="button" className="pap-primary-button" disabled={busy} onClick={() => save('terverifikasi')}>Terverifikasi</button></>}>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <p className="pap-muted">Pastikan dana sudah masuk di mutasi rekening BCA sebelum menandai terverifikasi.</p>
      <Field label="Nomor faktur Accurate"><input className="pap-input" value={faktur} onChange={(e) => setFaktur(e.target.value)} placeholder="mis. SI.2026.11.00012" /></Field>
      <Field label="Catatan"><input className="pap-input" maxLength={500} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="mis. sudah masuk mutasi 30/11" /></Field>
      <label className="pap-ma-check"><input type="checkbox" checked={kabari} onChange={(e) => setKabari(e.target.checked)} /> Kabari customer lewat WhatsApp</label>
    </Modal>
  )
}

// ---------- Broadcast ----------
type BcRow = { id: number; number_nama: string; nama: string; pesan: string; lampiran_nama: string | null; target: { label?: string | null; utm_source?: string | null; hanya_customer?: boolean }; status: string; total: number; terkirim: number; gagal: number; created_at: string; created_name: string | null; finished_at: string | null }
// aislop-ignore-next-line complexity/function-too-long -- tabel broadcast + aksi mulai / jeda / batal / kirim uji dalam satu komponen
function Broadcasts({ numbers }: { numbers: WaNum[] }) {
  const [items, setItems] = useState<BcRow[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setItems((await api<{ items: BcRow[] }>('/api/wa/broadcasts')).items); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat broadcast & progres pengiriman
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])
  const [uji, setUji] = useState<BcRow | null>(null)
  async function act(b: BcRow, action: 'mulai' | 'jeda' | 'batal') {
    if (action === 'mulai' && !(await confirmDialog({ title: `Kirim broadcast "${b.nama}"?`, message: `${b.total} penerima, dikirim bertahap dengan jeda agar nomor WhatsApp tidak diblokir.`, confirmLabel: 'Mulai kirim' }))) return
    if (action === 'batal' && !(await confirmDialog({ title: `Batalkan broadcast "${b.nama}"?`, message: 'Pesan yang belum terkirim tidak akan dikirim.', confirmLabel: 'Batalkan', tone: 'danger' }))) return
    try { await api(`/api/wa/broadcasts/${b.id}`, { method: 'PATCH', json: { action } }); load() } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="pap-table-card">
      <div className="pap-card-head">
        <div><h2>Broadcast WhatsApp</h2><p>Dikirim dari satu nomor, hanya ke kontak yang pernah chat ke nomor itu dan tidak membalas STOP. Dikirim satu per satu dengan jeda (atur di Koneksi & pengaturan). Pakai {'{nama}'} untuk nama kontak.</p></div>
        <button className="pap-primary-button" onClick={() => setCreating(true)}><Plus /> Broadcast baru</button>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-table-wrap">
        <table>
          <thead><tr><th>Broadcast</th><th>Target</th><th>Progres</th><th>Status</th><th aria-label="Aksi" /></tr></thead>
          <tbody>
            {(items ?? []).map((b) => (
              <tr key={b.id}>
                <td><b>{b.nama}</b><div className="pap-cell-sub">{b.lampiran_nama && <><Paperclip className="pap-inline-icon" /> {b.lampiran_nama} · </>}{b.pesan.slice(0, 120)}</div><div className="pap-cell-sub">{b.created_name} · {formatDate(b.created_at, true)}</div></td>
                <td className="pap-cell-sub">{[`dari ${b.number_nama}`, b.target.label ? LABELS[b.target.label] : 'Semua label', b.target.utm_source && `UTM ${b.target.utm_source}`, b.target.hanya_customer && 'hanya customer'].filter(Boolean).join(' · ')}</td>
                <td>{b.terkirim}/{b.total} terkirim{b.gagal ? <div className="pap-cell-sub">{b.gagal} gagal</div> : null}</td>
                <td><span className={`pap-status ${b.status === 'selesai' ? 'success' : b.status === 'berjalan' ? 'info' : b.status === 'dibatalkan' ? 'neutral' : 'warning'}`}>{b.status}</span></td>
                <td>
                  <div className="pap-inline-actions">
                    <button type="button" className="pap-btn" onClick={() => setUji(b)} title="Kirim isi broadcast ini ke satu nomor untuk dicek dulu"><Send /> Kirim uji</button>
                    {b.status === 'draft' && <button type="button" className="pap-btn" onClick={() => act(b, 'mulai')}><Play /> Mulai</button>}
                    {b.status === 'berjalan' && <button type="button" className="pap-btn" onClick={() => act(b, 'jeda')}><Pause /> Jeda</button>}
                    {(b.status === 'draft' || b.status === 'berjalan') && <button type="button" className="pap-btn danger" onClick={() => act(b, 'batal')}>Batal</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items && !items.length && <div className="pap-empty">Belum ada broadcast.</div>}
      </div>
      {uji && <BroadcastTest b={uji} onClose={() => setUji(null)} />}
      {creating && <BroadcastForm numbers={numbers} onClose={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}
    </div>
  )
}

// Kirim uji: isi broadcast (pesan + lampiran) ke satu nomor lewat nomor pengirimnya
function BroadcastTest({ b, onClose }: { b: BcRow; onClose: () => void }) {
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { api<{ settings: { nomor_uji: string } }>('/api/wa/settings').then((r) => setPhone((p) => p || (r.settings.nomor_uji ? `0${r.settings.nomor_uji.replace(/^62/, '')}` : ''))).catch(() => {}) }, [])
  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api(`/api/wa/broadcasts/${b.id}`, { method: 'PATCH', json: { action: 'uji', phone } }); onClose() } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <Modal title="Kirim uji broadcast" subtitle={`${b.nama} · dari ${b.number_nama}`} onClose={onClose}
      footer={<><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button className="pap-primary-button" form="pap-wa-uji" disabled={busy || !phone.trim()}><Send /> {busy ? 'Mengirim...' : 'Kirim uji'}</button></>}>
      <form id="pap-wa-uji" onSubmit={send}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <Field label="Nomor WhatsApp tujuan"><input className="pap-input" inputMode="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="mis. 0857xxxxxxxx" /></Field>
        <p className="pap-muted">Pesan & lampiran dikirim persis seperti ke penerima, hanya ke nomor ini. Tidak memengaruhi status broadcast.</p>
      </form>
    </Modal>
  )
}

function BroadcastForm({ numbers, onClose, onDone }: { numbers: WaNum[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ number_id: numbers.find((n) => n.aktif)?.id ?? 0, nama: '', pesan: '', label: '', utm_source: '', hanya_customer: false })
  const [total, setTotal] = useState<number | null>(null)
  const [file, setFile] = useState<Lampiran | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const t = setTimeout(() => {
      // Hanya menghitung penerima (tidak menyimpan): tanpa toast
      api<{ total: number }>('/api/wa/broadcasts', { method: 'POST', json: { ...v, preview: true }, toast: false }).then((r) => setTotal(r.total)).catch(() => setTotal(null))
    }, 300)
    return () => clearTimeout(t)
  }, [v.number_id, v.label, v.utm_source, v.hanya_customer]) // eslint-disable-line react-hooks/exhaustive-deps
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api('/api/wa/broadcasts', { method: 'POST', json: { ...v, lampiran: sendable(file) } }); onDone() } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <Modal title="Broadcast baru" subtitle="Disimpan sebagai draft; kirim dengan tombol Mulai" wide onClose={onClose}
      footer={<><span className="pap-muted">{total === null ? '' : `${total} penerima`}</span><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button className="pap-primary-button" form="pap-wa-bc" disabled={busy || !total}>{busy ? 'Menyimpan...' : 'Simpan draft'}</button></>}>
      <form id="pap-wa-bc" onSubmit={save} onPaste={(e) => { const f = pastedFile(e); if (f) { e.preventDefault(); toLampiran(f).then(setFile).catch((err) => setError((err as Error).message)) } }}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <Field label="Kirim dari nomor *"><select className="pap-select" required value={v.number_id || ''} onChange={(e) => setV({ ...v, number_id: Number(e.target.value) })}>{numbers.filter((n) => n.aktif).map((n) => <option key={n.id} value={n.id}>{n.nama}{n.phone ? ` (+${n.phone})` : ''}</option>)}</select></Field>
        <Field label="Nama broadcast *"><input className="pap-input" required maxLength={150} value={v.nama} onChange={(e) => setV({ ...v, nama: e.target.value })} placeholder="mis. Promo kantong HD Desember" /></Field>
        <Field label={file ? 'Pesan / keterangan lampiran' : 'Pesan *'} full><textarea className="pap-input" required={!file} rows={5} maxLength={3000} value={v.pesan} onChange={(e) => setV({ ...v, pesan: e.target.value })} placeholder="Halo {nama}, ... (link boleh ditulis langsung, mis. https://...)" /></Field>
        <Field label="Lampiran (opsional)" full>
          <LampiranPicker value={file} onChange={setFile} onError={setError} disabled={busy} />
          <small className="pap-hint">Semua format (gambar, PDF, Word, Excel, video, ...) maks 15 MB. Screenshot: salin lalu tekan Ctrl+V di form ini.</small>
        </Field>
        <div className="pap-form-grid">
          <Field label="Label chat"><select className="pap-select" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })}><option value="">Semua</option>{Object.entries(LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Sumber UTM"><input className="pap-input" value={v.utm_source} onChange={(e) => setV({ ...v, utm_source: e.target.value })} placeholder="mis. instagram (kosong = semua)" /></Field>
        </div>
        <label className="pap-ma-check"><input type="checkbox" checked={v.hanya_customer} onChange={(e) => setV({ ...v, hanya_customer: e.target.checked })} /> Hanya kontak yang sudah jadi customer (Accurate)</label>
        <p className="pap-muted pap-ta-hint">Setiap pesan otomatis diberi baris &quot;Balas STOP bila tidak ingin menerima info ini&quot;.</p>
      </form>
    </Modal>
  )
}

// ---------- Link UTM ----------
type LinkRow = { id: number; number_nama: string; code: string; nama: string; utm_source: string; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null; pesan_awal: string | null; klik: number; chat: number; jadi_crm: number; aktif: boolean; url: string; created_at: string }
function Links({ numbers }: { numbers: WaNum[] }) {
  const [items, setItems] = useState<LinkRow[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const load = useCallback(async () => {
    try { setItems((await api<{ items: LinkRow[] }>('/api/wa/links')).items); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat link UTM dari server
  useEffect(() => { load() }, [load])
  async function toggle(l: LinkRow) {
    try { await api(`/api/wa/links/${l.id}`, { method: 'PATCH', json: { aktif: !l.aktif } }); load() } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="pap-table-card">
      <div className="pap-card-head">
        <div><h2>Link WhatsApp dengan UTM</h2><p>Pasang link ini di iklan, bio Instagram, website, atau marketplace. Klik membuka WhatsApp dengan pesan berkode, sehingga chat yang masuk tercatat dari sumber / kampanye mana.</p></div>
        <button className="pap-primary-button" onClick={() => setCreating(true)}><Plus /> Link baru</button>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-table-wrap">
        <table>
          <thead><tr><th>Link</th><th>UTM</th><th>Klik</th><th>Chat</th><th>Jadi CRM</th><th aria-label="Aksi" /></tr></thead>
          <tbody>
            {(items ?? []).map((l) => (
              <tr key={l.id} className={l.aktif ? '' : 'pap-muted'}>
                <td><b>{l.nama}</b><div className="pap-cell-sub">ke {l.number_nama}</div><div className="pap-cell-sub pap-wa-url">{l.url}</div></td>
                <td className="pap-cell-sub">{[l.utm_source, l.utm_medium, l.utm_campaign, l.utm_content, l.utm_term].filter(Boolean).join(' / ')}</td>
                <td>{l.klik}</td>
                <td>{l.chat}</td>
                <td>{l.jadi_crm}</td>
                <td aria-label={`Aksi link ${l.nama}`}>
                  <div className="pap-inline-actions">
                    <button type="button" className="pap-btn" onClick={() => { navigator.clipboard?.writeText(l.url); setCopied(l.code); setTimeout(() => setCopied(''), 1500) }}><Copy /> {copied === l.code ? 'Disalin' : 'Salin'}</button>
                    <button type="button" className="pap-btn" onClick={() => toggle(l)}>{l.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items && !items.length && <div className="pap-empty">Belum ada link.</div>}
      </div>
      {creating && <LinkForm numbers={numbers} onClose={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}
    </div>
  )
}

function LinkForm({ numbers, onClose, onDone }: { numbers: WaNum[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ number_id: String(numbers.find((n) => n.aktif)?.id ?? ''), nama: '', utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '', utm_term: '', pesan_awal: 'Halo PAP, saya mau tanya kemasan plastik.' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api('/api/wa/links', { method: 'POST', json: v }); onDone() } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <Modal title="Link UTM baru" wide onClose={onClose}
      footer={<><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button className="pap-primary-button" form="pap-wa-link" disabled={busy}>{busy ? 'Menyimpan...' : 'Buat link'}</button></>}>
      <form id="pap-wa-link" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <Field label="Arahkan ke nomor *"><select className="pap-select" required value={v.number_id} onChange={set('number_id')}>{numbers.filter((n) => n.aktif).map((n) => <option key={n.id} value={n.id}>{n.nama}{n.phone ? ` (+${n.phone})` : ''}</option>)}</select></Field>
        <Field label="Nama link *"><input className="pap-input" required maxLength={150} value={v.nama} onChange={set('nama')} placeholder="mis. Iklan IG kantong HD Desember" /></Field>
        <div className="pap-form-grid">
          <Field label="utm_source *"><input className="pap-input" required maxLength={100} list="pap-wa-src" value={v.utm_source} onChange={set('utm_source')} placeholder="instagram" /><datalist id="pap-wa-src">{['instagram', 'facebook', 'tiktok', 'google', 'website', 'tokopedia', 'shopee', 'brosur'].map((x) => <option key={x} value={x}>{x}</option>)}</datalist></Field>
          <Field label="utm_medium"><input className="pap-input" maxLength={100} value={v.utm_medium} onChange={set('utm_medium')} placeholder="cpc / bio / organic" /></Field>
          <Field label="utm_campaign"><input className="pap-input" maxLength={150} value={v.utm_campaign} onChange={set('utm_campaign')} placeholder="promo-hd-des" /></Field>
          <Field label="utm_content"><input className="pap-input" maxLength={150} value={v.utm_content} onChange={set('utm_content')} placeholder="video-1" /></Field>
          <Field label="utm_term"><input className="pap-input" maxLength={150} value={v.utm_term} onChange={set('utm_term')} /></Field>
        </div>
        <Field label="Pesan awal di WhatsApp" full><input className="pap-input" maxLength={500} value={v.pesan_awal} onChange={set('pesan_awal')} /></Field>
      </form>
    </Modal>
  )
}

// ---------- Koneksi & pengaturan ----------
type NumberRow = WaNum & { connection: string; qr: string | null; me: { phone: string | null; name: string | null } | null }
type NumbersRes = { configured: boolean; error: string | null; items: NumberRow[] }
type SettingsRes = { settings: { default_sales_id: number | null; bayar_ppn: string; bayar_nonppn: string; info_perusahaan: string; batas_ukuran: string; broadcast_jeda_detik: number }; sales: { id: number; name: string }[]; ai: boolean }
const CONN: Record<string, string> = { open: 'Tersambung', qr: 'Menunggu scan QR', connecting: 'Menyambungkan...', logged_out: 'Perangkat dilepas, scan QR baru', unreachable: 'Gateway tidak bisa dihubungi', off: 'Gateway belum dikonfigurasi', nonaktif: 'Nonaktif' }
function Koneksi({ onNumbers }: { onNumbers: () => void }) {
  const [nums, setNums] = useState<NumbersRes | null>(null)
  const [s, setS] = useState<SettingsRes | null>(null)
  const [form, setForm] = useState<SettingsRes['settings'] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const loadNums = useCallback(async () => { try { setNums(await api<NumbersRes>('/api/wa/numbers')) } catch (e) { setError((e as Error).message) } }, [])
  useEffect(() => {
    api<SettingsRes>('/api/wa/settings').then((r) => { setS(r); setForm(r.settings) }).catch((e) => setError((e as Error).message))
  }, [])
  // aislop-ignore-next-line react/set-state-in-effect -- status koneksi & QR tiap nomor diperbarui berkala
  useEffect(() => { loadNums(); const t = setInterval(loadNums, 4000); return () => clearInterval(t) }, [loadNums])
  async function save() {
    if (!form) return
    setBusy(true)
    try { await api('/api/wa/settings', { method: 'PUT', json: form }) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  async function addNumber() {
    setAdding(true)
    try { await api('/api/wa/numbers', { method: 'POST', json: { nama: `Marketing ${(nums?.items.length ?? 0) + 1}` } }); await loadNums(); onNumbers() } catch (e) { setError((e as Error).message) } finally { setAdding(false) }
  }
  return (
    <div className="pap-wa-settings">
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-table-card">
        <div className="pap-card-head">
          <div><h2><QrCode className="pap-inline-icon" /> Nomor WhatsApp</h2><p>Tiap nomor ditautkan sendiri: buka WhatsApp di HP nomor itu › Perangkat tertaut › Tautkan perangkat, lalu scan QR-nya. Chat masuk dibalas dari nomor yang sama; janji temu masuk Jadwal Visit sales pemilik nomor.</p></div>
          <button type="button" className="pap-btn" disabled={adding} onClick={addNumber}><Plus /> Tambah nomor</button>
        </div>
        {nums && !nums.configured && <p className="pap-muted pap-wa-pad">Isi WA_GATEWAY_URL dan WA_GATEWAY_SECRET di environment server lalu jalankan layanan wa-gateway.</p>}
        {nums?.error && <p className="pap-muted pap-wa-pad">{nums.error}</p>}
        <div className="pap-wa-numbers">
          {(nums?.items ?? []).map((n) => <NumberCard key={n.id} n={n} sales={s?.sales ?? []} onChanged={() => { loadNums(); onNumbers() }} onError={setError} />)}
          {!nums && <div className="pap-empty">Memeriksa...</div>}
        </div>
      </div>
      {form && s && (
        <div className="pap-table-card">
          <div className="pap-card-head"><div><h2><Bot className="pap-inline-icon" /> Pengaturan AI Agent (semua nomor)</h2><p>{s.ai ? 'AI memakai Gemini (sama dengan PAP AI).' : 'GEMINI_API_KEY belum diset: chat tetap tersimpan tetapi tanpa label & balasan AI.'}</p></div></div>
          <div className="pap-wa-form">
            <div className="pap-form-grid">
              <Field label="Sales cadangan janji temu (bila nomor belum punya pemilik)">
                <select className="pap-select" value={form.default_sales_id ?? ''} onChange={(e) => setForm({ ...form, default_sales_id: Number(e.target.value) || null })}><option value="">— pilih —</option>{s.sales.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              </Field>
              <Field label="Jeda broadcast (detik per pesan)"><input className="pap-input" inputMode="numeric" value={form.broadcast_jeda_detik} onChange={(e) => setForm({ ...form, broadcast_jeda_detik: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
            </div>
            <p className="pap-muted">Saat customer menanyakan cara bayar / rekening / QRIS, AI mengirim rekening yang sesuai faktur Accurate customer itu (faktur ber-PPN → rekening PPN). Bila belum bisa dipastikan, keduanya dikirim.</p>
            <div className="pap-wa-rekening">
              <RekeningBox jenis="ppn" value={form.bayar_ppn} onChange={(v) => setForm({ ...form, bayar_ppn: v })} />
              <RekeningBox jenis="nonppn" value={form.bayar_nonppn} onChange={(v) => setForm({ ...form, bayar_nonppn: v })} />
            </div>
            <Field label="Batas ukuran produksi untuk jawaban AI (lebar & tebal per jenis plastik)" full>
              <textarea className="pap-input" rows={5} maxLength={2000} value={form.batas_ukuran} onChange={(e) => setForm({ ...form, batas_ukuran: e.target.value })} />
              <small className="pap-hint">Dalam batas: AI menjawab bisa dibuat. Di luar batas: AI bilang perlu trial dulu & tim diberi notifikasi. Kosongkan lalu simpan untuk kembali ke standar.</small>
            </Field>
            <Field label="Info perusahaan untuk jawaban AI (jam kerja, alamat, produk)" full><textarea className="pap-input" rows={3} maxLength={2000} value={form.info_perusahaan} onChange={(e) => setForm({ ...form, info_perusahaan: e.target.value })} /></Field>
            <div className="pap-inline-actions"><span className="pap-spacer" /><button type="button" className="pap-primary-button" disabled={busy} onClick={save}>{busy ? 'Menyimpan...' : 'Simpan pengaturan'}</button></div>
          </div>
        </div>
      )}
    </div>
  )
}

function NumberCard({ n, sales, onChanged, onError }: { n: NumberRow; sales: { id: number; name: string }[]; onChanged: () => void; onError: (m: string) => void }) {
  const [v, setV] = useState({ nama: n.nama, sales_id: n.sales_id, auto_reply: n.auto_reply })
  const [busy, setBusy] = useState(false)
  const dirty = v.nama !== n.nama || v.sales_id !== n.sales_id || v.auto_reply !== n.auto_reply
  async function patch(body: Record<string, unknown>) {
    setBusy(true)
    try { await api(`/api/wa/numbers/${n.id}`, { method: 'PATCH', json: body }); onChanged() } catch (e) { onError((e as Error).message) } finally { setBusy(false) }
  }
  async function logout() {
    if (!(await confirmDialog({ title: `Putus WhatsApp "${n.nama}"?`, message: 'Perangkat SIMPAP dilepas dari akun WhatsApp nomor ini. Perlu scan QR lagi untuk menyambung.', confirmLabel: 'Putus', tone: 'danger' }))) return
    try { await api(`/api/wa/numbers/${n.id}`, { method: 'POST', json: { action: 'logout' } }); onChanged() } catch (e) { onError((e as Error).message) }
  }
  const phone = n.me?.phone ?? n.phone
  return (
    <div className={`pap-wa-number ${n.aktif ? '' : 'off'}`}>
      <div className="pap-wa-number-head">
        <b>{n.nama}</b>
        <span className={`pap-status ${n.connection === 'open' ? 'success' : n.connection === 'qr' ? 'warning' : 'neutral'}`}>{CONN[n.connection] ?? n.connection}</span>
      </div>
      {phone && <small>+{phone}{n.me?.name ? ` · ${n.me.name}` : ''}</small>}
      {/* aislop-ignore-next-line next/no-img-element -- QR data URL dari gateway */}
      {n.aktif && n.qr && n.connection !== 'open' && <img className="pap-wa-qr" src={n.qr} alt={`QR WhatsApp ${n.nama}`} />}
      <Field label="Nama"><input className="pap-input" maxLength={100} value={v.nama} onChange={(e) => setV({ ...v, nama: e.target.value })} /></Field>
      <Field label="Sales pemilik (janji temu)">
        <select className="pap-select" value={v.sales_id ?? ''} onChange={(e) => setV({ ...v, sales_id: Number(e.target.value) || null })}><option value="">— belum —</option>{sales.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      </Field>
      <label className="pap-ma-check"><input type="checkbox" checked={v.auto_reply} onChange={(e) => setV({ ...v, auto_reply: e.target.checked })} /> AI membalas otomatis dari nomor ini</label>
      <div className="pap-inline-actions">
        {n.connection === 'open' && <button type="button" className="pap-btn danger" onClick={logout}><LogOut /> Putus</button>}
        <button type="button" className="pap-btn" disabled={busy} onClick={() => patch({ aktif: !n.aktif })}>{n.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
        <span className="pap-spacer" />
        <button type="button" className="pap-primary-button" disabled={busy || !dirty || !v.nama.trim()} onClick={() => patch(v)}>Simpan</button>
      </div>
    </div>
  )
}
