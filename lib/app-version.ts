// Versi aplikasi & catatan perubahan, ditanam saat build (next.config.mjs: hash commit + 40 commit terakhir dari git).
// Setelah deploy, server memberi tahu semua user lewat notifikasi lonceng (sekali per versi): catatan perubahan
// + pengingat memuat ulang dengan Ctrl+F5 / Ctrl+R. Tab yang masih terbuka juga menampilkan banner (lihat version-banner.tsx).
import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'
import { notify } from '@/lib/notifications'

export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || 'dev'
export type AppChange = { hash: string; date: string; subject: string }

// Baris "hash<US>tanggal ISO<US>judul commit", terbaru di atas
export function appChangelog(): AppChange[] {
  return String(process.env.APP_CHANGELOG ?? '')
    .split('\n')
    .map((line) => line.split('\x1f'))
    .filter((p) => p.length === 3 && p[0])
    .map(([hash, date, subject]) => ({ hash, date, subject }))
}

// Perubahan sejak versi `from` (tidak termasuk `from`); bila `from` tidak dikenal: beberapa perubahan terbaru
export function changesSince(from: string | null, fallback = 8): AppChange[] {
  const all = appChangelog()
  if (!from) return all.slice(0, fallback)
  const i = all.findIndex((c) => c.hash.startsWith(from) || from.startsWith(c.hash))
  return i < 0 ? all.slice(0, fallback) : all.slice(0, i)
}

// Nama versi untuk pengguna: DDMMYYYY + huruf urutan deploy hari itu di server ini (WIB), mis. 12122026a, 12122026b, ...
// setelah z lanjut aa, ab, ... Ditetapkan sekali saat versi baru pertama kali berjalan; hash commit tetap dipakai
// di belakang layar untuk mendeteksi versi.
const LABEL_KEY = 'app.version_label'
const wibDay = () => {
  const d = new Date(Date.now() + 7 * 3600e3)
  return `${String(d.getUTCDate()).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}${d.getUTCFullYear()}`
}
const letters = (n: number): string => (n < 26 ? String.fromCharCode(97 + n) : letters(Math.floor(n / 26) - 1) + letters(n % 26))
const letterIndex = (s: string) => [...s].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 96), 0) - 1
export function nextVersionLabel(prevLabel: string | null, day = wibDay()) {
  const m = prevLabel?.match(/^(\d{8})([a-z]+)$/)
  return m && m[1] === day ? `${day}${letters(letterIndex(m[2]) + 1)}` : `${day}a`
}
// Nama versi yang sedang berjalan (null bila belum ditetapkan, mis. localhost): disimpan "<hash> <label>"
let labelCache: string | null = null
export async function currentVersionLabel() {
  if (labelCache) return labelCache
  try {
    const [[row]] = await db.query<(RowDataPacket & { value: string | null })[]>('SELECT value FROM app_settings WHERE `key` = ?', [LABEL_KEY])
    const [hash, label] = String(row?.value ?? '').split(' ')
    if (hash === APP_VERSION && label) labelCache = label
  } catch {
    // tanpa nama versi: tampilkan hash
  }
  return labelCache
}

const RELOAD_HINT = 'Tekan Ctrl+F5 (atau Ctrl+R) untuk memuat ulang. Di HP: tarik layar ke bawah / tutup lalu buka lagi aplikasinya.'
const KEY = 'app.version'

// Isi notifikasi (maks 500 karakter): daftar perubahan singkat + pengingat muat ulang
function noticeBody(changes: AppChange[]) {
  const room = 500 - RELOAD_HINT.length - 30
  const lines: string[] = []
  let used = 0
  for (const c of changes) {
    const line = `• ${c.subject.length > 110 ? `${c.subject.slice(0, 107)}...` : c.subject}`
    if (used + line.length + 1 > room) break
    lines.push(line)
    used += line.length + 1
  }
  const rest = changes.length - lines.length
  return [...lines, ...(rest > 0 ? [`• +${rest} perubahan lain`] : []), RELOAD_HINT].join('\n')
}

async function announce() {
  const [[row]] = await db.query<(RowDataPacket & { value: string | null })[]>('SELECT value FROM app_settings WHERE `key` = ?', [KEY])
  const prev = row?.value ?? null
  if (prev === APP_VERSION) return
  // Klaim atomik: hanya satu proses yang mengirim pemberitahuan untuk versi ini
  const [claim] = row
    ? await db.query<ResultSetHeader>('UPDATE app_settings SET value = ? WHERE `key` = ? AND value <=> ?', [APP_VERSION, KEY, prev])
    : await db.query<ResultSetHeader>('INSERT IGNORE INTO app_settings (`key`, value) VALUES (?, ?)', [KEY, APP_VERSION])
  if (!claim.affectedRows) return
  // Nama versi berikutnya (urutan deploy hari ini di server ini)
  const [[lab]] = await db.query<(RowDataPacket & { value: string | null })[]>('SELECT value FROM app_settings WHERE `key` = ?', [LABEL_KEY])
  const label = nextVersionLabel(String(lab?.value ?? '').split(' ')[1] ?? null)
  await db.query('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [LABEL_KEY, `${APP_VERSION} ${label}`])
  labelCache = label
  const changes = changesSince(prev)
  const [users] = await db.query<(RowDataPacket & { id: number })[]>('SELECT id FROM users WHERE is_active = 1')
  await notify(users.map((u) => u.id), {
    type: 'sistem',
    title: `SIMPAP diperbarui (versi ${label}) · muat ulang dengan Ctrl+F5`,
    body: noticeBody(changes),
    refKey: `versi:${APP_VERSION}`,
  })
}

// Dipanggil saat server start (instrumentation.ts) & dari /api/version; hanya di produksi (localhost tidak mengirim)
let pending: Promise<void> | null = null
export function announceVersion() {
  if (process.env.NODE_ENV !== 'production' || APP_VERSION === 'dev') return Promise.resolve()
  pending ??= announce().catch((e) => {
    console.error('[versi]', e)
    pending = null
  })
  return pending
}
