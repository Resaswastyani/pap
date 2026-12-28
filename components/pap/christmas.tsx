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

// Akun yang memakai gambar sendiri sebagai pengganti gunung salju (id user: Sri Yunani)
const IDLE_PICTURES: Record<number, string> = { 38: '/layar-diam-natal-2026.jpg' }
// Dipanggil AppShell: salju dipasang di luar shell, jadi akun yang sedang masuk dititipkan lewat atribut <html>
export function useIdlePicture(userId?: number) {
  useEffect(() => {
    const picture = userId ? IDLE_PICTURES[userId] : undefined
    if (picture) document.documentElement.dataset.papIdle = picture
    return () => { delete document.documentElement.dataset.papIdle }
  }, [userId])
}

// Posisi, ukuran, dan kecepatan tetap (tanpa acak); 12 butir pertama saja yang tampil di HP
const FLAKES = Array.from({ length: 26 }, (_, i) => ({
  left: `${(i * 37 + 5) % 100}%`, size: 9 + ((i * 7) % 10), duration: `${13 + ((i * 5) % 11)}s`, delay: `${-((i * 3.7) % 22)}s`, drift: `${((i * 29) % 90) - 45}px`,
}))

// Pohon pinus gunung: tinggi ramping, tajuk bertingkat dengan salju di tiap tingkat. (x, y) = pangkal batang
function Pine({ x, y, s = 1, tone = 0 }: { x: number; y: number; s?: number; tone?: number }) {
  const [dark, light] = [['#1d4a40', '#2b6353'], ['#3f6f70', '#56878a'], ['#7fa3b5', '#93b5c5']][tone]
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-4-16h8V4h-8z" fill="#5b4335" />
      <path d="M0-78 38-12 20-16 8-9-6-15-20-9-38-12z" fill={dark} />
      <path d="M0-108 31-48 16-52 5-45-8-51-18-46-31-48z" fill={light} />
      <path d="M0-138 24-84 12-88 3-81-7-87-24-84z" fill={dark} />
      <path d="M0-164 16-116 6-120-3-114-16-116z" fill={light} />
      <path d="M0-164 9-137 3-141-4-134-9-137zM0-122 24-84 13-93 4-86-7-94-24-84zM0-88 31-48 18-57 6-49-9-58-31-48zM0-54 38-12 21-23 8-14-8-24-38-12z" fill="#fff" fillOpacity={tone === 2 ? 0.7 : 0.92} />
    </g>
  )
}

// Manusia salju SIMPAP (gambar asli): topi kupluk ungu, syal hijau, sarung tangan merah
function Snowman() {
  return (
    <g transform="translate(800 822)">
      <ellipse cx="0" cy="4" rx="82" ry="12" fill="#b9d0ea" />
      <g stroke="#6b4a35" strokeWidth="6" strokeLinecap="round" fill="none"><path d="M-48-104-92-78" /><g className="pap-snowman-wave"><path d="M48-106 94-142" /><circle cx="99" cy="-147" r="11" fill="#e5484d" stroke="none" /></g></g>
      <circle cx="-96" cy="-75" r="11" fill="#e5484d" />
      <circle cx="0" cy="-48" r="58" fill="#fff" /><path d="M20-103A58 58 0 0 1-22 6 66 66 0 0 0 20-103z" fill="#d7e5f5" />
      <circle cx="0" cy="-138" r="50" fill="#fff" /><path d="M20-184A50 50 0 0 1-16-91 58 58 0 0 0 20-184z" fill="#e1ecf8" />
      <path d="M-40-108q40 24 80 0l4 14q-44 26-88 0z" fill="#22a873" /><path d="m18-92 22-4 10 44-20 5z" fill="#1b8f61" />
      <path d="M-46-160q4-52 46-52t46 52q-46-16-92 0z" fill="#7c5cff" /><path d="M-51-170q51-20 102 0v16q-51-19-102 0z" fill="#fff" /><circle cx="0" cy="-216" r="13" fill="#fff" />
      <g fill="#26304a"><circle cx="-16" cy="-146" r="5" /><circle cx="16" cy="-146" r="5" /><circle cx="0" cy="-66" r="5" /><circle cx="0" cy="-44" r="5" /></g>
      <path d="M-4-138 26-131-4-126z" fill="#ff8f3a" /><path d="M-15-121q14 11 27 1" fill="none" stroke="#26304a" strokeWidth="4" strokeLinecap="round" />
      <circle cx="-28" cy="-130" r="6" fill="#ffc2c8" /><circle cx="31" cy="-122" r="6" fill="#ffc2c8" />
    </g>
  )
}

// [x, y, skala]; bagian tengah (x 580-1020) yang terlihat di HP tegak
const FAR_PINES = [[330, 560, .34], [420, 520, .3], [505, 575, .36], [610, 540, .32], [655, 470, .26], [720, 560, .36], [905, 555, .34], [965, 490, .28], [1010, 570, .36], [1120, 545, .32], [1210, 580, .36], [1330, 560, .32]]
const MID_PINES = [[40, 640, .8], [120, 622, .95], [205, 640, .75], [290, 625, 1], [385, 640, .8], [470, 650, .95], [560, 652, .75], [628, 640, .9], [700, 632, .7], [905, 628, .75], [972, 634, .95], [1050, 640, .75], [1130, 632, 1], [1225, 625, .8], [1310, 625, .95], [1400, 632, .75], [1480, 640, 1], [1565, 650, .8]]
const NEAR_PINES = [[70, 800, 1.6], [235, 790, 1.3], [430, 800, 1.5], [625, 790, 1.15], [1000, 792, 1.25], [1190, 805, 1.55], [1370, 792, 1.3], [1530, 802, 1.6]]

function Layer({ name, children }: { name: string; children: React.ReactNode }) {
  return <svg className={`pap-mount ${name}`} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">{children}</svg>
}

// Tumpukan salju: muncul setelah 15 detik tanpa klik / ketik / gulir, lalu meninggi jadi gunung bersalju sampai menutup layar (~4 menit).
// Tahap: 0 kosong, 1 mulai naik (di belakang tombol), 2 di depan semuanya, 3 layar tertutup penuh. Aktivitas apa pun merontokkannya.
const IDLE_MS = 15_000, TALL_MS = 45_000, FULL_MS = 215_000
function SnowPile() {
  const [stage, setStage] = useState(0)
  const [melting, setMelting] = useState(false)
  const [picture, setPicture] = useState('')
  useEffect(() => {
    let current = 0
    let melt = false
    let timers: ReturnType<typeof setTimeout>[] = []
    const later = (ms: number, run: () => void) => timers.push(setTimeout(run, ms))
    const to = (n: number) => { current = n; setStage(n) }
    const wait = () => {
      timers.forEach(clearTimeout)
      timers = []
      later(IDLE_MS, () => { setPicture(document.documentElement.dataset.papIdle ?? ''); to(1) })
      later(IDLE_MS + TALL_MS, () => to(2))
      later(IDLE_MS + FULL_MS, () => to(3))
    }
    const active = (event: Event) => {
      // Tombol yang sedang tertutup salju jangan sampai terpicu lewat keyboard; pintasan seperti Ctrl+R tetap jalan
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
  // Gambar: disiapkan di tahap 1 (belum terlihat), lalu muncul menutup layar di tahap 2 (1 menit tanpa aktivitas)
  if (picture) return (
    <div className={`pap-snow-pile pap-idle-picture${stage >= 2 ? ' tall full' : ''}${melting ? ' melting' : ''}`}>
      <img src={picture} alt="" />
    </div>
  )
  return (
    <div className={`pap-snow-pile${stage >= 2 ? ' tall' : ''}${stage >= 3 ? ' full' : ''}${melting ? ' melting' : ''}`}>
      <div>
        <div className="pap-mount-sky" />
        <Layer name="back">
          {/* dipendekkan agar puncaknya tidak terpotong di layar lebar */}<g transform="matrix(1 0 0 .8 0 180)"><path d="M-60 900 330 250 720 900zM880 900 1270 200 1680 900z" fill="#dbe7f5" /><path d="M330 250 720 900H400l20-230-70-130zM1270 200l410 700h-340l10-280-90-160z" fill="#b4cae5" />
          <path d="M260 900 640 300 700 250 815 70 900 190 955 240 1360 900z" fill="#f4f8fd" /><path d="M815 70 900 190 955 240 1360 900H880l50-260-90-120 40-130-60-110z" fill="#c2d5ec" />
          <path d="M815 70 780 190 720 270 740 380 660 470M640 300l-30 120-70 70" fill="none" stroke="#c9daee" strokeWidth="7" strokeLinejoin="round" /></g>
          <path d="M-10 900V600q220-80 420-50t400-10 400 10 400 40v310z" fill="#e6eff9" />
          {FAR_PINES.map(([x, y, s]) => <Pine key={x} x={x} y={y} s={s} tone={2} />)}
        </Layer>
        <Layer name="mid">
          <path d="M-10 900V625q170-50 330-15t330 20 320-15 330 0 320 25v260z" fill="#d3e2f4" />
          {MID_PINES.map(([x, y, s]) => <Pine key={x} x={x} y={y} s={s} tone={1} />)}
          <path d="M-10 900V655q190-30 360-10t350 0 340-5 330 0 250 15v245z" fill="#e9f1fa" />
        </Layer>
        <Layer name="front">
          <path d="M-10 900V745q150-45 330-15t340 5 300 0 330-10 330 15v160z" fill="#cfe2f5" />
          {NEAR_PINES.map(([x, y, s]) => <Pine key={x} x={x} y={y} s={s} />)}
          <path d="M-10 900V790q170-35 340-8t330-8 300 0 330 6 330 0v120z" fill="#fff" />
          <Snowman />
        </Layer>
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
      <SnowPile />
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
