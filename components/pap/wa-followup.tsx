'use client'

// Tab "Follow-up quotation" AI Agent WhatsApp: draft follow-up dari AI untuk quotation Dikirim yang belum direspons,
// tim menyetujui (Kirim / Lewati, bisa diedit). Draft batal sendiri bila customer membalas / status berubah / kedaluwarsa.
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Send, SkipForward } from 'lucide-react'
import { api, confirmDialog, formatDate, Notice } from './ui'

type Followup = {
  id: number; quotation_id: number; ke: number; phone: string; pesan: string; status: 'draft' | 'terkirim' | 'dilewati' | 'batal'; alasan: string | null
  created_at: string; sent_at: string | null; replied_at: string | null; nomor: string; kepada: string; kontak: string | null; quotation_sent: string
  number_nama: string; sales_name: string | null; sent_name: string | null
}
const TONE: Record<string, string> = { draft: 'warning', terkirim: 'success', dilewati: 'neutral', batal: 'neutral' }
const LABEL: Record<string, string> = { draft: 'Menunggu persetujuan', terkirim: 'Terkirim', dilewati: 'Dilewati', batal: 'Batal otomatis' }

function FollowupCard({ f, onDone, onError }: { f: Followup; onDone: () => void; onError: (m: string) => void }) {
  const [pesan, setPesan] = useState(f.pesan)
  const [busy, setBusy] = useState(false)
  async function act(action: 'kirim' | 'lewati') {
    if (action === 'kirim' && !(await confirmDialog({ title: `Kirim follow-up ${f.nomor}?`, message: `Dikirim ke +${f.phone} lewat ${f.number_nama}.`, confirmLabel: 'Kirim' }))) return
    setBusy(true)
    try { await api(`/api/wa/followups/${f.id}`, { method: 'PATCH', json: { action, pesan } }); onDone() } catch (e) { onError((e as Error).message); setBusy(false) }
  }
  return (
    <div className={`pap-wa-fu ${f.status}`}>
      <div className="pap-wa-fu-head">
        <b>{f.nomor} · {f.kepada}</b>
        <span className={`pap-status ${TONE[f.status]}`}>{LABEL[f.status]}</span>
      </div>
      <small>
        Follow-up ke-{f.ke} · quotation dikirim {formatDate(f.quotation_sent)} · ke +{f.phone} lewat {f.number_nama}{f.sales_name ? ` · sales ${f.sales_name}` : ''}
        {f.sent_at ? ` · terkirim ${formatDate(f.sent_at, true)}${f.sent_name ? ` oleh ${f.sent_name}` : ''}` : ''}
        {f.replied_at ? ` · customer membalas ${formatDate(f.replied_at, true)}` : ''}{f.alasan ? ` · ${f.alasan}` : ''}
      </small>
      {f.status === 'draft' ? (
        <>
          <textarea className="pap-input" rows={3} maxLength={2000} value={pesan} onChange={(e) => setPesan(e.target.value)} aria-label={`Pesan follow-up ${f.nomor}`} />
          <div className="pap-inline-actions">
            <span className="pap-spacer" />
            <button type="button" className="pap-btn" disabled={busy} onClick={() => act('lewati')}><SkipForward /> Lewati</button>
            <button type="button" className="pap-primary-button" disabled={busy || !pesan.trim()} onClick={() => act('kirim')}><Send /> Kirim</button>
          </div>
        </>
      ) : <p className="pap-wa-fu-text">{f.pesan}</p>}
    </div>
  )
}

export function FollowupTab() {
  const [items, setItems] = useState<Followup[] | null>(null)
  const [aktif, setAktif] = useState(true)
  const [hari, setHari] = useState('3,7')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Followup[]; aktif: boolean; hari: string }>(`/api/wa/followups${status ? `?status=${status}` : ''}`)
      setItems(r.items); setAktif(r.aktif); setHari(r.hari); setError('')
    } catch (e) { setError((e as Error).message) }
  }, [status])
  // aislop-ignore-next-line react/set-state-in-effect -- memuat daftar follow-up dari server saat filter berubah
  useEffect(() => { load() }, [load])
  async function cekSekarang() {
    setBusy(true)
    try { await api('/api/wa/followups', { method: 'POST', json: {} }); load() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  async function simpan(body: { aktif?: boolean; hari?: string }) {
    try { await api('/api/wa/followups', { method: 'POST', json: body }); load() } catch (e) { setError((e as Error).message) }
  }
  const [h1, h2] = hari.split(',')
  return (
    <div className="pap-table-card">
      <div className="pap-card-head">
        <div>
          <h2><Send className="pap-inline-icon" /> Follow-up quotation</h2>
          <p>Quotation berstatus <b>Dikirim</b> yang belum dibalas customer dibuatkan draft follow-up oleh AI. Cek & edit, lalu <b>Kirim</b> atau <b>Lewati</b>. Draft batal sendiri bila customer membalas, status quotation berubah, atau penawaran kedaluwarsa. Balasan customer diberitahukan ke sales pembuat quotation.</p>
        </div>
        <button type="button" className="pap-btn" disabled={busy} onClick={cekSekarang}><RefreshCw /> {busy ? 'Mengecek...' : 'Cek sekarang'}</button>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-wa-train-auto">
        <label className="pap-ma-check"><input type="checkbox" checked={aktif} onChange={(e) => simpan({ aktif: e.target.checked })} /> Buat draft follow-up otomatis</label>
        <span>Follow-up ke-1 hari ke-</span>
        <input className="pap-input pap-wa-fu-day" inputMode="numeric" aria-label="Hari follow-up pertama" defaultValue={h1} key={`a${hari}`} onBlur={(e) => simpan({ hari: `${e.target.value},${h2}` })} />
        <span>, ke-2 hari ke-</span>
        <input className="pap-input pap-wa-fu-day" inputMode="numeric" aria-label="Hari follow-up kedua" defaultValue={h2} key={`b${hari}`} onBlur={(e) => simpan({ hari: `${h1},${e.target.value}` })} />
        <span>setelah dikirim</span>
        <span className="pap-spacer" />
        <select className="pap-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status follow-up">
          <option value="">Semua</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="pap-wa-examples">
        {(items ?? []).map((f) => <FollowupCard key={`${f.id}-${f.status}`} f={f} onDone={load} onError={setError} />)}
        {items && !items.length && <div className="pap-empty">Belum ada follow-up. Draft muncul otomatis untuk quotation Dikirim yang belum dibalas setelah hari ke-{h1}.</div>}
        {!items && !error && <div className="pap-empty">Memuat...</div>}
      </div>
    </div>
  )
}
