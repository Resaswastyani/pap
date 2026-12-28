'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Pencil, Save, X } from 'lucide-react'
import type { SimData, Simulasi } from '@/lib/price-simulator'
import { BAHAN, denganPpn, formatIndeks, hitung, kalkulatorOf, SIM_STATUS, type Bahan } from '@/lib/price-simulator-calc'
import type { UserProfile } from '@/lib/users'
import { formatNumber } from './accurate'
import { ProspectSelect, type ProspectOption } from './marketing'
import { AcuanBlocks, AcuanForm, HasilTable, NAMA_KALKULATOR, SimBadge, toInput, toNum } from './price-simulator-parts'
import { CustomerSelect, type CustomerOption } from './product-page'
import { api, askReason, confirmDialog, Field, formatDate, Modal, Notice, Pager, RowActions, usePaged } from './ui'

type Draft = {
  id: number | null; nomor: string; bahan: Bahan; mode: 'prospek' | 'customer'; prospect: ProspectOption | null; customer: CustomerOption | null
  produk: string; lebar: string; tebal: string; jumlah: string | null; ppn: boolean; harga: (number | null)[]; catatan: string
}
const UKURAN: Record<Bahan, { lebar: string; tebal: string }> = { hd: { lebar: '18,5', tebal: '0,05' }, pe: { lebar: '18,5', tebal: '0,05' }, pp: { lebar: '16', tebal: '0,035' } }
const KOSONG = [null, null, null, null, null]
const baru = (bahan: Bahan): Draft => ({ id: null, nomor: '', bahan, mode: 'prospek', prospect: null, customer: null, produk: '', ...UKURAN[bahan], jumlah: null, ppn: false, harga: KOSONG, catatan: '' })
const dariSimulasi = (s: Simulasi): Draft => ({
  id: s.id, nomor: s.nomor, bahan: s.bahan, mode: s.prospect_id ? 'prospek' : 'customer',
  prospect: s.prospect_id ? { id: s.prospect_id, nama_usaha: s.nama_customer, kota: null, kontak_nama: null, alamat: null, status: 'baru' as ProspectOption['status'] } : null,
  customer: !s.prospect_id && s.customer_id ? { id: s.customer_id, name: s.nama_customer, customer_no: null, bill_city: null } : null,
  produk: s.nama_produk ?? '', jumlah: String(s.jumlah_order), lebar: toInput(s.lebar), tebal: toInput(s.tebal), ppn: s.include_ppn, harga: s.harga, catatan: s.catatan ?? '',
})

function Kalkulator({ data, draft, onDraft, onAcuan, onSaved }: { data: SimData; draft: Draft; onDraft: (d: Draft) => void; onAcuan: () => void; onSaved: (s: Simulasi) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (change: Partial<Draft>) => onDraft({ ...draft, ...change })
  const kode = kalkulatorOf(draft.bahan)
  const acuan = data.acuan[kode]
  const biji = data.biji[draft.bahan]
  const lebar = toNum(draft.lebar)
  const tebal = toNum(draft.tebal)
  // null = belum diketik: memakai jumlah order awal dari acuan
  const jumlah = draft.jumlah === null ? acuan.jumlah_order : Number(draft.jumlah)
  const hasil = biji && lebar > 0 && tebal > 0 && jumlah > 0 ? hitung(acuan, biji.harga, { lebar, tebal, jumlah_order: jumlah, include_ppn: draft.ppn, harga: draft.harga }, kode) : null
  const boleh = draft.id ? data.can.update : data.can.create
  const target = draft.mode === 'prospek' ? { prospect_id: draft.prospect?.id } : { customer_id: draft.customer?.id }
  const siap = !!hasil && !!draft.produk.trim() && hasil.indeksMin !== null && !!(target.prospect_id ?? target.customer_id)

  // Ukuran contoh ikut berganti antar HD/PE dan PP selama belum diubah
  function pilihBahan(bahan: Bahan) {
    const asli = draft.lebar === UKURAN[draft.bahan].lebar && draft.tebal === UKURAN[draft.bahan].tebal
    set({ bahan, ...(asli ? UKURAN[bahan] : {}) })
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const json = { bahan: draft.bahan, ...target, nama_produk: draft.produk, lebar: draft.lebar, tebal: draft.tebal, jumlah_order: jumlah, include_ppn: draft.ppn, harga: draft.harga, catatan: draft.catatan }
      const res = await api<{ item: Simulasi }>(draft.id ? `/api/price-simulator/${draft.id}` : '/api/price-simulator', { method: draft.id ? 'PUT' : 'POST', json })
      onSaved(res.item)
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <section className="pap-table-card pap-sim-card">
      <div className="pap-card-head">
        <div><h2>{draft.id ? `Ubah ${draft.nomor}` : 'Kalkulator'} {NAMA_KALKULATOR[kode]}</h2><p>Standar berdasarkan biji ori. Blok kuning hanya bisa diubah Super Admin.</p></div>
        <div className="pap-segmented">
          {BAHAN.map((b) => <button key={b} type="button" aria-pressed={draft.bahan === b} className={draft.bahan === b ? 'active' : ''} onClick={() => pilihBahan(b)}>{b.toUpperCase()}</button>)}
        </div>
        {data.can.acuan && <button type="button" className="pap-btn" onClick={onAcuan}><Pencil /> Ubah acuan</button>}
      </div>
      <form className="pap-sim-form" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-sim-inputs">
          <Field label="Nama customer">
            <div className="pap-target-picker">
              <div className="pap-segmented">
                <button type="button" aria-pressed={draft.mode === 'prospek'} className={draft.mode === 'prospek' ? 'active' : ''} onClick={() => set({ mode: 'prospek' })}>Prospek</button>
                <button type="button" aria-pressed={draft.mode === 'customer'} className={draft.mode === 'customer' ? 'active' : ''} onClick={() => set({ mode: 'customer' })}>Customer</button>
              </div>
              {draft.mode === 'prospek' ? <ProspectSelect value={draft.prospect} onChange={(prospect) => set({ prospect })} /> : <CustomerSelect value={draft.customer} onChange={(customer) => set({ customer })} />}
            </div>
          </Field>
          <Field label="Nama produk"><input className="pap-input" required maxLength={160} value={draft.produk} onChange={(e) => set({ produk: e.target.value })} placeholder="mis. Plastik laundry HD jinjing" /></Field>
          <Field label="Lebar (cm)"><input className="pap-input" inputMode="decimal" required value={draft.lebar} onChange={(e) => set({ lebar: e.target.value })} /></Field>
          <Field label="Tebal (mm)"><input className="pap-input" inputMode="decimal" required value={draft.tebal} onChange={(e) => set({ tebal: e.target.value })} /></Field>
          <Field label="Jml order (kg)"><input className="pap-input" inputMode="numeric" required value={jumlah ? formatNumber(jumlah) : ''} onChange={(e) => set({ jumlah: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></Field>
        </div>
        {!biji && <Notice>Harga biji {draft.bahan.toUpperCase()} dari {acuan.supplier} belum ada di menu Info Harga Bahan Baku.</Notice>}
        {biji && !hasil && <Notice>Isi lebar, tebal, dan jml order dengan angka lebih dari 0.</Notice>}
        {biji && hasil && (
          <>
            <AcuanBlocks acuan={acuan} biji={biji} hasil={hasil} jumlahOrder={jumlah} />
            <div className="pap-sim-ppn">
              <label className="pap-check"><input type="checkbox" checked={draft.ppn} onChange={(e) => set({ ppn: e.target.checked })} /> <b>Include PPN 11%</b></label>
              <small>{draft.ppn ? `Harga yang diketik dikalikan 1,11. Contoh: 50.000 menjadi ${formatNumber(denganPpn(50000))}.` : 'Tidak dicentang: harga yang diketik dianggap sudah termasuk PPN. Centang bila harganya belum termasuk PPN.'}</small>
            </div>
            <HasilTable hasil={hasil} ppn={draft.ppn} harga={draft.harga} onHarga={(i, v) => set({ harga: draft.harga.map((h, x) => (x === i ? v : h)) })} />
            {hasil.perluPersetujuan && <Notice>Indeks profit di bawah 1. Harga ini harus disetujui Direksi dulu ({data.approvers.join(' atau ') || 'belum ada penyetuju'}).</Notice>}
          </>
        )}
        {boleh && (
          <div className="pap-sim-save">
            <Field label="Catatan (opsional)"><input className="pap-input" maxLength={500} value={draft.catatan} onChange={(e) => set({ catatan: e.target.value })} placeholder={hasil?.perluPersetujuan ? 'mis. alasan meminta harga di bawah standar' : ''} /></Field>
            {draft.id !== null && <button type="button" className="pap-btn" onClick={() => onDraft(baru(draft.bahan))}>Batal ubah</button>}
            <button className="pap-primary-button" disabled={busy || !siap}><Save /> {busy ? 'Menyimpan...' : hasil?.perluPersetujuan ? 'Simpan & minta persetujuan' : 'Simpan simulasi'}</button>
          </div>
        )}
      </form>
    </section>
  )
}

function Detail({ sim, canApprove, onClose, onDone }: { sim: Simulasi; canApprove: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasil = hitung(sim.acuan, sim.biji.harga, sim, kalkulatorOf(sim.bahan))
  async function putuskan(action: 'setujui' | 'tolak') {
    const catatan = action === 'tolak' ? await askReason({ title: `Tolak harga ${sim.nomor}`, label: 'Alasan ditolak', confirmLabel: 'Tolak harga' }) : null
    if (action === 'tolak' ? !catatan : !(await confirmDialog({ title: 'Setujui harga ini?', message: `${sim.nomor} untuk ${sim.nama_customer}, indeks profit ${formatIndeks(sim.indeks_min)}.`, confirmLabel: 'Setujui' }))) return
    setBusy(true)
    try {
      await api(`/api/price-simulator/${sim.id}/approval`, { method: 'POST', json: { action, catatan, versi: sim.versi } })
      onDone(`${sim.nomor} ${action === 'setujui' ? 'disetujui' : 'ditolak'}.`)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const putusan = sim.status === 'menunggu' && canApprove
  return (
    <Modal wide title={`${sim.nomor} · ${sim.nama_customer}`} subtitle={`${sim.nama_produk ? `${sim.nama_produk} · ` : ''}${sim.bahan.toUpperCase()} · ${formatNumber(sim.lebar)} cm × ${formatNumber(sim.tebal, 4)} mm · dibuat ${sim.created_name ?? '-'}, ${formatDate(sim.created_at, true)}`} onClose={onClose}
      footer={<><button type="button" className="pap-btn" onClick={onClose}>Tutup</button>{putusan && <><button type="button" className="pap-btn danger" disabled={busy} onClick={() => putuskan('tolak')}><X /> Tolak</button><button type="button" className="pap-primary-button" disabled={busy} onClick={() => putuskan('setujui')}><Check /> Setujui</button></>}</>}>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-detail-badges"><SimBadge status={sim.status} /><span className="pap-status neutral">{sim.include_ppn ? 'Harga dikali PPN 11%' : 'Harga sudah termasuk PPN'}</span></div>
      {sim.approved_name && <p className="pap-hint">Diputuskan {sim.approved_name}, {formatDate(sim.approved_at, true)}{sim.approval_note ? `: ${sim.approval_note}` : ''}</p>}
      {sim.catatan && <p className="pap-hint">Catatan marketing: {sim.catatan}</p>}
      <div className="pap-sim-detail"><HasilTable hasil={hasil} ppn={sim.include_ppn} harga={sim.harga} /><AcuanBlocks acuan={sim.acuan} biji={sim.biji} hasil={hasil} jumlahOrder={sim.jumlah_order} /></div>
    </Modal>
  )
}

export function PriceSimulatorPage({ user, focusId }: { user: UserProfile; focusId?: number | null }) {
  const [data, setData] = useState<SimData | null>(null)
  const [draft, setDraft] = useState<Draft>(() => baru('hd'))
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [acuanOpen, setAcuanOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(focusId ?? null)
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const load = useCallback(() => api<SimData>('/api/price-simulator').then((res) => { setData(res); setError('') }).catch((e: Error) => setError(e.message)), [])
  // Harga biji dimuat ulang saat kembali ke halaman ini, jadi pembaruan PPIC langsung terpakai
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  const items = useMemo(() => data?.items ?? [], [data])
  const shown = items.filter((s) => (!status || s.status === status) && `${s.nomor} ${s.nama_customer} ${s.nama_produk ?? ''} ${s.created_name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  const paged = usePaged(shown, [status, q])
  const detail = items.find((s) => s.id === detailId)
  const milikku = (s: Simulasi) => !!data?.can.semua || s.created_by === user.id

  function edit(s: Simulasi) {
    setDraft(dariSimulasi(s))
    top.current?.scrollIntoView({ behavior: 'smooth' })
  }
  async function remove(s: Simulasi) {
    if (!(await confirmDialog(`Hapus simulasi ${s.nomor} (${s.nama_customer})? Data masuk ke Data Terhapus.`))) return
    try {
      await api(`/api/price-simulator/${s.id}`, { method: 'DELETE' })
      if (draft.id === s.id) setDraft(baru(s.bahan))
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <div className="pap-page-heading" ref={top}>
        <div><p className="pap-eyebrow">MARKETING</p><h1>Simulator Kalkulator Harga Jual</h1><span>Tentukan harga jual ke customer dan lihat indeks profitnya. Harga biji mengikuti Info Harga Bahan Baku.</span></div>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {message && <Notice kind="success" onClose={() => setMessage('')}>{message}</Notice>}
      {!data && !error && <div className="pap-empty">Memuat simulator...</div>}
      {data && (
        <>
          <Kalkulator data={data} draft={draft} onDraft={setDraft} onAcuan={() => setAcuanOpen(true)} onSaved={(s) => {
            setMessage(s.status === 'menunggu' ? `${s.nomor} disimpan dan menunggu persetujuan ${data.approvers.join(' atau ')}.` : `${s.nomor} disimpan.`)
            setDraft(baru(s.bahan))
            load()
          }} />
          <section className="pap-table-card">
            <div className="pap-card-head"><div><h2>Simulasi tersimpan</h2><p>Angka memakai harga bahan dan acuan saat simulasi disimpan.</p></div></div>
            <div className="pap-filters">
              <input className="pap-input" aria-label="Cari simulasi" placeholder="Cari customer, produk, nomor, atau pembuat" value={q} onChange={(e) => setQ(e.target.value)} />
              <select className="pap-select" aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Semua status</option>
                {Object.entries(SIM_STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            <div className="pap-table-wrap">
              <table className="pap-plan-table">
                <thead><tr><th>Customer</th><th>Produk</th><th>Indeks profit</th><th>Status</th><th>Dibuat</th><th>Aksi</th></tr></thead>
                <tbody>
                  {paged.items.map((s) => (
                    <tr key={s.id}>
                      <td><div className="pap-cell-title">{s.nama_customer}</div><small className="pap-muted">{s.nomor}</small></td>
                      <td>{s.nama_produk && <div className="pap-cell-title">{s.nama_produk}</div>}{s.bahan.toUpperCase()} · {formatNumber(s.lebar)} cm × {formatNumber(s.tebal, 4)} mm</td>
                      <td>{formatIndeks(s.indeks_min)}</td>
                      <td><SimBadge status={s.status} /></td>
                      <td>{formatDate(s.created_at)}<br /><small className="pap-muted">{s.created_name ?? '-'}</small></td>
                      <td><RowActions label={s.nomor} onView={() => setDetailId(s.id)} onEdit={data.can.update && milikku(s) ? () => edit(s) : undefined} onDelete={data.can.delete && milikku(s) ? () => remove(s) : undefined} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <div className="pap-empty">{items.length ? 'Tidak ada simulasi yang cocok.' : 'Belum ada simulasi tersimpan.'}</div>}
              <Pager {...paged.pager} noun="simulasi" />
            </div>
          </section>
          {acuanOpen && <AcuanForm kode={kalkulatorOf(draft.bahan)} data={data} onClose={() => setAcuanOpen(false)} onSaved={() => { setAcuanOpen(false); setMessage('Acuan kalkulator diperbarui.'); load() }} />}
          {detail && <Detail key={`${detail.id}-${detail.versi}`} sim={detail} canApprove={data.can.approve} onClose={() => setDetailId(null)} onDone={(text) => { setDetailId(null); setMessage(text); load() }} />}
        </>
      )}
    </>
  )
}
