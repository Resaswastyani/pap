'use client'

import { useEffect, useState } from 'react'
import { Fireworks, Jalan, Kota } from './new-year-scene'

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
  left: `${(i * 37 + 5) % 100}%`, size: 9 + ((i * 7) % 10), duration: `${13 + ((i * 5) % 11)}s`, delay: `${-((i * 3.7) % 22)}s`, drift: `${((i * 29) % 90) - 45}px`,
}))

// Screen saver malam tahun baru: muncul setelah 15 detik tanpa klik / ketik / gulir. Jalan & tokohnya naik dari bawah dulu,
// lalu menit pertama langit malam & kembang api menutup layar. Aktivitas apa pun menurunkannya lagi.
// Tahap: 0 kosong, 1 mulai naik (di belakang tombol), 2 di depan semuanya dan layar tertutup.
const IDLE_MS = 15_000, FULL_MS = 45_000
function NewYearShow() {
  const [stage, setStage] = useState(0)
  const [melting, setMelting] = useState(false)
  useEffect(() => {
    let current = 0
    let melt = false
    let timers: ReturnType<typeof setTimeout>[] = []
    const later = (ms: number, run: () => void) => timers.push(setTimeout(run, ms))
    const to = (n: number) => { current = n; setStage(n) }
    const wait = () => {
      timers.forEach(clearTimeout)
      timers = []
      later(IDLE_MS, () => to(1))
      later(IDLE_MS + FULL_MS, () => to(2))
    }
    const active = (event: Event) => {
      // Tombol yang sedang tertutup gambar jangan sampai terpicu lewat keyboard; pintasan seperti Ctrl+R tetap jalan
      if (event instanceof KeyboardEvent && current >= 2 && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); event.stopPropagation() }
      if (melt) return
      if (!current) return wait()
      melt = true
      setMelting(true)
      timers.forEach(clearTimeout)
      timers = []
      later(700, () => { melt = false; setMelting(false); to(0); wait() })
    }
    const events = ['pointerdown', 'keydown', 'wheel'] as const
    events.forEach((name) => window.addEventListener(name, active, { capture: true, passive: name === 'wheel' }))
    wait()
    return () => { timers.forEach(clearTimeout); events.forEach((name) => window.removeEventListener(name, active, true)) }
  }, [])
  if (!stage) return null
  return (
    <div className={`pap-fest${stage >= 2 ? ' full' : ''}${melting ? ' melting' : ''}`}>
      <div>
        {stage >= 2 && <><div className="pap-fest-sky" /><Fireworks /><Kota /><p className="pap-fest-title">Happy New Year<b>2027</b></p></>}
        <Jalan />
      </div>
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
      <NewYearShow />
      {FLAKES.map((f, i) => (
        <i key={i} style={{ left: f.left, fontSize: f.size, animationDuration: f.duration, animationDelay: f.delay, '--drift': f.drift, '--dur': f.duration } as React.CSSProperties}>{i % 3 ? '❄\uFE0E' : '•'}</i>
      ))}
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
