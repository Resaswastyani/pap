'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { formatNumber, formatRupiah } from './accurate'
import { dayNumber } from './charts'
import { PriceDelta } from './resin-price-parts'
import { formatDate } from './ui'

export type PricePoint = { tanggal: string; harga: number }
// tone: s1..s4 (warna --viz-*), sama dengan swatch legendanya
export type PriceSeries = { key: string; label: string; tone: string; points: PricePoint[] }
// Titik harga sebelum pencatatan pertama (tanggalnya tidak diketahui), dari selisih yang ikut dicatat
export const SEBELUMNYA = 'sebelumnya'
const color = (s: PriceSeries) => `var(--viz-${s.tone})`
const dateLabel = (d: string) => (d === SEBELUMNYA ? 'Sebelumnya' : formatDate(d))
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

// Grafik garis harga (panah di ujung = arah terakhir); jarak titik mengikuti tanggal sebenarnya
export function ResinPriceChart({ series, label }: { series: PriceSeries[]; label: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [active, setActive] = useState<string | null>(null)
  const uid = useId()
  useEffect(() => {
    if (!host.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))))
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])

  const all = new Set(series.flatMap((s) => s.points.map((p) => p.tanggal)))
  const real = [...all].filter((d) => d !== SEBELUMNYA).sort()
  const dates = all.has(SEBELUMNYA) ? [SEBELUMNYA, ...real] : real
  const ticks = priceTicks(series.flatMap((s) => s.points.map((p) => p.harga)))
  const start = dayNumber(real[0])
  const last = dayNumber(real[real.length - 1])
  // "Sebelumnya" diletakkan sedikit sebelum tanggal pertama
  const first = all.has(SEBELUMNYA) ? start - Math.max(1, (last - start) * 0.15) : start
  const span = Math.max(1, last - first)
  const day = (d: string) => (d === SEBELUMNYA ? first : dayNumber(d))
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const x = (d: string) => PAD.left + 8 + ((day(d) - first) / span) * (width - PAD.left - PAD.right - 16)
  const y = (v: number) => PAD.top + (1 - (v - low) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom)
  // Label tanggal dilewati bila terlalu rapat
  const labels = dates.reduce<string[]>((kept, d) => (!kept.length || x(d) - x(kept[kept.length - 1]) >= 74 ? [...kept, d] : kept), [])
  const pick = (clientX: number) => {
    const at = clientX - (host.current?.getBoundingClientRect().left ?? 0)
    setActive(dates.reduce((best, d) => (Math.abs(x(d) - at) < Math.abs(x(best) - at) ? d : best)))
  }

  return (
    <div className="pap-rp-chart">
      <div className="pap-rp-plot" ref={host} onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={label}>
          <defs>
            {series.map((s) => <marker key={s.key} id={`${uid}${s.key}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="16" markerHeight="16" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 10 5 0 10z" fill={color(s)} stroke="none" /></marker>)}
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" />
              <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">{formatNumber(t)}</text>
            </g>
          ))}
          {labels.map((d) => <text key={d} x={x(d)} y={HEIGHT - 8} textAnchor={d === dates[0] ? 'start' : x(d) > width - 50 ? 'end' : 'middle'}>{dateLabel(d)}</text>)}
          {active && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--viz-axis)" />}
          {series.map((s) => (
            <g key={s.key} stroke={color(s)}>
              <polyline fill="none" strokeWidth={3} strokeLinejoin="round" markerEnd={s.points.length > 1 ? `url(#${uid}${s.key})` : undefined} points={s.points.map((p) => `${x(p.tanggal)},${y(p.harga)}`).join(' ')} />
              {s.points.map((p, i) => ((dates.length <= 20 && (i < s.points.length - 1 || !i)) || p.tanggal === active) && <circle key={p.tanggal} cx={x(p.tanggal)} cy={y(p.harga)} r={p.tanggal === active ? 5 : 3.5} fill={color(s)} strokeWidth={0} />)}
            </g>
          ))}
        </svg>
        {active && (
          <div className="pap-rp-tip" style={{ left: Math.min(Math.max(x(active), 115), width - 115) }}>
            <b>{dateLabel(active)}</b>
            {series.map((s) => {
              const at = s.points.findIndex((p) => p.tanggal === active)
              return at >= 0 && <span key={s.key}><i style={{ background: color(s) }} />{s.label}<strong>{formatRupiah(s.points[at].harga)}</strong>{at > 0 && <PriceDelta value={s.points[at].harga - s.points[at - 1].harga} />}</span>
            })}
          </div>
        )}
      </div>
    </div>
  )
}
