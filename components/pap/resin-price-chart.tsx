'use client'

import { useEffect, useRef, useState } from 'react'
import { formatNumber, formatRupiah } from './accurate'
import { dayNumber } from './charts'
import { formatDate } from './ui'

export type PricePoint = { tanggal: string; harga: number }
export type PriceSeries = { supplier: string; points: PricePoint[] }
const TONES = ['var(--viz-s1)', 'var(--viz-s2)', 'var(--viz-s3)', 'var(--viz-s4)', 'var(--viz-brand)']
const HEIGHT = 240
const PAD = { left: 54, right: 16, top: 14, bottom: 30 }

// Rentang sumbu harga dibulatkan (tidak mulai dari nol supaya naik / turun ratusan rupiah tetap terlihat)
function priceTicks(values: number[]) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const step = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].find((s) => (max - min) / s <= 4) ?? 250000
  const ticks: number[] = []
  for (let t = Math.floor(min / step) * step; t < max + step; t += step) ticks.push(t)
  return ticks.length > 1 ? ticks : [ticks[0], ticks[0] + step]
}

// Grafik garis harga per supplier; jarak titik mengikuti tanggal sebenarnya
export function ResinPriceChart({ series, label }: { series: PriceSeries[]; label: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [active, setActive] = useState<string | null>(null)
  useEffect(() => {
    if (!host.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))))
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])

  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.tanggal)))].sort()
  const ticks = priceTicks(series.flatMap((s) => s.points.map((p) => p.harga)))
  const first = dayNumber(dates[0])
  const span = Math.max(1, dayNumber(dates[dates.length - 1]) - first)
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const x = (d: string) => PAD.left + 8 + ((dayNumber(d) - first) / span) * (width - PAD.left - PAD.right - 16)
  const y = (v: number) => PAD.top + (1 - (v - low) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom)
  // Label tanggal dilewati bila terlalu rapat
  const labels = dates.reduce<string[]>((kept, d) => (!kept.length || x(d) - x(kept[kept.length - 1]) >= 74 ? [...kept, d] : kept), [])
  const pick = (clientX: number) => {
    const at = clientX - (host.current?.getBoundingClientRect().left ?? 0)
    setActive(dates.reduce((best, d) => (Math.abs(x(d) - at) < Math.abs(x(best) - at) ? d : best)))
  }

  return (
    <div className="pap-rp-chart">
      <ul className="pap-rp-legend">{series.map((s, i) => <li key={s.supplier}><i style={{ background: TONES[i % TONES.length] }} />{s.supplier}</li>)}</ul>
      <div className="pap-rp-plot" ref={host} onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={label}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">{formatNumber(t)}</text>
            </g>
          ))}
          {labels.map((d) => <text key={d} x={x(d)} y={HEIGHT - 8} textAnchor={d === dates[0] ? 'start' : x(d) > width - 50 ? 'end' : 'middle'}>{formatDate(d)}</text>)}
          {active && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--viz-axis)" />}
          {series.map((s, i) => (
            <g key={s.supplier} stroke={TONES[i % TONES.length]}>
              <polyline fill="none" strokeWidth={2} strokeLinejoin="round" points={s.points.map((p) => `${x(p.tanggal)},${y(p.harga)}`).join(' ')} />
              {s.points.map((p) => (dates.length <= 20 || p.tanggal === active) && <circle key={p.tanggal} cx={x(p.tanggal)} cy={y(p.harga)} r={p.tanggal === active ? 5 : 3.5} fill={TONES[i % TONES.length]} strokeWidth={0} />)}
            </g>
          ))}
        </svg>
        {active && (
          <div className="pap-rp-tip" style={{ left: Math.min(Math.max(x(active), 90), width - 90) }}>
            <b>{formatDate(active)}</b>
            {series.map((s, i) => {
              const point = s.points.find((p) => p.tanggal === active)
              return point && <span key={s.supplier}><i style={{ background: TONES[i % TONES.length] }} />{s.supplier}<strong>{formatRupiah(point.harga)}</strong></span>
            })}
          </div>
        )}
      </div>
    </div>
  )
}
