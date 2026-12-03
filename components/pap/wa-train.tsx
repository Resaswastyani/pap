'use client'

// "Latih AI" untuk AI Agent WhatsApp: contoh balasan asli tim PAP yang ditiru AI (koreksi, balasan tim, impor chat, manual).
import { useCallback, useEffect, useState } from 'react'
import { GraduationCap, Pencil, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import { api, confirmDialog, Field, Modal, Notice } from './ui'

type Example = { id: number; pertanyaan: string; balasan: string; sumber: 'koreksi' | 'tim' | 'impor' | 'manual'; catatan: string | null; aktif: boolean; created_at: string; created_name: string | null }
type Counts = Record<string, { total: number; aktif: number }>
type Auto = { aktif: boolean; terakhir: string | null; hasil: number }
const SUMBER: Record<string, string> = { koreksi: 'Koreksi', tim: 'Balasan tim', impor: 'Impor chat', manual: 'Manual' }
const TONE: Record<string, string> = { koreksi: 'success', tim: 'info', impor: 'neutral', manual: 'warning' }

// Simpan contoh (dari inbox: koreksi balasan AI / jadikan balasan tim sebagai contoh, atau tambah manual)
export function ExampleDialog({ title, pertanyaan, balasan, sumber, item, onClose, onSaved }: {
  title: string; pertanyaan?: string; balasan?: string; sumber: 'koreksi' | 'tim' | 'manual'; item?: Example; onClose: () => void; onSaved?: () => void
}) {
  const [q, setQ] = useState(item?.pertanyaan ?? pertanyaan ?? '')
  const [a, setA] = useState(item?.balasan ?? balasan ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      if (item) await api(`/api/wa/examples/${item.id}`, { method: 'PATCH', json: { pertanyaan: q, balasan: a }, toast: 'Contoh diperbarui.' })
      else await api('/api/wa/examples', { method: 'POST', json: { pertanyaan: q, balasan: a, sumber } })
      onSaved?.(); onClose()
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <Modal title={title} subtitle="AI akan meniru gaya balasan ini untuk pesan yang mirip" wide onClose={onClose}
      footer={<><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button className="pap-primary-button" form="pap-wa-example" disabled={busy || !q.trim() || !a.trim()}>{busy ? 'Menyimpan...' : 'Simpan contoh'}</button></>}>
      <form id="pap-wa-example" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <Field label="Pesan customer" full><textarea className="pap-input" rows={3} maxLength={2000} value={q} onChange={(e) => setQ(e.target.value)} placeholder="mis. kak plastik HD 40x60 ready?" /></Field>
        <Field label={sumber === 'koreksi' ? 'Balasan yang seharusnya (perbaiki di sini)' : 'Balasan yang benar'} full>
          <textarea className="pap-input" rows={4} maxLength={3000} value={a} onChange={(e) => setA(e.target.value)} placeholder="Tulis seperti tim PAP membalas di WhatsApp" />
        </Field>
        <p className="pap-muted pap-ta-hint">Tips: tulis persis seperti tim membalas (singkat, sapaan, emoji secukupnya). Harga / tanggal di contoh tidak dipakai untuk customer lain.</p>
      </form>
    </Modal>
  )
}

// Impor export chat WhatsApp (.txt): pilih nama pengirim tim PAP, pratinjau pasangan pesan -> balasan, lalu impor
function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [preview, setPreview] = useState<{ senders: string[]; pap: string; total: number; contoh: { pertanyaan: string; balasan: string }[] } | null>(null)
  const [pap, setPap] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const check = useCallback(async (text: string, name: string) => {
    setBusy(true)
    try {
      const r = await api<NonNullable<typeof preview>>('/api/wa/examples', { method: 'POST', json: { impor: text, pap: name, preview: true }, toast: false })
      setPreview(r); setPap(r.pap); setError('')
    } catch (e) { setError((e as Error).message); setPreview(null) } finally { setBusy(false) }
  }, [])
  async function pick(f: File | undefined) {
    if (!f) return
    if (f.size > 5 * 1024 * 1024) { setError('File maksimal 5 MB.'); return }
    const text = await f.text()
    setFile({ name: f.name, text })
    check(text, '')
  }
  async function impor() {
    if (!file) return
    setBusy(true)
    try { await api('/api/wa/examples', { method: 'POST', json: { impor: file.text, pap, catatan: file.name } }); onDone() } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <Modal title="Impor chat WhatsApp" subtitle="Ambil contoh balasan asli tim dari export chat" wide onClose={onClose}
      footer={<><span className="pap-muted">{preview ? `${preview.total} pasangan pesan → balasan` : ''}</span><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="button" className="pap-primary-button" disabled={busy || !preview?.total || !pap} onClick={impor}>{busy ? 'Memproses...' : 'Impor'}</button></>}>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <p className="pap-muted">Di WhatsApp HP: buka chat customer › ⋮ › Lainnya › <b>Ekspor chat</b> › <b>Tanpa media</b>, lalu unggah file .txt (atau .zip yang sudah diekstrak) di sini.</p>
      <label className="pap-btn"><Upload /> {file ? file.name : 'Pilih file .txt'}<input type="file" hidden accept=".txt,text/plain" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} /></label>
      {preview && (
        <div className="pap-wa-train-preview">
          <Field label="Nama pengirim tim PAP di chat ini">
            <select className="pap-select" value={pap} onChange={(e) => { setPap(e.target.value); if (file) check(file.text, e.target.value) }}>
              <option value="">— pilih —</option>{preview.senders.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          {preview.contoh.map((c, i) => (
            <div key={i} className="pap-wa-example">
              <p><b>Customer:</b> {c.pertanyaan}</p>
              <p><b>PAP:</b> {c.balasan}</p>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

export function TrainTab() {
  const [items, setItems] = useState<Example[] | null>(null)
  const [counts, setCounts] = useState<Counts>({})
  const [auto, setAuto] = useState<Auto | null>(null)
  const [learning, setLearning] = useState(false)
  const [q, setQ] = useState('')
  const [sumber, setSumber] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Example | null>(null)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams()
      if (q.trim()) p.set('q', q.trim())
      if (sumber) p.set('sumber', sumber)
      const r = await api<{ items: Example[]; counts: Counts; otomatis: Auto }>(`/api/wa/examples?${p}`)
      setItems(r.items); setCounts(r.counts); setAuto(r.otomatis); setError('')
    } catch (e) { setError((e as Error).message) }
  }, [q, sumber])
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])
  async function learnNow() {
    setLearning(true)
    try { await api('/api/wa/examples', { method: 'POST', json: { pelajari: true } }); load() } catch (e) { setError((e as Error).message) } finally { setLearning(false) }
  }
  async function setOtomatis(on: boolean) {
    try { await api('/api/wa/examples', { method: 'POST', json: { otomatis: on } }); load() } catch (e) { setError((e as Error).message) }
  }
  async function toggle(x: Example) {
    try { await api(`/api/wa/examples/${x.id}`, { method: 'PATCH', json: { aktif: !x.aktif }, toast: false }); load() } catch (e) { setError((e as Error).message) }
  }
  async function remove(x: Example) {
    if (!(await confirmDialog({ title: 'Hapus contoh ini?', message: 'AI tidak lagi meniru contoh ini.', confirmLabel: 'Hapus', tone: 'danger' }))) return
    try { await api(`/api/wa/examples/${x.id}`, { method: 'DELETE' }); load() } catch (e) { setError((e as Error).message) }
  }
  const total = Object.values(counts).reduce((n, c) => n + c.aktif, 0)
  return (
    <div className="pap-table-card">
      <div className="pap-card-head">
        <div>
          <h2><GraduationCap className="pap-inline-icon" /> Latih AI dengan balasan asli tim</h2>
          <p>Setiap chat masuk, AI mencari contoh yang paling mirip lalu meniru gaya balasannya. Tambah contoh dengan <b>Perbaiki</b> pada balasan AI di Inbox, <b>Jadikan contoh</b> pada balasan tim, impor chat WhatsApp, atau tulis manual. {total} contoh aktif.</p>
        </div>
        <div className="pap-inline-actions">
          <button type="button" className="pap-btn" onClick={() => setImporting(true)}><Upload /> Impor chat (.txt)</button>
          <button type="button" className="pap-primary-button" onClick={() => setAdding(true)}><Plus /> Tambah contoh</button>
        </div>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {auto && (
        <div className="pap-wa-train-auto">
          <label className="pap-ma-check"><input type="checkbox" checked={auto.aktif} onChange={(e) => setOtomatis(e.target.checked)} /> Belajar otomatis tiap hari (01.00 WIB) dari balasan tim di Inbox / HP</label>
          <small>{auto.terakhir ? `Terakhir ${auto.terakhir}: ${auto.hasil} contoh baru` : 'Belum pernah berjalan'}</small>
          <span className="pap-spacer" />
          <button type="button" className="pap-btn" disabled={learning} onClick={learnNow}><RefreshCw /> {learning ? 'Mempelajari...' : 'Pelajari sekarang'}</button>
        </div>
      )}
      <div className="pap-filters">
        <label className="pap-filter-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari pesan / balasan..." /></label>
        <select className="pap-select" value={sumber} onChange={(e) => setSumber(e.target.value)} aria-label="Sumber contoh">
          <option value="">Semua sumber</option>{Object.entries(SUMBER).map(([k, v]) => <option key={k} value={k}>{v}{counts[k] ? ` (${counts[k].total})` : ''}</option>)}
        </select>
      </div>
      <div className="pap-wa-examples">
        {(items ?? []).map((x) => (
          <div key={x.id} className={`pap-wa-example ${x.aktif ? '' : 'off'}`}>
            <p><b>Customer:</b> {x.pertanyaan}</p>
            <p><b>PAP:</b> {x.balasan}</p>
            <div className="pap-wa-example-foot">
              <span className={`pap-status ${TONE[x.sumber]}`}>{SUMBER[x.sumber]}</span>
              <small>{[x.catatan, x.created_name, x.created_at].filter(Boolean).join(' · ')}</small>
              <span className="pap-spacer" />
              <label className="pap-ma-check"><input type="checkbox" checked={x.aktif} onChange={() => toggle(x)} /> Aktif</label>
              <button type="button" className="pap-icon-button" onClick={() => setEditing(x)} aria-label="Ubah contoh"><Pencil /></button>
              <button type="button" className="pap-icon-button" onClick={() => remove(x)} aria-label="Hapus contoh"><Trash2 /></button>
            </div>
          </div>
        ))}
        {items && !items.length && <div className="pap-empty">Belum ada contoh. Mulai dengan impor chat WhatsApp asli tim atau koreksi balasan AI di Inbox.</div>}
        {!items && !error && <div className="pap-empty">Memuat...</div>}
      </div>
      {adding && <ExampleDialog title="Tambah contoh balasan" sumber="manual" onClose={() => setAdding(false)} onSaved={load} />}
      {editing && <ExampleDialog title="Ubah contoh balasan" sumber={editing.sumber === 'koreksi' ? 'koreksi' : 'manual'} item={editing} onClose={() => setEditing(null)} onSaved={load} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={() => { setImporting(false); load() }} />}
    </div>
  )
}
