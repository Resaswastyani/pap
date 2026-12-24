'use client'

import { useEffect, useState } from 'react'

// Ornamen Natal: tampil s/d 9 Januari 2027 (WIB), setelah itu hilang sendiri tanpa perlu deploy.
// Topi di nama menu & logo murni CSS (html.pap-xmas di globals.css).
const XMAS_END = Date.parse('2027-01-10T00:00:00+07:00')
export const isXmas = (now = Date.now()) => now < XMAS_END

export function useXmas() {
  // Mulai dari false agar HTML server & browser sama; dicek ulang tiap menit untuk tab yang dibiarkan terbuka
  const [on, setOn] = useState(false)
  useEffect(() => {
    const check = () => setOn(isXmas())
    check()
    const timer = setInterval(check, 60_000)
    return () => clearInterval(timer)
  }, [])
  return on
}

// Posisi, ukuran, dan kecepatan tetap (tanpa acak); 12 butir pertama saja yang tampil di HP
const FLAKES = Array.from({ length: 26 }, (_, i) => ({
  left: `${(i * 37 + 5) % 100}%`, size: 9 + ((i * 7) % 10), duration: `${13 + ((i * 5) % 11)}s`, delay: `${-((i * 3.7) % 22)}s`, drift: `${((i * 29) % 90) - 45}px`, y: `${(i * 57 + 8) % 91}%`,
}))

// Tumpukan salju di dasar layar: meninggi pelan selama halaman dibiarkan (animasi CSS), rontok saat pengguna klik / ketuk, lalu mulai lagi dari nol
function SnowPile() {
  const [round, setRound] = useState(0)
  const [melting, setMelting] = useState(false)
  useEffect(() => {
    const melt = () => setMelting(true)
    window.addEventListener('pointerdown', melt, true)
    return () => window.removeEventListener('pointerdown', melt, true)
  }, [])
  useEffect(() => {
    if (!melting) return
    const timer = setTimeout(() => { setRound((n) => n + 1); setMelting(false) }, 700)
    return () => clearTimeout(timer)
  }, [melting])
  return (
    <div key={round} className={melting ? 'pap-snow-pile melting' : 'pap-snow-pile'}>
      <div><svg viewBox="0 0 1200 100" preserveAspectRatio="none">
        <path d="M0 42C90 12 190 10 290 34s190 26 300 2 210-26 320 2 190 22 290-10V100H0z" fill="#cfe2f5" />
        <path d="M0 58c110-26 210-22 330-2s220 20 340-4 230-18 320 4 150 14 210-6V100H0z" fill="#fff" />
      </svg></div>
    </div>
  )
}

export function ChristmasSnow() {
  const on = useXmas()
  useEffect(() => {
    document.documentElement.classList.toggle('pap-xmas', on)
    return () => document.documentElement.classList.remove('pap-xmas')
  }, [on])
  if (!on) return null
  return (
    <div className="pap-snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <i key={i} style={{ left: f.left, fontSize: f.size, animationDuration: f.duration, animationDelay: f.delay, '--drift': f.drift, '--y': f.y } as React.CSSProperties}>{i % 3 ? '❄\uFE0E' : '•'}</i>
      ))}
      <SnowPile />
    </div>
  )
}

function Tree({ x = 0, y = 0, scale = 1 }: { x?: number; y?: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x="17" y="46" width="6" height="8" rx="1" fill="#8a5a3a" />
      <path d="M20 24 38 47H2z" fill="#1f7a4d" />
      <path d="M20 14 34 34H6z" fill="#2a9460" />
      <path d="M20 5 30 21H10z" fill="#37ad73" />
      <path d="M10 21q10 5 20 0M6 34q14 6 28 0" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="1.4" strokeLinecap="round" />
      <path d="m20 0 1.7 3.6 4 .5-2.9 2.7.7 3.9L20 8.8l-3.5 1.9.7-3.9-2.9-2.7 4-.5z" fill="#ffd34d" />
      <g className="pap-tree-lights"><circle cx="16" cy="18" r="1.8" fill="#ff5a52" /><circle cx="25" cy="30" r="1.9" fill="#ffd34d" /><circle cx="13" cy="31" r="1.8" fill="#6cc4ff" /><circle cx="20" cy="41" r="2" fill="#ff5a52" /><circle cx="30" cy="43" r="1.8" fill="#6cc4ff" /><circle cx="9" cy="43" r="1.8" fill="#ffd34d" /></g>
    </g>
  )
}

// Pohon kecil di judul halaman (semua ukuran layar) & deretan pohon di bawah menu samping
export function ChristmasTree({ scene = false }: { scene?: boolean }) {
  const on = useXmas()
  if (!on) return null
  return scene ? (
    <svg className="pap-xmas-scene" viewBox="0 0 220 62" aria-hidden="true">
      <Tree x={22} y={14} scale={0.75} /><Tree x={88} /><Tree x={164} y={18} scale={0.68} />
      <path d="M0 56q28-8 58-2t56-1 54 0 52-1v10H0z" fill="#fff" fillOpacity=".9" />
    </svg>
  ) : <svg className="pap-xmas-tree" viewBox="0 0 40 55" aria-hidden="true"><Tree /></svg>
}
