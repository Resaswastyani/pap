import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import { formatNumber } from './accurate'
import type { Resin } from '@/lib/resin-prices'

export const RESINS: Resin[] = ['hd', 'pp', 'pe']

// Naik (merah) / turun (hijau) / sama dibanding info harga sebelumnya
export function PriceDelta({ value }: { value: number | null }) {
  if (value === null) return null
  if (value === 0) return <span className="pap-hb-delta flat"><Minus /> Sama</span>
  const Icon = value > 0 ? TrendingUp : TrendingDown
  return <span className={`pap-hb-delta ${value > 0 ? 'up' : 'down'}`}><Icon /> {value > 0 ? 'Naik' : 'Turun'} {formatNumber(Math.abs(value))}</span>
}
