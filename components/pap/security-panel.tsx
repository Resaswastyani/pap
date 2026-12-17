'use client'

// Pengaturan › IT: peristiwa keamanan (indikasi serangan) 30 hari terakhir. Notifikasi keamanan membuka bagian ini.
import { Ban, BellRing, Code, Database, FolderX, Globe, KeyRound, RefreshCw, ShieldAlert, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, Notice } from './ui'

type Level = 'rendah' | 'sedang' | 'tinggi'
type SecEvent = { id: number; jenis: string; tingkat: Level; ip: string | null; user_name: string | null; method: string | null; path: string | null; detail: string | null; user_agent: string | null; created_at: string }
type SecData = { events: SecEvent[]; ringkasan: { jenis: string; label: string; tingkat: Level; aturan: string; hari: number; bulan: number; ip: number }[]; penerima: string[] }

const TONE: Record<Level, string> = { tinggi: 'danger', sedang: 'warning', rendah: 'neutral' }
const LEVEL_LABEL: Record<Level, string> = { tinggi: 'Tinggi', sedang: 'Sedang', rendah: 'Rendah' }
const ICON: Record<string, LucideIcon> = { csrf: Globe, sql_injection: Database, xss: Code, path_traversal: FolderX, login_gagal: KeyRound, akses_ditolak: Ban }

// "2026-12-17 10:32:05" (WIB dari database) -> "17 Des 2026, 10.32"
const waktu = (value: string) => new Date(`${value.replace(' ', 'T')}+07:00`).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const jam = (d: Date) => d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })
// "notifikasi bila ≥5x / 15 menit" -> "≥5x / 15 mnt"
const aturanSingkat = (aturan: string) => (aturan.includes('langsung') ? 'Langsung' : aturan.replace('notifikasi bila ', '').replace(' menit', ' mnt'))

export function SecurityPanel({ focus }: { focus?: number }) {
  const [data, setData] = useState<SecData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [updated, setUpdated] = useState<Date | null>(null)
  const ref = useRef<HTMLElement>(null)
  const load = useCallback(() => {
    api<SecData>('/api/settings/security')
      .then((d) => { setData(d); setUpdated(new Date()) })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { load() }, [load])
  const refresh = () => { setLoading(true); load() }
  useEffect(() => { if (focus && data) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [focus, data])

  const today = data?.ringkasan.reduce((s, r) => s + r.hari, 0) ?? 0
  const month = data?.ringkasan.reduce((s, r) => s + r.bulan, 0) ?? 0
  const state = !data ? 'idle' : today ? 'alert' : 'safe'
  const label = (jenis: string) => data?.ringkasan.find((r) => r.jenis === jenis)?.label ?? jenis

  return (
    <section ref={ref} className={`pap-table-card pap-sec-card is-${state}`}>
      <header className="pap-sec-head">
        <span className="pap-sec-shield" aria-hidden>{state === 'alert' ? <ShieldAlert /> : <ShieldCheck />}</span>
        <div className="pap-sec-title">
          <h2>Keamanan & indikasi serangan</h2>
          <p>Pemantauan 30 hari terakhir{updated ? ` · diperbarui ${jam(updated)}` : ''}</p>
        </div>
        <div className="pap-sec-actions">
          {data && <span className={`pap-sec-state ${state}`}><i aria-hidden />{today ? `${today} indikasi hari ini` : 'Aman hari ini'}</span>}
          <button type="button" className="pap-icon-button" onClick={refresh} disabled={loading} aria-label="Muat ulang" title="Muat ulang"><RefreshCw className={loading ? 'pap-spin' : ''} /></button>
        </div>
      </header>

      {data && (
        <div className="pap-sec-recipients">
          <BellRing aria-hidden />
          <span>Notifikasi ke divisi Staff IT</span>
          {data.penerima.length ? data.penerima.map((n) => <b key={n}>{n}</b>) : <em>belum ada anggota aktif</em>}
        </div>
      )}
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      {data && !data.penerima.length && <Notice>Belum ada user aktif di divisi Staff IT, jadi notifikasi keamanan belum terkirim ke siapa pun.</Notice>}

      <div className="pap-sec-grid">
        {(data?.ringkasan ?? []).map((r) => {
          const Icon = ICON[r.jenis] ?? ShieldAlert
          return (
            <article key={r.jenis} className={`pap-sec-stat ${TONE[r.tingkat]}${r.hari ? ' hot' : ''}`}>
              <div className="pap-sec-stat-top">
                <span className="pap-sec-ico" aria-hidden><Icon /></span>
                <span className="pap-sec-level">{LEVEL_LABEL[r.tingkat]}</span>
              </div>
              <span className="pap-sec-label">{r.label}</span>
              <div className="pap-sec-num"><strong>{r.hari}</strong><small>hari ini</small></div>
              <div className="pap-sec-foot">
                <span>{r.bulan}x · 30 hari{r.ip ? ` · ${r.ip} IP` : ''}</span>
                <span title={r.aturan}><BellRing aria-hidden />{aturanSingkat(r.aturan)}</span>
              </div>
            </article>
          )
        })}
        {!data && !error && Array.from({ length: 6 }, (_, i) => <div key={i} className="pap-sec-stat skeleton" />)}
      </div>

      {data && !data.events.length && (
        <div className="pap-sec-empty">
          <span className="pap-sec-empty-ico" aria-hidden><ShieldCheck /></span>
          <strong>Belum ada indikasi serangan</strong>
          <p>Semua permintaan dalam 30 hari terakhir terlihat normal. Bila ada percobaan serangan, kejadiannya muncul di sini dan Staff IT langsung mendapat notifikasi.</p>
        </div>
      )}

      {!!data?.events.length && (
        <>
          <div className="pap-sec-list-head"><h3>Kejadian terbaru</h3><span>{month} kejadian · 30 hari</span></div>
          <div className="pap-table-wrap">
            <table className="pap-sec-table">
              <thead><tr><th>Waktu</th><th>Jenis</th><th>IP</th><th>Akun</th><th>Endpoint</th><th>Keterangan</th></tr></thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.id}>
                    <td>{waktu(e.created_at)}</td>
                    <td><span className={`pap-status ${TONE[e.tingkat]}`}>{label(e.jenis)}</span></td>
                    <td><code>{e.ip ?? '—'}</code></td>
                    <td>{e.user_name ?? <span className="pap-muted">—</span>}</td>
                    <td><code className="pap-sec-path"><b>{e.method}</b> {e.path}</code></td>
                    <td><div className="pap-sec-detail">{e.detail}</div>{e.user_agent && <div className="pap-cell-sub pap-sec-ua" title={e.user_agent}>{e.user_agent}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
