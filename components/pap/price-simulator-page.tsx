'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Pencil, Save, X } from 'lucide-react'
import type { NamaCustomer, SimData, Simulasi } from '@/lib/price-simulator'
import { BAHAN, denganPpn, formatIndeks, hitung, KHUSUS, SIM_STATUS, type Bahan, type Khusus } from '@/lib/price-simulator-calc'
import type { UserProfile } from '@/lib/users'
import { formatNumber } from './accurate'
import { AcuanBlocks, AcuanForm, HasilTable, KhususPanel, NamaCustomerSelect, SimBadge, toInput, toNum, type KhususDraft } from './price-simulator-parts'
import { api, askReason, confirmDialog, Field, formatDate, Modal, Notice, Pager, RowActions, usePaged } from './ui'

type Draft = {
  id: number | null; nomor: string; bahan: Bahan; customer: NamaCustomer | null; khusus: KhususDraft
  produk: string; lebar: string; tebal: string; jumlah: string | null; harga: (number | null)[]; catatan: string
}
const UKURAN: Record<Bahan, { lebar: string; tebal: string }> = { hd: { lebar: '18,5', tebal: '0,05' }, pe: { lebar: '18,5', tebal: '0,05' }, pp: { lebar: '16', tebal: '0,035' } }
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const KOSONG = [null, null, null, null, null]
const baru = (bahan: Bahan): Draft => ({ id: null, nomor: '', bahan, customer: null, khusus: {}, produk: '', ...UKURAN[bahan], jumlah: null, harga: KOSONG, catatan: '' })
const dariSimulasi = (s: Simulasi): Draft => ({
  id: s.id, nomor: s.nomor, bahan: s.bahan,
  customer: s.prospect_id ? { sumber: 'prospek', id: s.prospect_id, nama: s.nama_customer, info: '' } : s.customer_id ? { sumber: 'customer', id: s.customer_id, nama: s.nama_customer, info: '' } : null,
  khusus: Object.fromEntries(Object.entries(s.khusus).map(([k, v]) => [k, toInput(v)])),
  produk: s.nama_produk ?? '', jumlah: String(s.jumlah_order), lebar: toInput(s.lebar), tebal: toInput(s.tebal), // Simulasi lama yang harganya belum termasuk PPN diubah ke harga termasuk PPN
  harga: s.include_ppn ? s.harga.map((h) => (h === null ? null : Math.round(denganPpn(h)))) : s.harga, catatan: s.catatan ?? '',
})

function Kalkulator({ data, draft, onDraft, onAcuan, onSaved }: { data: SimData; draft: Draft; onDraft: (d: Draft) => void; onAcuan: () => void; onSaved: (s: Simulasi) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (change: Partial<Draft>) => onDraft({ ...draft, ...change })
  const awal = data.acuan[draft.bahan]
  const khusus = Object.fromEntries(Object.entries(draft.khusus).map(([k, v]) => [k, toNum(v)])) as Khusus
  const khususSalah = KHUSUS.find(({ key, min, max }) => khusus[key] !== undefined && !(khusus[key] >= min && khusus[key] <= max))
  const acuan = khususSalah ? awal : { ...awal, ...khusus }
  const biji = data.biji[draft.bahan]
  const lebar = toNum(draft.lebar)
  const tebal = toNum(draft.tebal)
  // null = belum diketik: memakai jumlah order awal dari acuan
  const jumlah = draft.jumlah === null ? acuan.jumlah_order : Number(draft.jumlah)
  const hasil = biji && !khususSalah && lebar > 0 && tebal > 0 && jumlah > 0 ? hitung(acuan, biji.harga, { lebar, tebal, jumlah_order: jumlah, include_ppn: false, harga: draft.harga }, draft.bahan) : null
  const boleh = draft.id ? data.can.update : data.can.create
  const target = draft.customer?.sumber === 'prospek' ? { prospect_id: draft.customer.id } : { customer_id: draft.customer?.id }
  const siap = !!hasil && !!draft.produk.trim() && hasil.indeksMin !== null && !!draft.customer

  // Ukuran contoh ikut berganti antar HD/PE dan PP selama belum diubah
  function pilihBahan(bahan: Bahan) {
    if (bahan === draft.bahan) return
    const asli = draft.lebar === UKURAN[draft.bahan].lebar && draft.tebal === UKURAN[draft.bahan].tebal
    set({ bahan, khusus: {}, ...(asli ? UKURAN[bahan] : {}) })
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const json = { bahan: draft.bahan, ...target, nama_produk: draft.produk, lebar: draft.lebar, tebal: draft.tebal, jumlah_order: jumlah, harga: draft.harga, khusus, catatan: draft.catatan }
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
        <div><h2>{draft.id ? `Ubah ${draft.nomor}` : 'Kalkulator'} {draft.bahan.toUpperCase()}</h2><p>Standar berdasarkan biji ori. Semua harga sudah termasuk PPN 11%.</p></div>
        <div className="pap-segmented">
          {BAHAN.map((b) => <button key={b} type="button" aria-pressed={draft.bahan === b} className={draft.bahan === b ? 'active' : ''} onClick={() => pilihBahan(b)}>{b.toUpperCase()}</button>)}
        </div>
        {data.can.acuan && <button type="button" className="pap-btn" onClick={onAcuan}><Pencil /> Ubah acuan awal</button>}
      </div>
      <form className="pap-sim-form" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-sim-inputs">
          <Field label="Nama customer"><NamaCustomerSelect value={draft.customer} onChange={(customer) => set({ customer })} /></Field>
          <Field label="Nama produk"><input className="pap-input" required maxLength={160} value={draft.produk} onChange={(e) => set({ produk: e.target.value })} placeholder="mis. Plastik laundry HD jinjing" /></Field>
          <Field label="Lebar (cm)"><input className="pap-input" inputMode="decimal" required value={draft.lebar} onChange={(e) => set({ lebar: e.target.value })} /></Field>
          <Field label="Tebal (mm)"><input className="pap-input" inputMode="decimal" required value={draft.tebal} onChange={(e) => set({ tebal: e.target.value })} /></Field>
          <Field label="Jml order (kg)"><input className="pap-input" inputMode="numeric" required value={jumlah ? formatNumber(jumlah) : ''} onChange={(e) => set({ jumlah: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></Field>
        </div>
        {!biji && <Notice>Harga biji {draft.bahan.toUpperCase()} dari {acuan.supplier} belum ada di menu Info Harga Bahan Baku.</Notice>}
        <KhususPanel awal={awal} value={draft.khusus} onChange={data.can.acuan ? (k) => set({ khusus: k }) : undefined} />
        {khususSalah && <Notice>{khususSalah.label} harus antara {formatNumber(khususSalah.min)} dan {formatNumber(khususSalah.max)}.</Notice>}
        {biji && !hasil && !khususSalah && <Notice>Isi lebar, tebal, dan jml order dengan angka lebih dari 0.</Notice>}
        {biji && hasil && (
          <>
            <AcuanBlocks acuan={acuan} biji={biji} hasil={hasil} ukuran={{ lebar, tebal, jumlah_order: jumlah }} />
            <HasilTable hasil={hasil} harga={draft.harga} onHarga={(i, v) => set({ harga: draft.harga.map((h, x) => (x === i ? v : h)) })} />
            {hasil.perluPersetujuan && <Notice>Indeks profit di bawah 1. Harga ini harus disetujui Direksi atau Super Admin dulu ({data.approvers.join(' atau ') || 'belum ada penyetuju'}).</Notice>}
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

type Keputusan = 'setujui' | 'tolak'
// Konfirmasi lalu kirim keputusan harga. Hasil null = dibatalkan
async function putuskan(sim: Simulasi, action: Keputusan) {
  const catatan = action === 'tolak' ? await askReason({ title: `Tolak harga ${sim.nomor}`, label: 'Alasan ditolak', confirmLabel: 'Tolak harga' }) : null
  if (action === 'tolak' ? !catatan : !(await confirmDialog({ title: 'Setujui harga ini?', message: `${sim.nomor} untuk ${sim.nama_customer}, indeks profit ${formatIndeks(sim.indeks_min)}.`, confirmLabel: 'Setujui' }))) return null
  await api(`/api/price-simulator/${sim.id}/approval`, { method: 'POST', json: { action, catatan, versi: sim.versi } })
  return `${sim.nomor} ${action === 'setujui' ? 'disetujui' : 'ditolak'}.`
}

function Detail({ sim, canApprove, onClose, onDone }: { sim: Simulasi; canApprove: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasil = hitung(sim.acuan, sim.biji.harga, sim, sim.bahan)
  async function pilih(action: Keputusan) {
    setBusy(true)
    try {
      const pesan = await putuskan(sim, action)
      if (pesan) return onDone(pesan)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const putusan = sim.status === 'menunggu' && canApprove
  return (
    <Modal wide title={`${sim.nomor} · ${sim.nama_customer}`} subtitle={`${sim.nama_produk ? `${sim.nama_produk} · ` : ''}${sim.bahan.toUpperCase()} · ${formatNumber(sim.lebar)} cm × ${formatNumber(sim.tebal, 4)} mm · dibuat ${sim.created_name ?? '-'}, ${formatDate(sim.created_at, true)}`} onClose={onClose}
      footer={<><button type="button" className="pap-btn" onClick={onClose}>Tutup</button>{putusan && <><button type="button" className="pap-btn danger" disabled={busy} onClick={() => pilih('tolak')}><X /> Tolak</button><button type="button" className="pap-primary-button" disabled={busy} onClick={() => pilih('setujui')}><Check /> Setujui</button></>}</>}>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <div className="pap-detail-badges"><SimBadge status={sim.status} /><span className="pap-status neutral">{sim.include_ppn ? 'Harga dikali PPN 11%' : 'Harga sudah termasuk PPN'}</span>{Object.keys(sim.khusus).length > 0 && <span className="pap-status warning">Acuan khusus: {KHUSUS.filter((k) => sim.khusus[k.key] !== undefined).map((k) => `${k.label} ${formatNumber(sim.khusus[k.key]!)}`).join(', ')}</span>}</div>
      {sim.approved_name && <p className="pap-hint">Diputuskan {sim.approved_name}, {formatDate(sim.approved_at, true)}{sim.approval_note ? `: ${sim.approval_note}` : ''}</p>}
      {sim.catatan && <p className="pap-hint">Catatan marketing: {sim.catatan}</p>}
      <div className="pap-sim-detail"><HasilTable hasil={hasil} ppn={sim.include_ppn} harga={sim.harga} /><AcuanBlocks acuan={sim.acuan} biji={sim.biji} hasil={hasil} ukuran={sim} /></div>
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
  const [tahun, setTahun] = useState('')
  const [bulan, setBulan] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const load = useCallback(() => api<SimData>('/api/price-simulator').then((res) => { setData(res); setError('') }).catch((e: Error) => setError(e.message)), [])
  // Harga biji dimuat ulang saat kembali ke halaman ini, jadi pembaruan PPIC langsung terpakai
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  const items = useMemo(() => data?.items ?? [], [data])
  // created_at: "YYYY-MM-DD hh:mm:ss"
  const daftarTahun = [...new Set(items.map((s) => s.created_at.slice(0, 4)))].sort().reverse()
  const shown = items.filter((s) => (!status || s.status === status) && (!tahun || s.created_at.slice(0, 4) === tahun) && (!bulan || s.created_at.slice(5, 7) === bulan) && `${s.nomor} ${s.nama_customer} ${s.nama_produk ?? ''} ${s.created_name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  const paged = usePaged(shown, [status, q, tahun, bulan])
  const detail = items.find((s) => s.id === detailId)
  const milikku = (s: Simulasi) => !!data?.can.semua || s.created_by === user.id

  function edit(s: Simulasi) {
    setDraft(dariSimulasi(s))
    top.current?.scrollIntoView({ behavior: 'smooth' })
  }
  async function putusan(s: Simulasi, action: Keputusan) {
    try {
      const pesan = await putuskan(s, action)
      if (!pesan) return
      setMessage(pesan)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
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
              <select className="pap-select" aria-label="Filter tahun" value={tahun} onChange={(e) => setTahun(e.target.value)}>
                <option value="">Semua tahun</option>
                {daftarTahun.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <select className="pap-select" aria-label="Filter bulan" value={bulan} onChange={(e) => setBulan(e.target.value)}>
                <option value="">Semua bulan</option>
                {BULAN.map((nama, i) => <option key={nama} value={String(i + 1).padStart(2, '0')}>{nama}</option>)}
              </select>
              <select className="pap-select" aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Semua status</option>
                {Object.entries(SIM_STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            <div className="pap-table-wrap">
              <table className="pap-plan-table pap-sim-list">
                <thead><tr><th>Customer</th><th>Produk</th><th>Indeks profit</th><th>Status</th><th>Dibuat</th><th className="pap-actions-col">Aksi</th></tr></thead>
                <tbody>
                  {paged.items.map((s) => (
                    <tr key={s.id}>
                      <td><div className="pap-cell-title">{s.nama_customer}</div><small className="pap-muted">{s.nomor}</small></td>
                      <td>{s.nama_produk && <div className="pap-cell-title">{s.nama_produk}</div>}{s.bahan.toUpperCase()} · {formatNumber(s.lebar)} cm × {formatNumber(s.tebal, 4)} mm</td>
                      <td>{formatIndeks(s.indeks_min)}</td>
                      <td><SimBadge status={s.status} /></td>
                      <td>{formatDate(s.created_at)}<br /><small className="pap-muted">{s.created_name ?? '-'}</small></td>
                      <td className="pap-actions-cell"><RowActions label={s.nomor} extra={s.status === 'menunggu' && data.can.approve ? <>
                        <button type="button" className="pap-row-action ok" title="Setujui" aria-label={`Setujui ${s.nomor}`} onClick={() => putusan(s, 'setujui')}><Check /><span>Setujui</span></button>
                        <button type="button" className="pap-row-action danger" title="Tolak" aria-label={`Tolak ${s.nomor}`} onClick={() => putusan(s, 'tolak')}><X /><span>Tolak</span></button>
                      </> : undefined} onView={() => setDetailId(s.id)} onEdit={data.can.update && milikku(s) ? () => edit(s) : undefined} onDelete={data.can.delete && milikku(s) ? () => remove(s) : undefined} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <div className="pap-empty">{items.length ? 'Tidak ada simulasi yang cocok.' : 'Belum ada simulasi tersimpan.'}</div>}
              <Pager {...paged.pager} noun="simulasi" />
            </div>
          </section>
          {acuanOpen && <AcuanForm kode={draft.bahan} data={data} onClose={() => setAcuanOpen(false)} onSaved={() => { setAcuanOpen(false); setMessage('Acuan kalkulator diperbarui.'); load() }} />}
          {detail && <Detail key={`${detail.id}-${detail.versi}`} sim={detail} canApprove={data.can.approve} onClose={() => setDetailId(null)} onDone={(text) => { setDetailId(null); setMessage(text); load() }} />}
        </>
      )}
    </>
  )
}
