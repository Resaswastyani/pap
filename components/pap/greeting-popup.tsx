'use client'

import { X } from 'lucide-react'
import { useEffect, useState } from 'react'

// Pop up ucapan hari raya setelah masuk SIMPAP: muncul sekali per hari di tiap perangkat, selama tanggal tampilnya (WIB).
// Lewat tanggal itu hilang sendiri tanpa perlu deploy.
const GREETINGS = [
  { id: 'natal-2026', from: '2026-12-23', to: '2026-12-28', src: '/ucapan-natal-2026.webp', alt: 'Selamat Natal 25 Desember 2026 dari PT. Pandawa Amerta Packindo' },
  { id: 'tahun-baru-2027', from: '2026-12-30', to: '2026-12-31', src: '/ucapan-tahun-baru-2027.webp', alt: 'Selamat Tahun Baru 2027 dari PT. Pandawa Amerta Packindo' },
]
const KEY = 'pap_ucapan'
const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)

export function GreetingPopup() {
  const [shown, setShown] = useState<(typeof GREETINGS)[number] | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // Dicek ulang tiap menit untuk tab yang dibiarkan terbuka sampai hari berikutnya
    const check = () => {
      const today = todayWib()
      const greeting = GREETINGS.find((g) => today >= g.from && today <= g.to) ?? null
      let seen: string | null = null
      try { seen = localStorage.getItem(KEY) } catch { /* penyimpanan browser diblokir: ucapan tetap tampil */ }
      setShown(greeting && seen !== `${greeting.id}:${today}` ? greeting : null)
    }
    check()
    const timer = setInterval(check, 60_000)
    return () => clearInterval(timer)
  }, [])

  const close = () => {
    if (shown) try { localStorage.setItem(KEY, `${shown.id}:${todayWib()}`) } catch { /* penyimpanan browser diblokir: tidak diingat */ }
    setShown(null)
  }
  useEffect(() => {
    if (!shown || !ready) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    // Klik di area gelap di luar gambar juga menutup
    const onClick = (e: MouseEvent) => e.target instanceof Element && e.target.classList.contains('pap-greeting') && close()
    window.addEventListener('keydown', onKey)
    window.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('click', onClick)
    }
  })

  if (!shown) return null
  // Baru tampil setelah gambarnya selesai dimuat; gambar gagal dimuat = tidak ada pop up kosong
  return (
    // aislop-ignore-next-line jsx-a11y/prefer-tag-over-role -- overlay penuh layar yang disembunyikan sampai gambarnya selesai dimuat
    <div className="pap-greeting" hidden={!ready} role="dialog" aria-modal="true" aria-label={shown.alt}>
      <div>
        {/* aislop-ignore-next-line next/no-img-element -- gambar statis yang sudah dikompres; butuh onLoad / naturalWidth asli */}
        <img key={shown.id} src={shown.src} alt={shown.alt} width={1080} height={1350} ref={(el) => { if (el?.complete && el.naturalWidth) setReady(true) }} onLoad={() => setReady(true)} onError={() => setShown(null)} />
        <button type="button" onClick={close} aria-label="Tutup ucapan"><X /></button>
      </div>
    </div>
  )
}
