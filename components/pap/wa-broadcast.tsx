'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock, Gauge, Megaphone, Paperclip, Pause, Play, Plus, Send, Shuffle, Sparkles, UserX, Users, X } from 'lucide-react'
import { api, confirmDialog, Field, formatDate, Modal, Notice } from './ui'
import { LampiranPicker, pastedFile, sendable, toLampiran, type Lampiran } from './wa-agent-parts'
import type { WaNum } from './wa-agent'

// Tab Broadcast: broadcast / sapa prospek yang aman untuk nomor WhatsApp
// (hanya nomor yang diizinkan, jam kerja, kuota per nomor termasuk pesan dari HP, penerima dipilih dari kontak yang pernah chat).
type BcRow = {
  id: number; number_nama: string; jenis: 'broadcast' | 'sapa'; personalisasi: number; nama: string; pesan: string; lampiran_nama: string | null
  target: { label?: string | null; utm_source?: string | null; hanya_customer?: boolean; pilihan?: number | null }
  status: string; total: number; terkirim: number; gagal: number; created_at: string; created_name: string | null; finished_at: string | null
}
type Labels = Record<string, string>
export type Kantor = { buka: boolean; lanjut: string }

const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
// "2026-12-03 14:45:50" (WIB) -> "14.45" bila hari ini, selain itu "Jum 09.00"
function kapan(at: string | Date) {
  const d = typeof at === 'string' ? new Date(`${at.replace(' ', 'T')}+07:00`) : at
  const w = new Date(d.getTime() + 7 * 3600e3), now = new Date(Date.now() + 7 * 3600e3)
  const jam = `${String(w.getUTCHours()).padStart(2, '0')}.${String(w.getUTCMinutes()).padStart(2, '0')}`
  return w.toISOString().slice(0, 10) === now.toISOString().slice(0, 10) ? jam : `${HARI[w.getUTCDay()]} ${jam}`
}

export function broadcastInfo(n: WaNum) {
  const b = n.broadcast
  if (!b) return ''
  const u = b.usage
  const pakai = u ? `${u.jam}/${b.kuota_jam} per jam · ${u.hari}/${b.kuota_hari} per 24 jam${u.hp ? ` (${u.hp} dari HP)` : ''}` : ''
  if (!b.boleh) return 'Tidak dipakai broadcast'
  return [b.siap ? 'Siap kirim' : `${b.alasan}${b.sampai ? ` · lanjut ${kapan(b.sampai)}` : ''}`, pakai].filter(Boolean).join(' · ')
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0
  return (
    <div className="pap-bc-meter">
      <div><span>{label}</span><b>{used}<small>/{max}</small></b></div>
      <i><em className={pct >= 100 ? 'full' : pct >= 80 ? 'high' : ''} style={{ width: `${pct}%` }} /></i>
    </div>
  )
}

// Kartu status satu nomor: siap / menunggu / dijeda, pemakaian kuota per jam & 24 jam
function NumberStatus({ n }: { n: WaNum }) {
  const b = n.broadcast
  const putus = !!n.connection && n.connection !== 'open'
  const state = !b?.boleh ? 'off' : putus ? 'wait' : b.siap ? 'ok' : b.alasan?.includes('beruntun') ? 'stop' : 'wait'
  const badge = !b?.boleh ? 'Tidak dipakai' : putus ? 'Belum tersambung' : { off: '', ok: 'Siap kirim', wait: 'Menunggu', stop: 'Dijeda' }[state]
  return (
    <div className={`pap-bc-num ${state}`}>
      <div className="pap-bc-num-head">
        <div><b>{n.nama}</b><small>{n.phone ? `+${n.phone}` : 'Nomor belum ditautkan'}</small></div>
        <span className="pap-bc-badge"><i />{badge}</span>
      </div>
      {b?.boleh ? (
        <>
          <Meter label="1 jam terakhir" used={b.usage?.jam ?? 0} max={b.kuota_jam} />
          <Meter label="24 jam terakhir" used={b.usage?.hari ?? 0} max={b.kuota_hari} />
          <p className="pap-bc-num-foot">
            {putus ? 'Scan QR di Koneksi & pengaturan agar bisa mengirim' : state === 'ok' ? `Sisa ${Math.max(0, Math.min(b.kuota_jam - (b.usage?.jam ?? 0), b.kuota_hari - (b.usage?.hari ?? 0)))} pesan jam ini` : `${b.alasan}${b.sampai ? ` · lanjut ${kapan(b.sampai)}` : ''}`}
            {b.usage?.hp ? ` · ${b.usage.hp} dari HP` : ''}
          </p>
        </>
      ) : <p className="pap-bc-num-foot">Aktifkan &quot;Boleh dipakai broadcast&quot; di Koneksi & pengaturan.</p>}
    </div>
  )
}

const STATUS: Record<string, [string, string]> = { draft: ['Draft', 'neutral'], berjalan: ['Berjalan', 'info'], selesai: ['Selesai', 'success'], dibatalkan: ['Dibatalkan', 'neutral'] }

// aislop-ignore-next-line complexity/function-too-long -- tabel broadcast + status nomor + aksi mulai / jeda / batal / kirim uji dalam satu komponen
export function Broadcasts({ numbers, labels, jamKerja, kantor }: { numbers: WaNum[]; labels: Labels; jamKerja: string; kantor: Kantor | null }) {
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
    if (action === 'mulai' && !(await confirmDialog({ title: `Kirim broadcast "${b.nama}"?`, message: `${b.total} penerima. Dikirim bertahap hanya di jam kerja (${jamKerja}) dan dalam kuota nomor; sisanya otomatis dilanjutkan di jam / hari berikutnya.`, confirmLabel: 'Mulai kirim' }))) return
    if (action === 'batal' && !(await confirmDialog({ title: `Batalkan broadcast "${b.nama}"?`, message: 'Pesan yang belum terkirim tidak akan dikirim.', confirmLabel: 'Batalkan', tone: 'danger' }))) return
    try { await api(`/api/wa/broadcasts/${b.id}`, { method: 'PATCH', json: { action } }); load() } catch (e) { setError((e as Error).message) }
  }
  const target = (b: BcRow) => [
    b.target.pilihan ? `${b.target.pilihan} kontak dipilih` : b.target.label ? labels[b.target.label] : 'Semua kontak',
    b.target.utm_source && `UTM ${b.target.utm_source}`, b.target.hanya_customer && 'hanya customer',
  ].filter(Boolean).join(' · ')
  const aktif = numbers.filter((n) => n.aktif)
  return (
    <div className="pap-bc">
      <div className="pap-table-card">
        <div className="pap-card-head">
          <div><h2><Megaphone className="pap-inline-icon" /> Broadcast & sapa prospek</h2><p>Kirim info atau sapa ulang kontak yang pernah chat. Dikirim bertahap agar nomor WhatsApp tetap aman.</p></div>
          <button className="pap-primary-button" onClick={() => setCreating(true)}><Plus /> Broadcast baru</button>
        </div>
        <div className="pap-bc-rules">
          <span className={`pap-bc-rule ${kantor ? (kantor.buka ? 'open' : 'closed') : ''}`}>
            <Clock /><span><b>{kantor ? (kantor.buka ? 'Sedang jam kerja' : `Di luar jam kerja · lanjut ${kapan(kantor.lanjut)}`) : 'Jam kerja'}</b><small>{jamKerja} WIB</small></span>
          </span>
          <span className="pap-bc-rule"><Gauge /><span><b>Kuota per nomor</b><small>Pesan dari HP ikut dihitung</small></span></span>
          <span className="pap-bc-rule"><Shuffle /><span><b>Jeda acak antar pesan</b><small>Tidak terlihat seperti robot</small></span></span>
          <span className="pap-bc-rule"><UserX /><span><b>Balas STOP dihormati</b><small>Kontak STOP otomatis dilewati</small></span></span>
        </div>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-bc-nums">{aktif.map((n) => <NumberStatus key={n.id} n={n} />)}</div>
      </div>

      <div className="pap-table-card">
        <div className="pap-card-head"><div><h2>Riwayat broadcast</h2><p>Draft dikirim setelah tombol Mulai ditekan. Coba dulu dengan Kirim uji ke nomor sendiri.</p></div></div>
        {items && !items.length ? (
          <div className="pap-bc-empty">
            <span><Megaphone /></span>
            <b>Belum ada broadcast</b>
            <p>Buat broadcast pertama: pilih nomor pengirim, tulis pesan, lalu pilih penerima dari kontak yang pernah chat.</p>
            <button className="pap-primary-button" onClick={() => setCreating(true)}><Plus /> Buat broadcast</button>
          </div>
        ) : (
          <div className="pap-table-wrap">
            <table className="pap-bc-table">
              <thead><tr><th>Broadcast</th><th>Pengirim & penerima</th><th>Progres</th><th>Status</th><th aria-label="Aksi" /></tr></thead>
              <tbody>
                {(items ?? []).map((b) => {
                  const pct = b.total ? Math.round(((b.terkirim + b.gagal) / b.total) * 100) : 0
                  const [st, tone] = STATUS[b.status] ?? [b.status, 'warning']
                  return (
                    <tr key={b.id}>
                      <td>
                        <div className="pap-bc-title"><b>{b.nama}</b>{b.jenis === 'sapa' && <span className="pap-bc-chip">Sapa prospek</span>}{!!b.personalisasi && <span className="pap-bc-chip ai"><Sparkles /> AI</span>}</div>
                        <div className="pap-cell-sub pap-bc-preview">{b.lampiran_nama && <><Paperclip className="pap-inline-icon" /> {b.lampiran_nama} · </>}{b.pesan}</div>
                        <div className="pap-cell-sub">{b.created_name} · {formatDate(b.created_at, true)}</div>
                      </td>
                      <td><b className="pap-bc-from">{b.number_nama}</b><div className="pap-cell-sub">{target(b)}</div></td>
                      <td className="pap-bc-prog">
                        <div><b>{b.terkirim}</b><small>/{b.total} terkirim</small>{b.gagal ? <small className="pap-bc-fail"> · {b.gagal} gagal</small> : null}</div>
                        <i><em style={{ width: `${pct}%` }} /></i>
                      </td>
                      <td><span className={`pap-status ${tone}`}>{st}</span></td>
                      <td>
                        <div className="pap-inline-actions pap-bc-actions">
                          <button type="button" className="pap-btn" onClick={() => setUji(b)} title="Kirim isi broadcast ini ke satu nomor untuk dicek dulu"><Send /> Uji</button>
                          {b.status === 'draft' && <button type="button" className="pap-primary-button" onClick={() => act(b, 'mulai')}><Play /> Mulai</button>}
                          {b.status === 'berjalan' && <button type="button" className="pap-btn" onClick={() => act(b, 'jeda')}><Pause /> Jeda</button>}
                          {(b.status === 'draft' || b.status === 'berjalan') && <button type="button" className="pap-btn danger" onClick={() => act(b, 'batal')} title="Batalkan broadcast"><X /></button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!items && <div className="pap-empty">Memuat...</div>}
          </div>
        )}
      </div>
      {uji && <BroadcastTest b={uji} onClose={() => setUji(null)} />}
      {creating && <BroadcastForm numbers={numbers} labels={labels} onClose={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}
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

// aislop-ignore-next-line complexity/function-too-long -- form broadcast: nomor, jenis, pesan, lampiran, penerima (filter atau pilihan)
function BroadcastForm({ numbers, labels, onClose, onDone }: { numbers: WaNum[]; labels: Labels; onClose: () => void; onDone: () => void }) {
  const senders = numbers.filter((n) => n.aktif && n.broadcast?.boleh)
  const [v, setV] = useState({ number_id: senders[0]?.id ?? 0, jenis: 'broadcast' as 'broadcast' | 'sapa', nama: '', pesan: '', personalisasi: false, label: '', utm_source: '', hanya_customer: false })
  const [pilihan, setPilihan] = useState<number[] | null>(null)
  const [picking, setPicking] = useState(false)
  const [total, setTotal] = useState<number | null>(null)
  const [file, setFile] = useState<Lampiran | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sender = senders.find((n) => n.id === v.number_id)
  useEffect(() => {
    if (pilihan) return
    const t = setTimeout(() => {
      // Hanya menghitung penerima (tidak menyimpan): tanpa toast
      api<{ total: number }>('/api/wa/broadcasts', { method: 'POST', json: { ...v, preview: true }, toast: false }).then((r) => setTotal(r.total)).catch(() => setTotal(null))
    }, 300)
    return () => clearTimeout(t)
  }, [v.number_id, v.label, v.utm_source, v.hanya_customer, pilihan]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = pilihan ? pilihan.length : total
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api('/api/wa/broadcasts', { method: 'POST', json: { ...v, contact_ids: pilihan ?? undefined, lampiran: sendable(file) } }); onDone() } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  const kuotaHari = sender?.broadcast?.kuota_hari ?? 0
  return (
    <Modal title="Broadcast baru" subtitle="Disimpan sebagai draft; kirim dengan tombol Mulai" wide onClose={onClose}
      footer={<><span className="pap-muted">{count === null ? '' : `${count} penerima${kuotaHari && count > kuotaHari ? ` · ±${Math.ceil(count / kuotaHari)} hari kirim (kuota ${kuotaHari}/hari)` : ''}`}</span><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button className="pap-primary-button" form="pap-wa-bc" disabled={busy || !count || !sender}>{busy ? 'Menyimpan...' : 'Simpan draft'}</button></>}>
      <form id="pap-wa-bc" onSubmit={save} onPaste={(e) => { const f = pastedFile(e); if (f) { e.preventDefault(); toLampiran(f).then(setFile).catch((err) => setError((err as Error).message)) } }}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        {!senders.length && <Notice>Belum ada nomor yang diizinkan untuk broadcast. Aktifkan &quot;Boleh dipakai broadcast&quot; di Koneksi & pengaturan.</Notice>}
        <div className="pap-form-grid">
          <Field label="Kirim dari nomor *">
            <select className="pap-select" required value={v.number_id || ''} onChange={(e) => { setV({ ...v, number_id: Number(e.target.value) }); setPilihan(null) }}>
              {senders.map((n) => <option key={n.id} value={n.id}>{n.nama}{n.phone ? ` (+${n.phone})` : ''}</option>)}
            </select>
            {sender && <small className="pap-hint">{broadcastInfo(sender)}</small>}
          </Field>
          <Field label="Jenis">
            <select className="pap-select" value={v.jenis} onChange={(e) => setV({ ...v, jenis: e.target.value as 'broadcast' | 'sapa' })}>
              <option value="broadcast">Broadcast (info / promo)</option><option value="sapa">Sapa prospek (menyapa ulang)</option>
            </select>
          </Field>
        </div>
        <Field label="Nama broadcast *"><input className="pap-input" required maxLength={150} value={v.nama} onChange={(e) => setV({ ...v, nama: e.target.value })} placeholder={v.jenis === 'sapa' ? 'mis. Sapa prospek Desember' : 'mis. Promo kantong HD Desember'} /></Field>
        <Field label={file ? 'Pesan / keterangan lampiran' : 'Pesan *'} full><textarea className="pap-input" required={!file} rows={5} maxLength={3000} value={v.pesan} onChange={(e) => setV({ ...v, pesan: e.target.value })} placeholder="Halo {nama}, ... (link boleh ditulis langsung, mis. https://...)" /></Field>
        <label className="pap-ma-check"><input type="checkbox" checked={v.personalisasi} onChange={(e) => setV({ ...v, personalisasi: e.target.checked })} /> Personalisasi AI: kalimat ditulis ulang sedikit berbeda untuk tiap penerima (isi, angka & link tetap sama) agar tidak terlihat seperti pesan massal</label>
        <Field label="Lampiran (opsional)" full>
          <LampiranPicker value={file} onChange={setFile} onError={setError} disabled={busy} />
          <small className="pap-hint">Semua format (gambar, PDF, Word, Excel, video, ...) maks 15 MB. Screenshot: salin lalu tekan Ctrl+V di form ini.</small>
        </Field>
        <div className="pap-wa-recip">
          <b><Users className="pap-inline-icon" /> Penerima</b>
          {pilihan
            ? <span>{pilihan.length} kontak dipilih <button type="button" className="pap-link-button" onClick={() => setPilihan(null)}>pakai filter saja</button></span>
            : <span className="pap-muted">Semua kontak sesuai filter di bawah, atau pilih satu per satu.</span>}
          <span className="pap-spacer" />
          <button type="button" className="pap-btn" disabled={!sender} onClick={() => setPicking(true)}><Users /> Pilih penerima</button>
        </div>
        {!pilihan && (
          <>
            <div className="pap-form-grid">
              <Field label="Label chat"><select className="pap-select" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })}><option value="">Semua</option>{Object.entries(labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Sumber UTM"><input className="pap-input" value={v.utm_source} onChange={(e) => setV({ ...v, utm_source: e.target.value })} placeholder="mis. instagram (kosong = semua)" /></Field>
            </div>
            <label className="pap-ma-check"><input type="checkbox" checked={v.hanya_customer} onChange={(e) => setV({ ...v, hanya_customer: e.target.checked })} /> Hanya kontak yang sudah jadi customer (Accurate)</label>
          </>
        )}
        <p className="pap-muted pap-ta-hint">Setiap pesan otomatis diberi baris &quot;Balas STOP bila tidak ingin menerima info ini&quot;.</p>
      </form>
      {picking && sender && <RecipientPicker number={sender} labels={labels} initial={pilihan ?? []} onClose={() => setPicking(false)} onPick={(ids) => { setPilihan(ids); setPicking(false) }} />}
    </Modal>
  )
}

type Cand = { id: number; phone: string; nama: string; label: string | null; terakhir: string | null; customer: string | null; prospek: string | null; prospek_status: string | null; sektor: string | null; crm: string | null }
const JENIS_KONTAK: Record<string, string> = { customer: 'Customer', prospek: 'Prospek', baru: 'Kontak baru (belum customer / prospek)' }
const CRM: Record<string, string> = { pelanggan: 'Pelanggan aktif (≥2 order)', pembeli: 'Pembeli aktif (1 order)', nonaktif: 'Customer tidak aktif', prospek: 'Customer belum order' }
const CRM_TAMPIL: Record<string, string> = { ...CRM, pelanggan_nonaktif: 'Pelanggan tidak aktif', pembeli_nonaktif: 'Pembeli tidak aktif' }

// Pilih penerima dari kontak yang pernah chat ke nomor pengirim, dengan filter data SIMPAP
// aislop-ignore-next-line complexity/function-too-long -- filter + daftar centang penerima dalam satu dialog
function RecipientPicker({ number, labels, initial, onClose, onPick }: { number: WaNum; labels: Labels; initial: number[]; onClose: () => void; onPick: (ids: number[]) => void }) {
  const [f, setF] = useState({ q: '', label: '', jenis: '', sektor: '', crm: '', diam: '' })
  const [rows, setRows] = useState<Cand[] | null>(null)
  const [sel, setSel] = useState<Set<number>>(() => new Set(initial))
  const [error, setError] = useState('')
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ number_id: String(number.id), ...Object.fromEntries(Object.entries(f).filter(([, x]) => x)) })
      api<{ items: Cand[] }>(`/api/wa/broadcasts/candidates?${p}`).then((r) => { setRows(r.items); setError('') }).catch((e) => setError((e as Error).message))
    }, 300)
    return () => clearTimeout(t)
  }, [f, number.id])
  const sektors = useMemo(() => [...new Set((rows ?? []).map((r) => r.sektor).filter(Boolean) as string[])].sort(), [rows])
  const shown = rows ?? []
  const allOn = shown.length > 0 && shown.every((r) => sel.has(r.id))
  function toggleAll() {
    const next = new Set(sel)
    for (const r of shown) { if (allOn) next.delete(r.id); else next.add(r.id) }
    setSel(next)
  }
  function toggle(id: number) {
    const next = new Set(sel)
    if (next.has(id)) next.delete(id); else next.add(id)
    setSel(next)
  }
  const kuota = number.broadcast?.kuota_hari ?? 0
  return (
    <Modal title="Pilih penerima" subtitle={`Kontak yang pernah chat ke ${number.nama} dan tidak membalas STOP`} wide onClose={onClose}
      footer={<><span className="pap-muted">{sel.size} dipilih{kuota && sel.size > kuota ? ` · dikirim bertahap ±${Math.ceil(sel.size / kuota)} hari (kuota ${kuota}/hari)` : ''}</span><span className="pap-spacer" /><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button type="button" className="pap-primary-button" disabled={!sel.size} onClick={() => onPick([...sel])}>Pakai {sel.size} penerima</button></>}>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-wa-pick-filter">
        <input className="pap-input" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Cari nama / nomor / perusahaan" />
        <select className="pap-select" value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value })}><option value="">Semua kontak</option>{Object.entries(JENIS_KONTAK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="pap-select" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })}><option value="">Semua label</option>{Object.entries(labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="pap-select" value={f.crm} onChange={(e) => setF({ ...f, crm: e.target.value })}><option value="">Semua status CRM</option>{Object.entries(CRM).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="pap-select" value={f.sektor} onChange={(e) => setF({ ...f, sektor: e.target.value })}><option value="">Semua sektor</option>{sektors.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select className="pap-select" value={f.diam} onChange={(e) => setF({ ...f, diam: e.target.value })}>
          <option value="">Kapan pun terakhir chat</option><option value="7">Tidak chat ≥ 7 hari</option><option value="30">Tidak chat ≥ 30 hari</option><option value="90">Tidak chat ≥ 90 hari</option>
        </select>
      </div>
      <div className="pap-table-wrap pap-wa-pick">
        <table>
          <thead><tr><th><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Pilih semua" /></th><th>Kontak</th><th>Data SIMPAP</th><th>Terakhir chat</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} onClick={() => toggle(r.id)}>
                <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} aria-label={`Pilih ${r.nama}`} /></td>
                <td><b>{r.nama}</b><div className="pap-cell-sub">+{r.phone}{r.label ? ` · ${labels[r.label] ?? r.label}` : ''}</div></td>
                <td className="pap-cell-sub">{[r.customer ? `Customer ${r.customer}` : r.prospek ? `Prospek ${r.prospek}${r.prospek_status ? ` (${r.prospek_status})` : ''}` : 'Kontak baru', r.sektor, r.crm && (CRM_TAMPIL[r.crm] ?? r.crm)].filter(Boolean).join(' · ')}</td>
                <td className="pap-cell-sub">{r.terakhir ? formatDate(r.terakhir) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && !rows.length && <div className="pap-empty">Tidak ada kontak yang cocok.</div>}
        {!rows && <div className="pap-empty">Memuat...</div>}
      </div>
    </Modal>
  )
}
