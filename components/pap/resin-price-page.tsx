'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { Resin, ResinUpdate } from '@/lib/resin-prices'
import { formatRupiah } from './accurate'
import { ResinPriceChart, SEBELUMNYA, type PriceSeries } from './resin-price-chart'
import { ResinPriceForm } from './resin-price-form'
import { PriceDelta, RESINS } from './resin-price-parts'
import { api, confirmDialog, formatDate, Notice, Pager, usePaged } from './ui'

// Info Harga Bahan Baku: harga penawaran biji plastik HD / PP / PE per supplier + riwayat naik turunnya
type Res = { items: ResinUpdate[]; can: { create: boolean; update: boolean; delete: boolean } }
const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
const longDate = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

type Latest = { supplier: string; harga: number; selisih: number | null; tanggal: string }
// Harga terakhir tiap supplier untuk satu jenis bahan, termurah dulu (items urut terbaru dulu)
function latestPrices(items: ResinUpdate[], resin: Resin) {
  const found = new Map<string, Latest>()
  for (const u of items) for (const r of u.rows) {
    const key = r.supplier.toLowerCase()
    const harga = r.harga[resin]
    if (harga !== null && !found.has(key)) found.set(key, { supplier: r.supplier, harga, selisih: r.selisih[resin], tanggal: u.tanggal })
  }
  return [...found.values()].sort((a, b) => a.harga - b.harga)
}

function LatestCard({ resin, items }: { resin: Resin; items: ResinUpdate[] }) {
  const list = latestPrices(items, resin)
  return (
    <section className="pap-table-card pap-rp-card">
      <h2>{resin.toUpperCase()} <small>Rp/kg, belum PPN</small></h2>
      <ul>
        {list.map((p) => (
          <li key={p.supplier}>
            <span><b>{p.supplier}</b>{p.harga === list[0].harga && list.length > 1 && <em>Termurah</em>}{p.tanggal !== items[0].tanggal && <small>per {formatDate(p.tanggal)}</small>}</span>
            <span><strong>{formatRupiah(p.harga)}</strong><PriceDelta value={p.selisih} /></span>
          </li>
        ))}
      </ul>
      {!list.length && <p className="pap-muted">Belum ada harga.</p>}
    </section>
  )
}

// Grafik naik turun per jenis plastik untuk satu supplier; klik jenis di legenda untuk menampilkan jenis itu saja
const TONES: Record<Resin, string> = { hd: 's1', pp: 's2', pe: 's3' }
function TrendCard({ items, suppliers }: { items: ResinUpdate[]; suppliers: string[] }) {
  const [resin, setResin] = useState<Resin | null>(null)
  const [picked, setPicked] = useState('')
  // Awalnya Pancabudi, acuan harga biji di Simulator Harga Jual
  const supplier = suppliers.find((s) => s === picked) ?? suppliers.find((s) => /pancabudi/i.test(s)) ?? suppliers[0]
  const series = useMemo<PriceSeries[]>(() => {
    const history = items.flatMap((u) => u.rows.filter((r) => r.supplier.toLowerCase() === supplier.toLowerCase()).map((r) => ({ ...r, tanggal: u.tanggal }))).reverse()
    const firstDate = history[0]?.tanggal
    return RESINS.map((key) => {
      const points = history.flatMap((r) => (r.harga[key] ? [{ tanggal: r.tanggal, harga: r.harga[key] }] : []))
      const first = history.find((r) => r.harga[key])
      // Selisih pada catatan pertama = harga sebelum mulai dicatat di SIMPAP
      if (first && first.tanggal === firstDate && first.selisih[key] !== null) points.unshift({ tanggal: SEBELUMNYA, harga: first.harga[key]! - first.selisih[key] })
      return { key, label: key.toUpperCase(), tone: TONES[key], points }
    })
  }, [items, supplier])
  const shown = series.filter((s) => s.points.length && (!resin || s.key === resin))
  const title = `Grafik naik turun harga ${resin ? resin.toUpperCase() : 'per jenis plastik'}`
  return (
    <section className="pap-table-card">
      <div className="pap-card-head">
        <div><h2>{title}</h2><p>Penawaran {supplier}, rupiah per kg, belum PPN</p></div>
        <select className="pap-select" value={supplier} onChange={(e) => setPicked(e.target.value)} aria-label="Supplier di grafik">
          {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {shown.some((s) => s.points.length > 1) ? <ResinPriceChart series={shown} label={`${title}, ${supplier}`} />
        : <div className="pap-empty">Grafik muncul setelah ada harga {resin?.toUpperCase()} {supplier} dari minimal dua tanggal.</div>}
      {/* aislop-ignore-next-line jsx-a11y/prefer-tag-over-role -- legenda grafik berupa tombol pilihan, bukan isian form */}
      <div className="pap-viz-legend pap-rp-legend" role="group" aria-label="Pilih jenis plastik">
        {series.map((s) => (
          <button key={s.key} type="button" aria-pressed={resin === s.key} className={resin === s.key ? 'active' : resin ? 'dim' : ''} onClick={() => setResin(resin === s.key ? null : s.key as Resin)}>
            <i className={`swatch ${s.tone}`} />{s.label}
          </button>
        ))}
        {resin ? <button type="button" className="pap-legend-reset" onClick={() => setResin(null)}>Semua jenis</button> : <span>Klik jenis untuk menampilkan jenis itu saja</span>}
      </div>
    </section>
  )
}

export function ResinPricePage() {
  const [data, setData] = useState<Res | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<ResinUpdate | 'baru' | null>(null)
  const [supplier, setSupplier] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const load = useCallback(() => api<Res>('/api/resin-prices').then((res) => { setData(res); setError('') }).catch((e: Error) => setError(e.message)), [])
  useEffect(() => { load() }, [load])

  const items = useMemo(() => data?.items ?? [], [data])
  const suppliers = useMemo(() => [...new Map(items.flatMap((u) => u.rows).map((r) => [r.supplier.toLowerCase(), r.supplier])).values()], [items])
  const shown = items.flatMap((u) => {
    if ((from && u.tanggal < from) || (to && u.tanggal > to)) return []
    const rows = supplier ? u.rows.filter((r) => r.supplier.toLowerCase() === supplier.toLowerCase()) : u.rows
    return rows.length ? [{ ...u, rows }] : []
  })
  const paged = usePaged(shown, [supplier, from, to])

  async function remove(u: ResinUpdate) {
    if (!(await confirmDialog(`Hapus info harga ${longDate(u.tanggal)}? Data masuk ke Data Terhapus.`))) return
    try {
      await api(`/api/resin-prices/${u.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <div className="pap-page-heading">
        <div><p className="pap-eyebrow">PRODUKSI</p><h1>Info Harga Bahan Baku</h1><span>Harga penawaran biji plastik HD, PP, dan PE dari supplier, beserta riwayat naik dan turunnya.{items[0] ? ` Terakhir diperbarui ${longDate(items[0].tanggal)}.` : ''}</span></div>
        {data?.can.create && <button type="button" className="pap-primary-button" onClick={() => setForm('baru')}><Plus /> Tambah harga</button>}
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {!data && !error && <div className="pap-empty">Memuat info harga...</div>}
      {!!items.length && <><div className="pap-rp-grid">{RESINS.map((r) => <LatestCard key={r} resin={r} items={items} />)}</div><TrendCard items={items} suppliers={suppliers} /></>}
      {data && (
        <section className="pap-table-card">
          <div className="pap-card-head"><div><h2>Riwayat harga</h2><p>Naik / turun dihitung dari info harga sebelumnya milik supplier yang sama.</p></div></div>
          <div className="pap-filters">
            <select className="pap-select" value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="Filter supplier">
              <option value="">Semua supplier</option>
              {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <label className="pap-rp-date">Dari <input className="pap-input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="pap-rp-date">Sampai <input className="pap-input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <div className="pap-table-wrap">
            <table className="pap-plan-table pap-rp-table">
              <thead><tr><th>Supplier</th>{RESINS.map((r) => <th key={r}>{r.toUpperCase()}</th>)}<th>Keterangan</th></tr></thead>
              <tbody>
                {paged.items.flatMap((u) => [
                  <tr key={`u${u.id}`} className="pap-group-row pap-plan-head">
                    {/* aislop-ignore-next-line jsx-a11y/control-has-associated-label -- baris judul tanggal; tombolnya sudah berlabel teks */}
                    <td colSpan={5}>
                      <div className="pap-rp-head">
                        <div><b>{longDate(u.tanggal)}</b>{u.catatan && <span>{u.catatan}</span>}<small>{[u.created_by_name && `Dicatat ${u.created_by_name}`, u.updated_by_name && `diubah ${u.updated_by_name}, ${formatDate(u.updated_at, true)}`].filter(Boolean).join(' · ')}</small></div>
                        <div className="pap-inline-actions">
                          {data.can.update && <button type="button" className="pap-btn" onClick={() => setForm(items.find((x) => x.id === u.id) ?? null)}><Pencil /> Ubah</button>}
                          {data.can.delete && <button type="button" className="pap-btn danger" onClick={() => remove(u)}><Trash2 /> Hapus</button>}
                        </div>
                      </div>
                    </td>
                  </tr>,
                  ...u.rows.map((r) => (
                    <tr key={`${u.id}-${r.supplier}`}>
                      <td><div className="pap-cell-title">{r.supplier}</div></td>
                      {RESINS.map((resin) => <td key={resin}><div className="pap-rp-cell"><span className="pap-hb-price">{formatRupiah(r.harga[resin])}</span><PriceDelta value={r.selisih[resin]} /></div></td>)}
                      <td>{r.keterangan ?? '—'}</td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
            {!shown.length && <div className="pap-empty">{items.length ? 'Tidak ada info harga yang cocok dengan filter.' : 'Belum ada info harga. Klik "Tambah harga" untuk mencatat yang pertama.'}</div>}
            <Pager {...paged.pager} noun="tanggal" />
          </div>
        </section>
      )}
      {form && <ResinPriceForm item={form === 'baru' ? null : form} items={items} today={todayWib()} onClose={() => setForm(null)} onSaved={() => { setForm(null); load() }} />}
    </>
  )
}
