'use client'

import { useEffect, useRef } from 'react'

// Screen saver malam tahun baru: polisi memergoki sekelompok anak muda yang main kembang api di jalan, langit penuh kembang api.
// Semua gambar dibuat sendiri (SVG); kembang api digambar di canvas supaya tetap bergerak di perangkat yang efek animasinya dimatikan.

const WARNA = ['#ff5a6e', '#ffd34d', '#5ce1ff', '#8dff8a', '#c58bff', '#ff9f43', '#ff7ad9', '#ffffff']
const acak = (min: number, max: number) => min + Math.random() * (max - min)
const pilih = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
type Butir = { x: number; y: number; vx: number; vy: number; umur: number; lama: number; warna: string; besar: number; berat: number }
type Roket = { x: number; y: number; vx: number; vy: number; target: number; warna: string }
const MAKS_BUTIR = 1800

export function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let w = 0, h = 0, skala = 1, frame = 0, lalu = 0, berikut = 0
    let butir: Butir[] = []
    let roket: Roket[] = []
    const ukur = () => {
      w = canvas.width = window.innerWidth
      h = canvas.height = window.innerHeight
      skala = Math.max(0.55, Math.min(1.25, Math.min(w, h) / 800))
    }
    const ledak = (x: number, y: number, warna: string) => {
      const bentuk = pilih(['bola', 'bola', 'cincin', 'dahlia', 'willow'] as const)
      const kedua = pilih(WARNA)
      const n = bentuk === 'cincin' ? 40 : bentuk === 'willow' ? 64 : 84
      const daya = acak(230, 400) * skala
      for (let i = 0; i < n && butir.length < MAKS_BUTIR; i++) {
        const sudut = (i / n) * Math.PI * 2
        const laju = daya * (bentuk === 'cincin' ? 0.9 : bentuk === 'dahlia' ? (i % 2 ? 1 : 0.55) : Math.sqrt(Math.random()))
        const willow = bentuk === 'willow'
        butir.push({ x, y, vx: Math.cos(sudut) * laju, vy: Math.sin(sudut) * laju, umur: 0, lama: willow ? acak(1.8, 2.7) : acak(1, 1.8), warna: willow ? '#ffd98a' : i % 3 ? warna : kedua, besar: acak(1.8, 3.4) * skala, berat: willow ? 75 : 45 })
      }
    }
    const luncur = () => {
      const target = h * acak(0.08, 0.42)
      roket.push({ x: w * acak(0.06, 0.94), y: h * 0.78, vx: acak(-28, 28), vy: -h * acak(0.75, 1), target, warna: pilih(WARNA) })
    }
    const gambar = (t: number) => {
      frame = requestAnimationFrame(gambar)
      if (t - lalu < 30) return
      const dt = Math.min(0.1, (t - lalu) / 1000)
      lalu = t
      // Jejak: gambar lama dipudarkan sedikit demi sedikit, langit di belakang tetap terlihat
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgb(0 0 0 / .2)'
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      if (t > berikut) {
        luncur()
        if (Math.random() < 0.5) luncur()
        berikut = t + acak(180, 460)
      }
      roket = roket.filter((r) => {
        const [x, y] = [r.x, r.y]
        r.x += r.vx * dt
        r.y += r.vy * dt
        ctx.globalAlpha = 0.9
        ctx.strokeStyle = '#ffe9b0'
        ctx.lineWidth = 2.6 * skala
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(r.x, r.y)
        ctx.stroke()
        if (r.y > r.target) return true
        ledak(r.x, r.y, r.warna)
        return false
      })
      butir = butir.filter((b) => {
        b.umur += dt
        if (b.umur >= b.lama) return false
        const redam = 1 - 1.35 * dt
        b.vx *= redam
        b.vy = b.vy * redam + b.berat * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        const sisa = 1 - b.umur / b.lama
        ctx.globalAlpha = Math.min(1, sisa * 1.5)
        ctx.fillStyle = b.warna
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.besar * (0.5 + sisa / 2), 0, 7)
        ctx.fill()
        return true
      })
      ctx.globalAlpha = 1
    }
    ukur()
    // Langsung meriah sejak awal
    for (let i = 0; i < 4; i++) ledak(w * (0.14 + i * 0.24), h * acak(0.12, 0.4), pilih(WARNA))
    window.addEventListener('resize', ukur)
    frame = requestAnimationFrame(gambar)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', ukur) }
  }, [])
  return <canvas ref={ref} className="pap-fest-sky-works" />
}

const KULIT = '#e8b48c'
type Gaya = 'polos' | 'jabrik' | 'topi' | 'kuncir'

function Rambut({ gaya, warna }: { gaya: Gaya; warna: string }) {
  if (gaya === 'topi') return <><path d="M-37-164a37 37 0 0 1 74 0z" fill={warna} /><path d="M20-172h36q6 8-4 9H20z" fill={warna} /></>
  if (gaya === 'jabrik') return <path d="m-38-158-4-22 11 5-2-22 15 12 4-21 14 17 13-17 5 20 15-9-3 21 10-1-5 17q-16-18-37-17t-36 17z" fill={warna} />
  return <>{gaya === 'kuncir' && <path className="pap-fest-wave" style={{ transformOrigin: '-32px -168px' }} d="M-32-172q-34 0-32 38 14-20 34-18z" fill={warna} />}<path d="M-38-152q-4-46 38-46t38 44q-12-20-34-21-30 0-42 23z" fill={warna} /></>
}

// Wajah panik: mata membelalak, mulut menganga, keringat
function Wajah() {
  return (
    <>
      <circle cx="0" cy="-158" r="36" fill={KULIT} />
      <circle cx="4" cy="-160" r="8" fill="#fff" /><circle cx="25" cy="-160" r="8" fill="#fff" />
      <circle cx="6" cy="-159" r="3.6" fill="#26304a" /><circle cx="27" cy="-159" r="3.6" fill="#26304a" />
      <path d="m-4-174 11-4M22-178l10 4" stroke="#3b2a22" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="15" cy="-139" rx="8" ry="7" fill="#7a2130" /><path d="M9-137q6 7 12 0z" fill="#ff8d95" />
      <path d="M-22-176q-7 11 0 12t0-12z" fill="#8fdcff" />
    </>
  )
}

function KembangApi({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 0v-30" stroke="#c9ced8" strokeWidth="3" strokeLinecap="round" />
      <circle cx="0" cy="-38" r="30" fill="#ffd34d" fillOpacity=".22" />
      <g className="pap-fest-spark" style={{ transformOrigin: '0 -38px' }}><path d="M0-64v52M-26-38h52M-18-56l36 36M18-56l-36 36M-8-60 8-16M8-60-8-16" stroke="#ffe27a" strokeWidth="2.6" strokeLinecap="round" /><circle cx="0" cy="-38" r="6" fill="#fff" /></g>
    </g>
  )
}

type Anak = { x: number; y: number; s?: number; baju: string; celana: string; rambut: string; gaya: Gaya; kiri?: boolean; bawa?: 'kembang' | 'roket'; jeda?: number }
function AnakLari({ x, y, s = 1, baju, celana, rambut, gaya, kiri, bawa, jeda = 0 }: Anak) {
  const delay = { animationDelay: `${jeda}s` }
  return (
    <g transform={`translate(${x} ${y}) scale(${kiri ? -s : s} ${s})`}>
      <ellipse cx="0" cy="2" rx="46" ry="7" fill="#000" fillOpacity=".3" />
      <g className="pap-fest-bob" style={delay}>
        <g transform="rotate(9 0 -60)" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path className="pap-fest-leg" style={{ transformOrigin: '0 -66px', ...delay }} d="M-4-66-24-38-50-32" stroke={celana} strokeWidth="17" />
          <path className="pap-fest-arm" style={{ transformOrigin: '-14px -110px', ...delay }} d="M-14-110-40-92-54-108" stroke={KULIT} strokeWidth="12" />
          <g className="pap-fest-leg balik" style={{ transformOrigin: '4px -66px', ...delay }}><path d="M4-66 30-46 24-14" stroke={celana} strokeWidth="17" /><path d="M22-8h16" stroke="#fff" strokeWidth="13" /></g>
          <path d="M-22-120q22-8 44 0l4 56q-26 8-50 0z" fill={baju} />
          <g className="pap-fest-arm balik" style={{ transformOrigin: '14px -110px', ...delay }}>
            {bawa === 'kembang' && <KembangApi x={52} y={-124} />}
            {bawa === 'roket' && <g transform="translate(52 -124) rotate(18)"><path d="M0 26v-66" stroke="#d9b38c" strokeWidth="4" /><path d="M-8-22h16v-34H-8z" fill="#ff5a6e" /><path d="M-8-44h16v7H-8z" fill="#fff" /><path d="m-11-56 11-18 11 18z" fill="#ffd34d" /></g>}
            <path d="M14-110 38-98 52-122" stroke={KULIT} strokeWidth="12" />
          </g>
          <Wajah /><Rambut gaya={gaya} warna={rambut} />
        </g>
      </g>
    </g>
  )
}

function KepalaPolisi() {
  return (
    <>
      <circle cx="0" cy="-206" r="40" fill={KULIT} />
      <path d="M-40-208q-2 14 4 24l6-26z" fill="#33261f" />
      <circle cx="10" cy="-206" r="4.6" fill="#26304a" /><circle cx="29" cy="-206" r="4.6" fill="#26304a" />
      <path d="m0-222 15 5M37-222l-11 5" stroke="#33261f" strokeWidth="5" strokeLinecap="round" />
      <path d="M4-190q8-9 16-3 8-6 16 3-8 5-16 1-8 4-16-1z" fill="#33261f" />
      <path d="M-46-234q46-20 92 0l-3 16q-43-13-86 0z" fill="#3f3024" /><path d="M-56-238q0-36 56-38t58 38q-57-22-114 0z" fill="#5a4636" />
      <path d="M-45-230q45-17 90 0v7q-45-16-90 0z" fill="#ffd34d" /><path d="M8-222q30-4 48 10-24 3-46-2z" fill="#1d1712" />
      <circle cx="6" cy="-254" r="9" fill="#ffd34d" />
    </>
  )
}
const BadanPolisi = () => (
  <>
    <path d="M-32-162q32-12 64 0l6 84q-38 10-76 0z" fill="#b08a5c" />
    <path d="M-30-160q14-6 22-6l2 82q-20 0-31-4zM30-160q-14-6-22-6L6-84q20 0 31-4z" fill="#c8f04a" /><path d="M-36-124q34 9 72 0v11q-36 9-72 0z" fill="#eef2f5" />
    <path d="M-38-84q38 9 76 0v13q-38 9-76 0z" fill="#2a211b" /><path d="M-8-83H8v13H-8z" fill="#ffd34d" />
  </>
)

// Tengah layar (selalu terlihat di HP): polisi memegang kerah anak yang tertangkap basah
function Tertangkap() {
  return (
    <g transform="translate(765 838) scale(1.12)">
      <ellipse cx="55" cy="4" rx="135" ry="12" fill="#000" fillOpacity=".32" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M-14-76-20-12M14-76 20-12" stroke="#4a382b" strokeWidth="24" /><path d="M-24-4h18M18-4h18" stroke="#15110e" strokeWidth="16" />
        <BadanPolisi />
        <g className="pap-fest-wave" style={{ transformOrigin: '-28px -150px' }}><path d="M-28-150-78-160-88-206" stroke="#b08a5c" strokeWidth="19" /><circle cx="-89" cy="-214" r="12" fill={KULIT} /><path d="M-89-222v-25" stroke={KULIT} strokeWidth="9" /></g>
        <KepalaPolisi />
        <g className="pap-fest-dangle" style={{ transformOrigin: '112px -150px' }}>
          <g transform="translate(112 -26)">
            <path className="pap-fest-leg" style={{ transformOrigin: '-8px -66px' }} d="M-8-66-20-36-12-10" stroke="#35508f" strokeWidth="17" />
            <path className="pap-fest-leg balik" style={{ transformOrigin: '8px -66px' }} d="M8-66 22-38 34-14" stroke="#35508f" strokeWidth="17" />
            <path d="M-22-120q22-8 44 0l4 56q-26 8-50 0z" fill="#ff7a45" /><path d="M-24-90q24 8 49 0v12q-25 8-50 0z" fill="#fff" fillOpacity=".85" />
            <path d="M-16-112-40-138-34-170M16-112 44-138 42-172" stroke={KULIT} strokeWidth="12" />
            <Wajah /><Rambut gaya="jabrik" warna="#2b2230" />
          </g>
        </g>
        <path d="M28-150 62-134 92-146" stroke="#b08a5c" strokeWidth="19" /><circle cx="96" cy="-147" r="12" fill={KULIT} />
      </g>
      <KembangApi x={170} y={2} />
    </g>
  )
}

// Polisi kedua: lari mengejar sambil meniup peluit
function PolisiLari() {
  return (
    <g transform="translate(395 828)">
      <ellipse cx="0" cy="4" rx="60" ry="9" fill="#000" fillOpacity=".3" />
      <g className="pap-fest-bob"><g transform="rotate(8 0 -80)" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path className="pap-fest-leg" style={{ transformOrigin: '-6px -78px' }} d="M-6-78-30-44-62-38" stroke="#4a382b" strokeWidth="23" />
        <path className="pap-fest-leg balik" style={{ transformOrigin: '8px -78px' }} d="M8-78 38-52 32-12" stroke="#4a382b" strokeWidth="23" />
        <path className="pap-fest-arm" style={{ transformOrigin: '-26px -148px' }} d="M-26-148-58-126-70-146" stroke="#b08a5c" strokeWidth="19" />
        <BadanPolisi /><KepalaPolisi />
        <path d="M34-188h20v11H40z" fill="#ffd34d" /><g className="pap-fest-spark" style={{ transformOrigin: '62px -186px' }}><path d="m66-194 16-9M68-184h20M66-174l16 8" stroke="#fff" strokeWidth="4" /></g>
        <path d="M28-148 68-140 104-156" stroke="#b08a5c" strokeWidth="19" /><circle cx="110" cy="-159" r="12" fill={KULIT} />
      </g></g>
    </g>
  )
}

function MobilPolisi() {
  return (
    <g transform="translate(150 806)">
      <ellipse cx="0" cy="4" rx="160" ry="10" fill="#000" fillOpacity=".35" />
      <path d="M-150-20v-44q4-18 40-22l34-46q8-10 24-10H36q14 0 24 12l34 42q44 4 54 24v44z" fill="#e9edf3" /><path d="M-150-50h298v18h-298z" fill="#3f6fd8" />
      <path d="m-88-86 24-34q5-6 14-6h36v40zM0-126h32q9 0 15 8l24 32H0z" fill="#22304f" />
      <text x="-2" y="-36" textAnchor="middle" fontSize="15" fontWeight="800" letterSpacing="4" fill="#fff">POLISI</text>
      <g className="pap-fest-siren"><path d="M-34-158h28v16h-28z" fill="#ff4155" /><circle cx="-20" cy="-152" r="42" fill="#ff4155" fillOpacity=".25" /></g>
      <g className="pap-fest-siren balik"><path d="M-6-158h28v16H-6z" fill="#3d8bff" /><circle cx="8" cy="-152" r="42" fill="#3d8bff" fillOpacity=".25" /></g>
      <path d="M148-58l120-22v74L148-44z" fill="#fff3c0" fillOpacity=".2" /><path d="M134-62h14v14h-14z" fill="#ffe27a" />
      {[-88, 88].map((x) => <g key={x}><circle cx={x} cy="-20" r="25" fill="#171b26" /><circle cx={x} cy="-20" r="11" fill="#a9b3c4" /></g>)}
    </g>
  )
}

// [x, lebar, tinggi]
const GEDUNG = [[-10, 120, 230], [105, 90, 320], [190, 130, 260], [315, 80, 380], [390, 120, 290], [505, 95, 240], [595, 85, 345], [675, 125, 270], [795, 80, 410], [870, 110, 300], [975, 95, 250], [1065, 85, 360], [1145, 130, 280], [1270, 90, 390], [1355, 115, 250], [1465, 150, 330]]
const DASAR = 720

export function Kota() {
  return (
    <svg className="pap-fest-layer kota" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
      {GEDUNG.map(([x, lebar, tinggi], i) => (
        <g key={x}>
          <path d={`M${x} ${DASAR + 60}v${-tinggi - 60}h${lebar}v${tinggi + 60}z`} fill={i % 2 ? '#1a2350' : '#222c60'} />
          {Array.from({ length: Math.floor((tinggi - 30) / 34) * 3 }, (_, n) => (n * 7 + i * 5) % 4 !== 0 && (
            <path key={n} d={`M${x + 14 + (n % 3) * ((lebar - 42) / 2)} ${DASAR - tinggi + 20 + Math.floor(n / 3) * 34}h14v16h-14z`} fill={(n + i) % 5 ? '#ffd98a' : '#8fdcff'} fillOpacity={(n + i) % 3 ? 0.75 : 0.35} />
          ))}
        </g>
      ))}
    </svg>
  )
}

export function Jalan() {
  return (
    <svg className="pap-fest-layer jalan" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
      <path d="M-10 740q90-60 180-22 70-46 170-4 90-40 170 2 100-44 190 2 80-42 170 0 90-44 190 2 80-40 170-2 90-40 190 6 90-34 170 16v170H-10z" fill="#12351f" />
      <path d="M-10 742h1620v170H-10z" fill="#5a6486" /><path d="M-10 764h1620v148H-10z" fill="#30374f" /><path d="M-10 760h1620v7H-10z" fill="#828cae" />
      {[20, 240, 460, 680, 900, 1120, 1340, 1560].map((x) => <path key={x} d={`M${x} 868h120l8 9H${x - 8}z`} fill="#f3d36a" fillOpacity=".8" />)}
      <MobilPolisi />
      <PolisiLari />
      <AnakLari x={552} y={800} s={0.92} baju="#7c5cff" celana="#2b3350" rambut="#e5484d" gaya="topi" bawa="roket" jeda={-0.2} />
      <Tertangkap />
      <AnakLari x={1045} y={822} baju="#22b27c" celana="#5b4a8a" rambut="#33211c" gaya="kuncir" bawa="kembang" jeda={-0.1} />
      <AnakLari x={1215} y={802} s={0.95} baju="#ffd34d" celana="#35508f" rambut="#241d2b" gaya="polos" bawa="roket" jeda={-0.3} />
      <AnakLari x={1370} y={830} s={1.05} baju="#ff5a8a" celana="#2b3350" rambut="#3d8bff" gaya="topi" bawa="kembang" />
      <AnakLari x={1505} y={804} s={0.92} baju="#4cc3ff" celana="#5b3b2b" rambut="#3a2a20" gaya="jabrik" jeda={-0.15} />
    </svg>
  )
}
