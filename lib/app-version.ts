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
  const changes = changesSince(prev)
  const [users] = await db.query<(RowDataPacket & { id: number })[]>('SELECT id FROM users WHERE is_active = 1')
  await notify(users.map((u) => u.id), {
    type: 'sistem',
    title: `SIMPAP diperbarui (versi ${APP_VERSION}) · muat ulang dengan Ctrl+F5`,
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
