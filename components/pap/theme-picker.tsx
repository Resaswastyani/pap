'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from 'lucide-react'
import type { ThemeMode } from './settings-page'

// Tema warna aksen SIMPAP: Pantone Color of the Year 2000–2026 + warna bebas (kode HEX Pantone lain).
// Disimpan per perangkat (localStorage), sama seperti mode terang / gelap.
export const DEFAULT_ACCENT = '#7c5cfc'
export const PANTONE: { year: string; name: string; code: string; hex: string }[] = [
  { year: '2026', name: 'Cloud Dancer', code: '11-4201', hex: '#f0eee9' },
  { year: '2025', name: 'Mocha Mousse', code: '17-1230', hex: '#a47864' },
  { year: '2024', name: 'Peach Fuzz', code: '13-1023', hex: '#ffbe98' },
  { year: '2023', name: 'Viva Magenta', code: '18-1750', hex: '#bb2649' },
  { year: '2022', name: 'Very Peri', code: '17-3938', hex: '#6667ab' },
  { year: '2021', name: 'Illuminating', code: '13-0647', hex: '#f5df4d' },
  { year: '2021', name: 'Ultimate Gray', code: '17-5104', hex: '#939597' },
  { year: '2020', name: 'Classic Blue', code: '19-4052', hex: '#0f4c81' },
  { year: '2019', name: 'Living Coral', code: '16-1546', hex: '#ff6f61' },
  { year: '2018', name: 'Ultra Violet', code: '18-3838', hex: '#5f4b8b' },
  { year: '2017', name: 'Greenery', code: '15-0343', hex: '#88b04b' },
  { year: '2016', name: 'Rose Quartz', code: '13-1520', hex: '#f7cac9' },
  { year: '2016', name: 'Serenity', code: '15-3919', hex: '#92a8d1' },
  { year: '2015', name: 'Marsala', code: '18-1438', hex: '#955251' },
  { year: '2014', name: 'Radiant Orchid', code: '18-3224', hex: '#b163a3' },
  { year: '2013', name: 'Emerald', code: '17-5641', hex: '#009473' },
  { year: '2012', name: 'Tangerine Tango', code: '17-1463', hex: '#dd4124' },
  { year: '2011', name: 'Honeysuckle', code: '18-2120', hex: '#d94f70' },
  { year: '2010', name: 'Turquoise', code: '15-5519', hex: '#45b5aa' },
  { year: '2009', name: 'Mimosa', code: '14-0848', hex: '#f0c05a' },
  { year: '2008', name: 'Blue Iris', code: '18-3943', hex: '#5a5b9f' },
  { year: '2007', name: 'Chili Pepper', code: '19-1557', hex: '#9b1b30' },
  { year: '2006', name: 'Sand Dollar', code: '13-1106', hex: '#decdbe' },
  { year: '2005', name: 'Blue Turquoise', code: '15-5217', hex: '#53b0ae' },
  { year: '2004', name: 'Tigerlily', code: '17-1456', hex: '#e2583e' },
  { year: '2003', name: 'Aqua Sky', code: '14-4811', hex: '#7bc4c4' },
  { year: '2002', name: 'True Red', code: '19-1664', hex: '#bf1932' },
  { year: '2001', name: 'Fuchsia Rose', code: '17-2031', hex: '#c74375' },
  { year: '2000', name: 'Cerulean', code: '15-4020', hex: '#9bb7d4' },
]

const KEY = 'pap-accent'
const EVENT = 'pap-accent-change'
type Rgb = [number, number, number]
const toRgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const mix = (c: Rgb, to: Rgb, t: number): Rgb => [c[0] + (to[0] - c[0]) * t, c[1] + (to[1] - c[1]) * t, c[2] + (to[2] - c[2]) * t]
function luminance(c: Rgb) {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
// Geser warna ke hitam / putih sampai terbaca di atas latar (kontras >= target)
function readable(c: Rgb, bg: Rgb, target = 4.5) {
  const to: Rgb = luminance(bg) > 0.5 ? [0, 0, 0] : [255, 255, 255]
  for (let t = 0; t <= 1; t += 0.04) { const m = mix(c, to, t); if (contrast(m, bg) >= target) return m }
  return to
}
// Geser rona (hue) warna, saturasi & kecerahan dipertahankan
function hueShift(c: Rgb, deg: number): Rgb {
  const [r, g, b] = c.map((v) => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (d === 0) return c
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (((h * 60 + deg) % 360) + 360) % 360
  const k = (n: number) => (n + h / 30) % 12
  const f = (n: number) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}
const isHex =(v: string | null): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v)

export function applyAccent(hex: string, dark: boolean) {
  const c = toRgb(isHex(hex) ? hex : DEFAULT_ACCENT)
  const surface: Rgb = dark ? [20, 20, 27] : [255, 255, 255]
  const text = readable(c, surface)
  const vars: Record<string, string> = {
    '--pap-accent': toHex(c),
    '--pap-accent-rgb': c.map(Math.round).join(' '),
    '--pap-accent-text': toHex(text),
    '--pap-accent-strong': toHex(dark ? text : readable(mix(c, [0, 0, 0], 0.1), surface)),
    '--pap-accent-deep': toHex(mix(c, [0, 0, 0], 0.15)),
    '--pap-on-accent': contrast([255, 255, 255], c) >= 3 ? '#fff' : '#1b1d2e',
  }
  // Tema penuh: sidebar, latar, kartu & garis ikut diwarnai (versi terang dan gelap); ungu bawaan = tampilan asli
  const tinted = toHex(c) !== DEFAULT_ACCENT
  if (tinted) {
    let side = mix(c, [16, 17, 26], 0.68)
    while (contrast([255, 255, 255], side) < 9) side = mix(side, [0, 0, 0], 0.15)
    // Gradasi: warna pasangan = rona digeser ±35°, tetap terbaca untuk teks di atas tombol
    const onWhite = vars['--pap-on-accent'] === '#fff'
    let g2 = hueShift(c, 35)
    for (let i = 0; i < 12 && contrast(onWhite ? [255, 255, 255] : [27, 29, 46], g2) < 3; i++) g2 = mix(g2, onWhite ? [0, 0, 0] : [255, 255, 255], 0.12)
    let side2 = mix(hueShift(c, -35), [10, 10, 16], 0.78)
    while (contrast([255, 255, 255], side2) < 9) side2 = mix(side2, [0, 0, 0], 0.15)
    Object.assign(vars, {
      '--pap-accent-2': toHex(g2),
      '--pap-accent-2-rgb': g2.map(Math.round).join(' '),
      '--pap-t-sidebar-2': toHex(side2),
      '--pap-td-sidebar-2': toHex(mix(hueShift(c, -35), [12, 12, 18], 0.86)),
      '--pap-t-bg': toHex(mix([244, 245, 248], c, 0.12)),
      '--pap-t-surface': toHex(mix([255, 255, 255], c, 0.035)),
      '--pap-t-border': toHex(mix([230, 232, 239], c, 0.22)),
      '--pap-t-sidebar': toHex(side),
      '--pap-td-bg': toHex(mix([10, 10, 15], c, 0.07)),
      '--pap-td-surface': toHex(mix([20, 20, 27], c, 0.09)),
      '--pap-td-border': toHex(mix([38, 38, 47], c, 0.2)),
      '--pap-td-sidebar': toHex(mix([15, 15, 21], c, 0.12)),
    })
  }
  const root = document.documentElement
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.toggleAttribute('data-pap-tint', tinted)
}

export function readAccent() {
  try { const v = localStorage.getItem(KEY); return isHex(v) ? v.toLowerCase() : DEFAULT_ACCENT } catch { return DEFAULT_ACCENT }
}
export function saveAccent(hex: string) {
  try { if (hex === DEFAULT_ACCENT) localStorage.removeItem(KEY); else localStorage.setItem(KEY, hex) } catch { /* penyimpanan browser tidak tersedia: warna hanya berlaku sampai halaman ditutup */ }
  window.dispatchEvent(new Event(EVENT))
}

// Warna aksen tersimpan, ikut berubah bila dipilih dari menu tema / Pengaturan / tab lain
export function useSavedAccent() {
  const [accent, setAccent] = useState(DEFAULT_ACCENT)
  useEffect(() => {
    const sync = () => setAccent(readAccent())
    sync()
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync) }
  }, [])
  return accent
}

// Pasang warna aksen ke halaman (dihitung ulang saat mode terang / gelap berubah agar teks tetap terbaca)
function useAccent(dark: boolean) {
  const accent = useSavedAccent()
  useEffect(() => { applyAccent(accent, dark) }, [accent, dark])
  return accent
}

// Daftar warna Pantone + warna bebas
export function AccentPicker({ accent }: { accent: string }) {
  const [custom, setCustom] = useState(accent)
  const pick = (hex: string) => { setCustom(hex); saveAccent(hex) }
  const known = accent === DEFAULT_ACCENT || PANTONE.some((p) => p.hex === accent)
  return (
    <div className="pap-accent">
      <div className="pap-accent-grid" aria-label="Warna tema Pantone">
        <button type="button" aria-pressed={accent === DEFAULT_ACCENT} className={accent === DEFAULT_ACCENT ? 'active' : ''} style={{ background: DEFAULT_ACCENT }} title="Ungu SIMPAP (bawaan)" onClick={() => pick(DEFAULT_ACCENT)}>{accent === DEFAULT_ACCENT && <Check />}</button>
        {PANTONE.map((p) => (
          <button key={p.code} type="button" aria-pressed={accent === p.hex} className={accent === p.hex ? 'active' : ''} style={{ background: p.hex }}
            title={`${p.year} · ${p.name} (PANTONE ${p.code})`} aria-label={`${p.name} ${p.year}`} onClick={() => pick(p.hex)}>
            {accent === p.hex && <Check style={{ color: contrast([255, 255, 255], toRgb(p.hex)) >= 3 ? '#fff' : '#1b1d2e' }} />}
          </button>
        ))}
      </div>
      <p className="pap-accent-name">{accent === DEFAULT_ACCENT ? 'Ungu SIMPAP (bawaan)' : (() => { const p = PANTONE.find((x) => x.hex === accent); return p ? `${p.name} · PANTONE ${p.code} · ${p.year}` : `Warna sendiri ${accent.toUpperCase()}` })()}</p>
      <div className="pap-accent-custom">
        <label className={known ? '' : 'active'} title="Pilih warna lain (mis. kode HEX dari Pantone Connect)">
          <input type="color" value={custom} onChange={(e) => pick(e.target.value.toLowerCase())} aria-label="Warna lain" />
          <span>Warna lain</span>
        </label>
        <input className="pap-input" value={custom.toUpperCase()} maxLength={7} aria-label="Kode HEX warna"
          onChange={(e) => { const v = e.target.value.trim().toLowerCase(); setCustom(v.startsWith('#') ? v : `#${v}`); if (isHex(v.startsWith('#') ? v : `#${v}`)) saveAccent(v.startsWith('#') ? v : `#${v}`) }} />
        {accent !== DEFAULT_ACCENT && <button type="button" className="pap-btn" onClick={() => pick(DEFAULT_ACCENT)} title="Kembali ke ungu SIMPAP"><RotateCcw /> Bawaan</button>}
      </div>
    </div>
  )
}

const MODES: [ThemeMode, string, typeof Sun][] = [['light', 'Terang', Sun], ['dark', 'Gelap', Moon], ['system', 'Sistem', Monitor]]

// Tombol tema di topbar: mode terang / gelap / sistem + warna Pantone
export function ThemeMenu({ theme, dark, onTheme }: { theme: ThemeMode; dark: boolean; onTheme: (mode: ThemeMode) => void }) {
  const accent = useAccent(dark)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="pap-theme-wrap" ref={box}>
      <button className="pap-icon-button pap-theme-toggle" onClick={() => setOpen(!open)} aria-label="Ganti tema" aria-expanded={open} title="Tema & warna">
        {dark ? <Moon /> : <Sun />}<i className="pap-theme-dot" style={{ background: 'var(--pap-accent)' }} />
      </button>
      {open && (
        <div className="pap-theme-menu" aria-label="Tema & warna">
          <b>Mode</b>
          <div className="pap-segmented pap-theme-choice">
            {MODES.map(([key, label, Icon]) => <button key={key} type="button" className={theme === key ? 'active' : ''} onClick={() => onTheme(key)}><Icon /> {label}</button>)}
          </div>
          <b><Palette className="pap-inline-icon" /> Warna Pantone Color of the Year</b>
          <AccentPicker accent={accent} />
        </div>
      )}
    </div>
  )
}
