'use client'

// Bagian AI Agent WhatsApp: lampiran pesan (file / screenshot ditempel) dan kotak rekening PPN / Non PPN + QRIS.
import { useEffect, useState } from 'react'
import { Download, ExternalLink, FileText, Paperclip, Trash2, Upload, X } from 'lucide-react'
import { api, confirmDialog, Field, Notice } from './ui'

// ---------- Penampil gambar (lightbox) di dalam halaman: tutup dengan tombol X, Esc, atau klik di luar gambar ----------
export function ImageViewer({ src, title, onClose }: { src: string; title?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <dialog open className="pap-lightbox" aria-modal="true" aria-label={title ?? 'Gambar'}>
      {/* Area gelap di belakang gambar: klik untuk menutup */}
      <button type="button" className="pap-lightbox-backdrop" onClick={onClose} aria-label="Tutup" tabIndex={-1} />
      <div className="pap-lightbox-bar">
        <span>{title ?? 'Gambar'}</span>
        <a className="pap-lightbox-btn" href={`${src}${src.includes('?') ? '&' : '?'}download=1`} download title="Unduh"><Download /> Unduh</a>
        <a className="pap-lightbox-btn" href={src} target="_blank" rel="noreferrer" title="Buka di tab baru" aria-label="Buka di tab baru"><ExternalLink /></a>
        <button type="button" className="pap-lightbox-btn" onClick={onClose} aria-label="Tutup" title="Tutup (Esc)"><X /></button>
      </div>
      {/* aislop-ignore-next-line next/no-img-element -- gambar chat privat lewat API (bukan aset statis) */}
      <img src={src} alt={title ?? 'Gambar'} />
    </dialog>
  )
}

// ---------- Lampiran (file semua format / screenshot yang ditempel Ctrl+V) ----------
export type Lampiran = { name: string; mime: string; base64: string; size: number; preview: string | null }
const LAMPIRAN_MAX = 15 * 1024 * 1024
const fileSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
export async function toLampiran(file: File): Promise<Lampiran> {
  if (file.size > LAMPIRAN_MAX) throw new Error(`${file.name || 'File'} lebih dari 15 MB.`)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Gagal membaca file.'))
    r.readAsDataURL(file)
  })
  const mime = file.type || 'application/octet-stream'
  const ext = mime.split('/')[1]?.split('+')[0] ?? 'bin'
  // Screenshot yang ditempel tidak punya nama file
  const name = file.name && file.name !== 'image.png' ? file.name : `screenshot-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}.${ext}`
  return { name, mime, base64: dataUrl.split(',')[1] ?? '', size: file.size, preview: mime.startsWith('image/') ? dataUrl : null }
}
// File dari clipboard (Ctrl+V screenshot / file yang disalin)
export const pastedFile = (e: React.ClipboardEvent) => Array.from(e.clipboardData.files)[0] ?? null
export const sendable = (l: Lampiran | null) => (l ? { name: l.name, mime: l.mime, base64: l.base64 } : undefined)

export function LampiranPicker({ value, onChange, onError, disabled }: { value: Lampiran | null; onChange: (l: Lampiran | null) => void; onError: (m: string) => void; disabled?: boolean }) {
  async function pick(file: File | undefined) {
    if (!file) return
    try { onChange(await toLampiran(file)) } catch (e) { onError((e as Error).message) }
  }
  return value ? (
    <div className="pap-wa-lampiran">
      {/* aislop-ignore-next-line next/no-img-element -- pratinjau lokal (data URL) */}
      {value.preview ? <img src={value.preview} alt={value.name} /> : <FileText />}
      <span><b>{value.name}</b><small>{fileSize(value.size)}</small></span>
      <button type="button" className="pap-icon-button" onClick={() => onChange(null)} aria-label="Hapus lampiran" disabled={disabled}><X /></button>
    </div>
  ) : (
    <label className="pap-btn pap-wa-attach" title="Lampirkan file (gambar, PDF, Word, Excel, video, ...) maks 15 MB, atau tempel screenshot dengan Ctrl+V">
      <Paperclip /> Lampirkan
      <input type="file" hidden disabled={disabled} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
    </label>
  )
}


// Rekening PPN / Non PPN: teks rekening + gambar QRIS (diunggah langsung, terpisah dari tombol Simpan pengaturan)
export function RekeningBox({ jenis, value, onChange }: { jenis: 'ppn' | 'nonppn'; value: string; onChange: (v: string) => void }) {
  const label = jenis === 'ppn' ? 'PPN' : 'Non PPN'
  const [ver, setVer] = useState(0)
  const [has, setHas] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const src = `/api/wa/qris/${jenis}?v=${ver}`
  async function upload(file: File | undefined) {
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setError('QRIS harus gambar JPG / PNG / WEBP.'); return }
    if (file.size > 3 * 1024 * 1024) { setError('Ukuran gambar QRIS maksimal 3 MB.'); return }
    setBusy(true)
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
        r.onerror = () => reject(new Error('Gagal membaca file.'))
        r.readAsDataURL(file)
      })
      await api(`/api/wa/qris/${jenis}`, { method: 'PUT', json: { mime: file.type, base64 } })
      setHas(null); setVer((x) => x + 1); setError('')
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  async function remove() {
    if (!(await confirmDialog({ title: `Hapus QRIS ${label}?`, message: 'Gambar QRIS ini tidak dikirim lagi ke customer.', confirmLabel: 'Hapus', tone: 'danger' }))) return
    try { await api(`/api/wa/qris/${jenis}`, { method: 'DELETE' }); setHas(false); setVer((x) => x + 1) } catch (e) { setError((e as Error).message) }
  }
  return (
    <div className="pap-wa-rek">
      <b>Rekening {label}</b>
      {error && <Notice onClose={() => setError('')}>{error}</Notice>}
      <Field label="Info rekening" full><textarea className="pap-input" rows={3} maxLength={1000} value={value} onChange={(e) => onChange(e.target.value)} placeholder={`mis. BCA 123xxxx a.n. PT Pandawa Amerta Packindo (${label})`} /></Field>
      <div className="pap-wa-rek-qris">
        {/* aislop-ignore-next-line next/no-img-element -- QRIS privat lewat API (bukan aset statis) */}
        {has !== false && <img key={ver} src={src} alt={`QRIS ${label}`} onLoad={() => setHas(true)} onError={() => setHas(false)} style={has ? undefined : { display: 'none' }} />}
        {has === false && <span className="pap-muted">Belum ada gambar QRIS.</span>}
        <div className="pap-inline-actions">
          <label className="pap-btn"><Upload /> {busy ? 'Mengunggah...' : has ? 'Ganti QRIS' : 'Unggah QRIS'}<input type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} /></label>
          {has && <button type="button" className="pap-btn danger" onClick={remove}><Trash2 /> Hapus</button>}
        </div>
      </div>
    </div>
  )
}

