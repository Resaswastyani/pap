'use client'

import { useState } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import type { Resin, ResinUpdate } from '@/lib/resin-prices'
import { formatNumber } from './accurate'
import { PriceDelta, RESINS } from './resin-price-parts'
import { api, Field, Modal, Notice } from './ui'

type Draft = { key: number; supplier: string; harga: Record<Resin, string>; keterangan: string }
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 7)
const show = (v: string) => (v ? formatNumber(Number(v)) : '')
let nextKey = 0
const blank = (): Draft => ({ key: nextKey++, supplier: '', harga: { hd: '', pp: '', pe: '' }, keterangan: '' })
const toDraft = (source: ResinUpdate): Draft[] => source.rows.map((r) => ({
  key: nextKey++, supplier: r.supplier, keterangan: r.keterangan ?? '',
  harga: { hd: String(r.harga.hd ?? ''), pp: String(r.harga.pp ?? ''), pe: String(r.harga.pe ?? '') },
}))

// Tambah / ubah info harga satu tanggal. Data baru diawali harga terakhir, jadi cukup mengubah yang naik / turun.
export function ResinPriceForm({ item, items, today, onClose, onSaved }: { item: ResinUpdate | null; items: ResinUpdate[]; today: string; onClose: () => void; onSaved: () => void }) {
  const start = item ?? items[0]
  const [tanggal, setTanggal] = useState(item?.tanggal ?? today)
  const [catatan, setCatatan] = useState(item?.catatan ?? '')
  const [rows, setRows] = useState<Draft[]>(() => (start ? toDraft(start) : [blank()]))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const patch = (key: number, change: Partial<Draft>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)))
  const taken = items.some((u) => u.tanggal === tanggal && u.id !== item?.id)

  // Harga supplier itu sebelum tanggal yang sedang diisi
  const previous = (supplier: string, resin: Resin) => {
    const name = supplier.trim().toLowerCase()
    for (const u of items) {
      if (u.tanggal >= tanggal || u.id === item?.id) continue
      const price = u.rows.find((r) => r.supplier.toLowerCase() === name)?.harga[resin]
      if (price) return price
    }
    return null
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api(item ? `/api/resin-prices/${item.id}` : '/api/resin-prices', { method: item ? 'PUT' : 'POST', json: { tanggal, catatan, rows: rows.map(({ supplier, harga, keterangan }) => ({ supplier, harga, keterangan })) } })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal wide title={item ? 'Ubah info harga' : 'Tambah info harga'} subtitle="Rupiah per kg, belum termasuk PPN" onClose={onClose}
      footer={<><button type="button" className="pap-btn" onClick={onClose}>Batal</button><button form="resin-form" className="pap-primary-button" disabled={busy || taken}><Save /> {busy ? 'Menyimpan...' : 'Simpan'}</button></>}>
      <form id="resin-form" onSubmit={save}>
        {error && <Notice onClose={() => setError('')}>{error}</Notice>}
        {taken && <Notice>Info harga tanggal ini sudah ada. Pilih tanggal lain atau ubah data yang sudah ada.</Notice>}
        <div className="pap-form-grid">
          <Field label="Tanggal"><input className="pap-input" type="date" required max={today} value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></Field>
          <Field label="Catatan (opsional)"><input className="pap-input" maxLength={500} value={catatan} onChange={(e) => setCatatan(e.target.value)} /></Field>
        </div>
        {!item && !!start && <p className="pap-hint">Harga di bawah diisi dari info terakhir. Ubah yang naik atau turun, biarkan yang sama.</p>}
        <div className="pap-rp-form">
          {rows.map((r, i) => (
            <fieldset key={r.key}>
              <legend>Supplier {i + 1}</legend>
              <Field label="Nama supplier"><input className="pap-input" required maxLength={80} value={r.supplier} onChange={(e) => patch(r.key, { supplier: e.target.value })} placeholder="mis. BMA" /></Field>
              {RESINS.map((resin) => {
                const before = previous(r.supplier, resin)
                return (
                  <div key={resin}>
                    <Field label={resin.toUpperCase()}><input className="pap-input" inputMode="numeric" value={show(r.harga[resin])} onChange={(e) => patch(r.key, { harga: { ...r.harga, [resin]: digits(e.target.value) } })} placeholder="kosong = tidak ada" /></Field>
                    {before !== null && r.harga[resin] !== '' && <PriceDelta value={Number(r.harga[resin]) - before} />}
                  </div>
                )
              })}
              <Field label="Keterangan"><input className="pap-input" maxLength={255} value={r.keterangan} onChange={(e) => patch(r.key, { keterangan: e.target.value })} placeholder="mis. Indent 14 hari" /></Field>
              <button type="button" className="pap-btn danger" disabled={rows.length === 1} aria-label={`Hapus baris ${r.supplier || i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 /></button>
            </fieldset>
          ))}
        </div>
        <button type="button" className="pap-btn" disabled={rows.length >= 30} onClick={() => setRows([...rows, blank()])}><Plus /> Tambah supplier</button>
      </form>
    </Modal>
  )
}
