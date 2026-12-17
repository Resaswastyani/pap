'use client'

// Pengaturan › IT: peristiwa keamanan (indikasi serangan) 30 hari terakhir. Notifikasi keamanan membuka bagian ini.
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, Notice } from './ui'

const wibDateTime = (iso: string) => new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':')
type SecEvent = { id: number; jenis: string; tingkat: 'rendah' | 'sedang' | 'tinggi'; ip: string | null; user_name: string | null; method: string | null; path: string | null; detail: string | null; user_agent: string | null; created_at: string }
type SecData = { events: SecEvent[]; ringkasan: { jenis: string; label: string; tingkat: SecEvent['tingkat']; aturan: string; hari: number; bulan: number; ip: number }[]; penerima: string[] }
const SEC_TONE: Record<SecEvent['tingkat'], string> = { tinggi: 'danger', sedang: 'warning', rendah: 'neutral' }

// Peristiwa keamanan 30 hari terakhir; notifikasi keamanan membuka bagian ini
export function SecurityPanel({ focus }: { focus?: number }) {
  const [data, setData] = useState<SecData | null>(null)
  const [error, setError] = useState('')
  const ref = useRef<HTMLElement>(null)
  const load = useCallback(() => { api<SecData>('/api/settings/security').then(setData).catch((e) => setError(e.message)) }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (focus && data) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [focus, data])
  const label = (jenis: string) => data?.ringkasan.find((r) => r.jenis === jenis)?.label ?? jenis

  return (
    <section ref={ref} className="pap-table-card pap-sec-card">
      <div className="pap-card-head">
        <div><h2>Keamanan & indikasi serangan</h2><p>30 hari terakhir. Notifikasi dikirim ke divisi Staff IT{data ? `: ${data.penerima.length ? data.penerima.join(', ') : 'belum ada anggota aktif'}` : ''}.</p></div>
        <button type="button" className="pap-icon-button" onClick={load} aria-label="Muat ulang" title="Muat ulang"><RefreshCw /></button>
      </div>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {data && !data.penerima.length && <Notice>Belum ada user aktif di divisi Staff IT, jadi notifikasi keamanan belum terkirim ke siapa pun.</Notice>}
      <div className="pap-sec-grid">
        {(data?.ringkasan ?? []).map((r) => (
          <div key={r.jenis} className={`pap-sec-chip ${r.hari ? SEC_TONE[r.tingkat] : 'quiet'}`}>
            <span>{r.label}</span>
            <strong>{r.hari}<small> hari ini</small></strong>
            <small>{r.bulan}x / 30 hari{r.ip ? ` · ${r.ip} IP` : ''}</small>
            <small className="pap-muted">{r.aturan}</small>
          </div>
        ))}
      </div>
      <div className="pap-table-wrap">
        <table>
          <thead><tr><th>Waktu</th><th>Jenis</th><th>IP</th><th>Akun</th><th>Endpoint</th><th>Keterangan</th></tr></thead>
          <tbody>
            {(data?.events ?? []).map((e) => (
              <tr key={e.id}>
                <td>{wibDateTime(e.created_at.replace(' ', 'T') + '+07:00')}</td>
                <td><span className={`pap-status ${SEC_TONE[e.tingkat]}`}>{label(e.jenis)}</span></td>
                <td><code>{e.ip ?? '—'}</code></td>
                <td>{e.user_name ?? <span className="pap-muted">—</span>}</td>
                <td><code>{e.method} {e.path}</code></td>
                <td><div className="pap-sec-detail">{e.detail}</div>{e.user_agent && <div className="pap-cell-sub pap-sec-ua" title={e.user_agent}>{e.user_agent}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.events.length && <div className="pap-empty"><ShieldCheck /> Belum ada indikasi serangan dalam 30 hari terakhir.</div>}
        {!data && !error && <div className="pap-empty">Memuat...</div>}
      </div>
    </section>
  )
}
