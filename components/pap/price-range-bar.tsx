import { formatNumber, formatRupiah } from './accurate'

// Rentang harga 12 bulan: bilah dengan penanda posisi harga terakhir (kiri = termurah, kanan = termahal)
export function RangeBar({ min, max, value }: { min: number; max: number; value: number }) {
  const pos = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 50
  return (
    <div className="pap-hb-range" title={`Terendah ${formatRupiah(min)} · tertinggi ${formatRupiah(max)}`}>
      <div className="pap-hb-bar"><i style={{ left: `${pos}%` }} /></div>
      <div className="pap-hb-range-vals"><span>{formatNumber(Math.round(min))}</span><span>{formatNumber(Math.round(max))}</span></div>
    </div>
  )
}
