'use client'

import { useEffect, useState } from 'react'
import { RotateCcw, Save } from 'lucide-react'
import type { NamaCustomer, SimData } from '@/lib/price-simulator'
import { CETAK, formatIndeks, KHUSUS, SIM_STATUS, type Acuan, type Bahan, type Hasil, type HargaBiji, type SimStatus } from '@/lib/price-simulator-calc'
import { formatNumber, formatRupiah } from './accurate'
import { api, Field, formatDate, Modal, Notice } from './ui'

const TONE: Record<SimStatus, string> = { aman: 'success', menunggu: 'warning', disetujui: 'success', ditolak: 'danger' }
export const SimBadge = ({ status }: { status: SimStatus }) => <span className={`pap-status ${TONE[status]}`}>{SIM_STATUS[status]}</span>

// Angka yang boleh diketik dengan koma ("18,5") maupun titik
export const toNum = (v: string) => Number(v.trim().replace(',', '.') || NaN)
export const toInput = (v: number | null) => (v === null ? '' : String(v).replace('.', ','))
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 8)
export function RupiahInput({ value, onChange, label, disabled }: { value: number | null; onChange: (v: number | null) => void; label: string; disabled?: boolean }) {
  return <input className="pap-input" inputMode="numeric" aria-label={label} placeholder="Ketik harga" disabled={disabled} value={value === null ? '' : formatNumber(value)} onChange={(e) => onChange(digits(e.target.value) ? Number(digits(e.target.value)) : null)} />
}

// Satu isian nama customer: datanya gabungan prospek dan customer
export function NamaCustomerSelect({ value, onChange }: { value: NamaCustomer | null; onChange: (c: NamaCustomer) => void }) {
  const [term, setTerm] = useState('')
  const [options, setOptions] = useState<NamaCustomer[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    let batal = false
    const timer = setTimeout(() => {
      api<{ items: NamaCustomer[] }>(`/api/price-simulator/customers?q=${encodeURIComponent(term.trim())}`).then((res) => { if (!batal) setOptions(res.items) }).catch(() => {})
    }, 250)
    return () => { batal = true; clearTimeout(timer) }
  }, [term, open])
  return (
    <div className="pap-combo">
      <input className="pap-input" value={open ? term : value?.nama ?? ''} placeholder="Ketik nama customer..." required={!value}
        onFocus={() => { setOpen(true); setTerm('') }} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => setTerm(e.target.value)} />
      {open && options && (
        <ul className="pap-combo-list">
          {options.map((c) => <li key={`${c.sumber}-${c.id}`}><button type="button" onMouseDown={() => { onChange(c); setOpen(false) }}><strong>{c.nama}</strong><small>{c.info}</small></button></li>)}
          {!options.length && <li className="pap-combo-empty">Nama tidak ditemukan. Tambahkan dulu di menu Prospek.</li>}
        </ul>
      )}
    </div>
  )
}

export type KhususDraft = Partial<Record<(typeof KHUSUS)[number]['key'], string>>
// Acuan khusus simulasi ini. onChange hanya untuk Super Admin; pengguna lain hanya melihat nilai yang sudah ditetapkan
export function KhususPanel({ awal, value, onChange }: { awal: Acuan; value: KhususDraft; onChange?: (v: KhususDraft) => void }) {
  const diubah = KHUSUS.filter(({ key }) => value[key] !== undefined)
  const tampil = (key: (typeof KHUSUS)[number]['key'], v: string) => (KHUSUS.find((k) => k.key === key)?.rupiah ? formatNumber(Number(v) || 0) : v)
  if (!onChange) return diubah.length ? <p className="pap-hint">Simulasi ini memakai acuan khusus dari Super Admin: {diubah.map(({ key, label }) => `${label} ${tampil(key, value[key]!)}`).join(', ')}.</p> : null
  function ubah(key: (typeof KHUSUS)[number]['key'], rupiah: boolean, ketik: string) {
    const next = { ...value }
    const v = rupiah ? digits(ketik) : ketik
    // Diketik sama dengan acuan awal = tidak ada perubahan
    if (v !== '' && toNum(v) === (awal[key] ?? 0)) delete next[key]
    else next[key] = v
    onChange!(next)
  }
  return (
    <fieldset className="pap-sim-khusus">
      <legend>Acuan khusus simulasi ini</legend>
      <p>Hanya Super Admin. Setelah simulasi disimpan, kalkulator kembali ke acuan awal.</p>
      <div>
        {KHUSUS.map(({ key, label, rupiah }) => {
          const v = value[key]
          const asli = toInput(awal[key] ?? 0)
          return (
            <Field key={key} label={label} hint={v === undefined ? undefined : `Acuan awal ${rupiah ? formatNumber(awal[key] ?? 0) : asli}`}>
              <input className="pap-input" inputMode={rupiah ? 'numeric' : 'decimal'} value={v === undefined ? (rupiah ? formatNumber(awal[key] ?? 0) : asli) : rupiah && v ? formatNumber(Number(v)) : v} onChange={(e) => ubah(key, rupiah, e.target.value)} />
            </Field>
          )
        })}
      </div>
      {diubah.length > 0 && <button type="button" className="pap-btn" onClick={() => onChange({})}><RotateCcw /> Kembalikan ke acuan awal</button>}
    </fieldset>
  )
}

function Baris({ label, value, sorot }: { label: string; value: string; sorot?: boolean }) {
  return <div className={sorot ? 'pap-sim-sorot' : undefined}><dt>{label}</dt><dd>{value}</dd></div>
}

// GPF polos sampai 4 warna
const BarisGpf = ({ gpf }: { gpf: number[] }) => <>{gpf.map((v, i) => <Baris key={CETAK[i]} label={i ? `GPF ${i}W` : 'GPF polos'} value={formatRupiah(Math.round(v))} />)}</>

// Blok kuning di Excel: acuan standar, GPF, HPP bahan, dan estimasi pengerjaan
export function AcuanBlocks({ acuan, biji, hasil, ukuran }: { acuan: Acuan; biji: HargaBiji; hasil: Hasil; ukuran: { lebar: number; tebal: number; jumlah_order: number } }) {
  const { standar, order } = hasil
  const tinta = acuan.tinta_persen ? `HPP tinta solvent ${formatNumber(acuan.tinta_persen)}%` : ''
  const kg = (v: number) => `${formatNumber(v)} kg`
  return (
    <div className="pap-sim-blocks">
      <section>
        <h3>Acuan standar <small>{acuan.nama_order}</small></h3>
        <p>{acuan.judul}</p>
        <dl>
          <Baris label="Lebar × tebal" value={`${formatNumber(acuan.lebar)} cm × ${formatNumber(acuan.tebal, 4)} mm`} />
          <Baris sorot label="Kec blow" value={`${formatNumber(acuan.kec_blow)} cm/det`} />
          <Baris label="1 jam" value={`${formatNumber(standar.meterPerJam)} meter`} />
          <Baris label="Berat / jam" value={kg(standar.beratPerJam)} />
          <Baris label="Berat / 24 jam" value={kg(standar.beratPerHari)} />
          <Baris label="Per warna" value={formatRupiah(acuan.per_warna)} />
          {tinta && <Baris sorot label={tinta} value={formatRupiah(Math.round(standar.tinta))} />}
          <BarisGpf gpf={standar.gpf} />
        </dl>
      </section>
      <section>
        <h3>Order ini</h3>
        <p>Kecepatan blow mengikuti acuan.</p>
        <dl>
          <Baris label="Lebar × tebal" value={`${formatNumber(ukuran.lebar)} cm × ${formatNumber(ukuran.tebal, 4)} mm`} />
          <Baris sorot label="Kec blow" value={`${formatNumber(acuan.kec_blow)} cm/det`} />
          <Baris label="1 jam" value={`${formatNumber(order.meterPerJam)} meter`} />
          <Baris label="Berat / jam" value={kg(order.beratPerJam)} />
          <Baris label="Berat / 24 jam" value={kg(order.beratPerHari)} />
          <Baris label="Per warna" value={formatRupiah(Math.round(order.perWarna))} />
          {tinta && <Baris sorot label={tinta} value={formatRupiah(Math.round(order.tinta))} />}
          <BarisGpf gpf={order.gpf} />
        </dl>
      </section>
      <section>
        <h3>Bahan baku</h3>
        <p>{biji.supplier}, {formatDate(biji.tanggal)}: {formatRupiah(biji.harga)} × 1,11</p>
        <dl>
          <Baris label="Harga biji ori (incl PPN)" value={formatRupiah(Math.round(hasil.bijiIncl))} />
          <Baris sorot label={`Waste & BS ${formatNumber(acuan.waste_persen)}%`} value={formatRupiah(Math.round(hasil.waste))} />
          <Baris label="HPP bahan baku" value={formatRupiah(Math.round(hasil.hpp))} />
        </dl>
      </section>
      <section>
        <h3>Estimasi pengerjaan</h3>
        <p>Dihitung dari mulai proses produksi.</p>
        <dl>
          <Baris label="Jml order" value={kg(ukuran.jumlah_order)} />
          <Baris label="Jml shift" value={formatNumber(hasil.shift)} />
          <Baris label="Jml hari" value={`${formatNumber(hasil.hari)} hari kerja`} />
        </dl>
      </section>
    </div>
  )
}

// harga & onHarga diisi = bisa diketik (blok putih); tanpa itu hanya tampilan
// ppn hanya untuk simulasi lama yang harganya diketik belum termasuk PPN
export function HasilTable({ hasil, ppn, harga, onHarga }: { hasil: Hasil; ppn?: boolean; harga: (number | null)[]; onHarga?: (i: number, v: number | null) => void }) {
  return (
    <div className="pap-table-wrap">
      <table className="pap-plan-table pap-sim-table">
        <thead><tr><th>Cetak</th><th>Harga jual min (incl PPN)</th><th>Harga ke customer{ppn ? '' : ' (incl PPN)'}</th>{ppn && <th>Harga incl PPN</th>}<th>Indeks profit</th><th>GPF</th><th>Selisih GPF dari standar</th></tr></thead>
        <tbody>
          {hasil.baris.map((b, i) => (
            <tr key={b.cetak} className={b.dibawah ? 'pap-sim-low' : ''}>
              <td><div className="pap-cell-title">{b.cetak}</div></td>
              <td>{formatRupiah(b.minimal)}</td>
              <td>{onHarga ? <RupiahInput label={`Harga ke customer ${b.cetak}`} value={harga[i]} onChange={(v) => onHarga(i, v)} /> : harga[i] ? formatRupiah(harga[i]) : '—'}</td>
              {ppn && <td>{b.hargaIncl === null ? '—' : formatRupiah(Math.round(b.hargaIncl))}</td>}
              <td>{b.indeks === null ? '—' : <span className={`pap-status ${b.dibawah ? 'danger' : 'success'}`}>{formatIndeks(b.indeks)}</span>}</td>
              <td>{b.gpf === null ? '—' : formatRupiah(Math.round(b.gpf))}</td>
              <td>{b.selisih === null ? '—' : <b className={b.selisih < 0 ? 'pap-sim-minus' : 'pap-sim-plus'}>{b.selisih < 0 ? '−' : '+'}{formatRupiah(Math.abs(Math.round(b.selisih)))}</b>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const ANGKA = [
  ['lebar', 'Lebar (cm)'], ['tebal', 'Tebal (mm)'], ['kec_blow', 'Kec blow (cm/det)'], ['per_warna', 'GPF per warna (Rp)'], ['tinta_persen', 'HPP tinta solvent (%)'],
  ['gpf_polos', 'GPF polos (Rp)'], ['waste_persen', 'Waste & BS (%)'], ['jumlah_order', 'Jml order awal (kg)'],
] as const
type AngkaKey = (typeof ANGKA)[number][0]

// Ubah acuan (blok kuning): hanya Super Admin
export function AcuanForm({ kode, data, onClose, onSaved }: { kode: Bahan; data: SimData; onClose: () => void; onSaved: () => void }) {
  const acuan = data.acuan[kode]
  const [judul, setJudul] = useState(acuan.judul)
  const [namaOrder, setNamaOrder] = useState(acuan.nama_order)
  const [supplier, setSupplier] = useState(acuan.supplier)
  const [angka, setAngka] = useState(() => Object.fromEntries(ANGKA.map(([k]) => [k, toInput(acuan[k] ?? 0)])) as Record<AngkaKey, string>)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/api/price-simulator/settings', { method: 'PUT', json: { kode, judul, nama_order: namaOrder, supplier, ...angka } })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal wide title={`Ubah acuan awal ${kode.toUpperCase()}`} subtitle="Berlaku untuk semua simulasi baru. Simulasi yang sudah disimpan tidak berubah." onClose={onClose}
      footer={<><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button form="acuan-form" className="pap-primary-button" disabled={busy}><Save /> {busy ? 'Menyimpan...' : 'Simpan'}</button></>}>
      <form id="acuan-form" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        <div className="pap-form-grid">
          <Field label="Judul acuan" full><input className="pap-input" required maxLength={160} value={judul} onChange={(e) => setJudul(e.target.value)} /></Field>
          <Field label="Nama order"><input className="pap-input" required maxLength={80} value={namaOrder} onChange={(e) => setNamaOrder(e.target.value)} /></Field>
          <Field label="Supplier harga biji" hint="Harga terakhirnya diambil otomatis dari Info Harga Bahan Baku, lalu dikali 1,11.">
            <select className="pap-select" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              {[...new Set([supplier, ...data.suppliers])].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          {ANGKA.map(([k, label]) => <Field key={k} label={label}><input className="pap-input" required inputMode="decimal" value={angka[k]} onChange={(e) => setAngka({ ...angka, [k]: e.target.value })} /></Field>)}
        </div>
      </form>
    </Modal>
  )
}
