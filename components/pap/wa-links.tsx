'use client'

// Tab "Link UTM" AI Agent WhatsApp: link pelacak /wa/<kode> per nomor dengan UTM, klik & chat yang masuk.
import { useCallback, useEffect, useState } from 'react'
import { Copy, Plus } from 'lucide-react'
import { api, Field, Modal, Notice } from './ui'
import type { WaNum } from './wa-agent'

// ---------- Link UTM ----------
type LinkRow = { id: number; number_nama: string; code: string; nama: string; utm_source: string; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null; pesan_awal: string | null; klik: number; chat: number; jadi_crm: number; aktif: boolean; url: string; created_at: string }
export function Links({ numbers }: { numbers: WaNum[] }) {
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

