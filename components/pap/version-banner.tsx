'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, RefreshCw, Sparkles, X } from 'lucide-react'

// Banner "Versi baru SIMPAP tersedia": tab yang masih memuat versi lama memeriksa versi server berkala (5 menit,
// dan saat tab kembali aktif). Bila berbeda: tampilkan catatan perubahan + pengingat Ctrl+F5 / Ctrl+R.
const LOADED = process.env.NEXT_PUBLIC_APP_VERSION || 'dev'
const CHECK_MS = 5 * 60 * 1000
type Info = { version: string; label?: string | null; changes: { hash: string; date: string; subject: string }[] }

export function VersionBanner() {
  const [info, setInfo] = useState<Info | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [detail, setDetail] = useState(false)

  useEffect(() => {
    if (LOADED === 'dev') return
    let stop = false
    const check = async () => {
      try {
        const res = await fetch(`/api/version?from=${encodeURIComponent(LOADED)}`, { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as Info
        if (!stop && data.version && data.version !== 'dev' && data.version !== LOADED) setInfo(data)
      } catch {
        // offline / server sedang restart: coba lagi di pemeriksaan berikutnya
      }
    }
    const first = setTimeout(check, 20_000)
    const timer = setInterval(check, CHECK_MS)
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stop = true
      clearTimeout(first)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  if (!info || dismissed === info.version) return null
  return (
    <div className="pap-version-banner" aria-live="polite">
      <div className="pap-version-main">
        <Sparkles />
        <div>
          <strong>Versi baru SIMPAP sudah tersedia ({info.label ?? info.version})</strong>
          <span>Tekan <kbd>Ctrl</kbd>+<kbd>F5</kbd> atau <kbd>Ctrl</kbd>+<kbd>R</kbd> untuk memuat ulang agar perubahan terbaru aktif.</span>
        </div>
        <div className="pap-version-actions">
          {!!info.changes.length && <button className="pap-btn" onClick={() => setDetail(!detail)}>{detail ? <ChevronUp /> : <ChevronDown />} Catatan perubahan</button>}
          <button className="pap-primary-button" onClick={() => window.location.reload()}><RefreshCw /> Muat ulang</button>
          <button className="pap-icon-button" aria-label="Nanti" title="Nanti" onClick={() => setDismissed(info.version)}><X /></button>
        </div>
      </div>
      {detail && (
        <ul className="pap-version-changes">
          {info.changes.map((c) => <li key={c.hash}>{c.subject}</li>)}
        </ul>
      )}
    </div>
  )
}
