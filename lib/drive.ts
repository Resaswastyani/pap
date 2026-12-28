import { createCipheriv, createDecipheriv, createHash, createSign, randomBytes } from 'node:crypto'
import type { RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'
import { readXlsx } from '@/lib/xlsx-lite'

// Google Drive (baca) + Google Sheets (tulis balik, lihat lib/sheet-write.ts), tanpa library tambahan. Cara akses:
// 1. Akun Google (OAuth): admin klik "Hubungkan akun Google" lalu login dengan akun yang menerima share folder
//    (mis. resaarrazy@gmail.com). Env: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET.
//    Bisa lebih dari satu akun (drive_auth id 1 = akun utama, id 2.. = akun tambahan, mis. informasiteknologi1.igp@gmail.com).
// 2. Service account: env GOOGLE_SERVICE_ACCOUNT_JSON; folder dibagikan ke client_email service account.
// Setiap permintaan ke Google (googleFetch) memakai akun utama dulu; bila file tidak bisa diakses akun itu (403 / 404)
// otomatis dicoba akun berikutnya, dan akun yang berhasil diingat per file. Jadi file bisa dipindah ke akun lain sambil jalan.

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
// Edit spreadsheet (tulis balik Kalender Konten, Rekap Kerusakan, Jadwal Shift, Data Mesin, Lembar Perawatan)
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
// Edit file Drive: dipakai untuk menulis balik file Excel (.xlsx) di Drive (dikonversi sementara ke Google Sheet)
const DRIVE_EDIT_SCOPE = 'https://www.googleapis.com/auth/drive'
type ServiceAccount = { client_email: string; private_key: string }

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) return null
  try {
    const json = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'))
    return json.client_email && json.private_key ? { client_email: json.client_email, private_key: json.private_key } : null
  } catch {
    return null
  }
}

const oauthClient = () => {
  const id = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim()
  const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
  return id && secret ? { id, secret } : null
}
export const oauthConfigured = () => !!oauthClient()

// ---- Refresh token terenkripsi (kunci turunan AUTH_SECRET) ----
const cryptoKey = () => createHash('sha256').update(`${process.env.AUTH_SECRET ?? ''}:google-drive`).digest()
function encrypt(text: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', cryptoKey(), iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.')
}
function decrypt(value: string) {
  const [iv, tag, data] = value.split('.').map((p) => Buffer.from(p, 'base64'))
  const decipher = createDecipheriv('aes-256-gcm', cryptoKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

type AuthRow = RowDataPacket & { id: number; email: string; refresh_token: string; connected_at: string; connected_name: string | null }
async function storedAuths() {
  const [rows] = await db.query<AuthRow[]>(
    'SELECT a.id, a.email, a.refresh_token, a.connected_at, u.name AS connected_name FROM drive_auth a LEFT JOIN users u ON u.id = a.connected_by ORDER BY a.id',
  )
  return rows
}

// Akun yang dipakai membaca Drive: akun Google (bila terhubung, utama dulu lalu tambahan), lalu service account
type DriveAccountInfo = { key: string; id?: number; mode: 'oauth' | 'service'; email: string; connectedAt?: string; connectedBy?: string | null }
// aislop-ignore-next-line ai-slop/double-type-assertion -- cache modul di globalThis (tetap hidup antar hot-reload), pola standar Next.js
const accountCache = globalThis as unknown as { papDriveAccounts?: { value: DriveAccountInfo[]; exp: number }; papDriveResource?: Map<string, string> }
export async function driveAccounts(): Promise<DriveAccountInfo[]> {
  if (accountCache.papDriveAccounts && accountCache.papDriveAccounts.exp > Date.now()) return accountCache.papDriveAccounts.value
  const value: DriveAccountInfo[] = []
  if (oauthClient()) {
    for (const a of await storedAuths()) value.push({ key: `oauth:${a.id}`, id: Number(a.id), mode: 'oauth', email: a.email, connectedAt: a.connected_at, connectedBy: a.connected_name })
  }
  const sa = serviceAccount()
  if (sa) value.push({ key: 'service', mode: 'service', email: sa.client_email })
  accountCache.papDriveAccounts = { value, exp: Date.now() + 60_000 }
  return value
}
// Akun utama (dipakai tampilan & pesan)
export async function driveAccount(): Promise<DriveAccountInfo | null> {
  return (await driveAccounts())[0] ?? null
}
export const driveEnabled = async () => !!(await driveAccount())
function resetAccounts() {
  accountCache.papDriveAccounts = undefined
  accountCache.papDriveResource = undefined
  globalForDrive.papDriveTokens = undefined
}

// ---- Alur "Hubungkan akun Google" ----
export function driveAuthUrl(redirectUri: string, state: string) {
  const client = oauthClient()
  if (!client) throw new Error('GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET belum diisi.')
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: `openid email ${SCOPE} ${SHEETS_SCOPE} ${DRIVE_EDIT_SCOPE}`,
    access_type: 'offline', // agar mendapat refresh token
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString()
  return url.toString()
}

export async function connectDriveAccount(code: string, redirectUri: string, userId: number, extra = false) {
  const client = oauthClient()
  if (!client) throw new Error('Login Google belum dikonfigurasi.')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: client.id, client_secret: client.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Login Google gagal: ${json.error_description ?? json.error ?? res.status}`)
  if (!String(json.scope ?? '').includes(SCOPE) && !String(json.scope ?? '').split(' ').includes(DRIVE_EDIT_SCOPE)) throw new Error('Izin "Lihat file Google Drive" tidak dicentang. Ulangi dan centang izin tersebut.')
  if (!json.refresh_token) throw new Error('Google tidak memberikan refresh token. Ulangi Hubungkan akun Google.')
  // id_token berisi email akun yang login
  const payload = JSON.parse(Buffer.from(String(json.id_token ?? '').split('.')[1] ?? '', 'base64url').toString('utf8') || '{}')
  const email = String(payload.email ?? 'akun Google')
  // Akun tambahan: email yang sudah terhubung diperbarui saja; selain itu baris baru (id berikutnya). Akun utama = id 1.
  const rows = await storedAuths()
  const same = rows.find((r) => r.email.toLowerCase() === email.toLowerCase())
  const id = extra ? (same?.id ?? (rows.length ? Math.max(...rows.map((r) => Number(r.id))) + 1 : 1)) : 1
  if (!extra && same && Number(same.id) !== 1) await db.query('DELETE FROM drive_auth WHERE id = ?', [same.id])
  await db.query(
    `INSERT INTO drive_auth (id, email, refresh_token, connected_by, connected_at) VALUES (?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE email = VALUES(email), refresh_token = VALUES(refresh_token), connected_by = VALUES(connected_by), connected_at = NOW()`,
    [id, email, encrypt(json.refresh_token), userId],
  )
  resetAccounts()
  // Folder yang sebelumnya gagal (belum punya akses) dipindai ulang
  await db.query('UPDATE drive_roots SET last_error = NULL')
  await db.query('UPDATE drive_folders SET scanned_at = NULL WHERE depth = 0')
  return email
}

// Putuskan satu akun (default akun utama). Akun utama dilepas: akun tambahan pertama menjadi akun utama.
export async function disconnectDriveAccount(id = 1) {
  const auth = (await storedAuths()).find((r) => Number(r.id) === id)
  await db.query('DELETE FROM drive_auth WHERE id = ?', [id])
  if (id === 1) await db.query('UPDATE drive_auth SET id = 1 ORDER BY id LIMIT 1')
  resetAccounts()
  // Cabut izin di sisi Google juga (abaikan bila gagal)
  if (auth) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(auth.refresh_token))}`, { method: 'POST' })
    } catch {
      // abaikan
    }
  }
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
// aislop-ignore-next-line ai-slop/double-type-assertion -- cache modul di globalThis (tetap hidup antar hot-reload), pola standar Next.js
const globalForDrive = globalThis as unknown as { papDriveTokens?: Map<string, { token: string; exp: number }> }

// Token akses Google akun utama (dipakai lib/it-status.ts)
export async function googleAccessToken() {
  return accessToken()
}
export async function accessToken(accountKey?: string) {
  const accounts = await driveAccounts()
  const account = accountKey ? accounts.find((a) => a.key === accountKey) : accounts[0]
  if (!account) throw new Error('Google Drive belum terhubung.')
  const key = account.key
  globalForDrive.papDriveTokens ??= new Map()
  const cached = globalForDrive.papDriveTokens.get(key)
  if (cached && cached.exp > Date.now() + 60_000) return cached.token

  let body: URLSearchParams
  if (account.mode === 'oauth') {
    const client = oauthClient()!
    const auth = (await storedAuths()).find((r) => Number(r.id) === account.id)
    if (!auth) throw new Error('Akun Google tidak ditemukan. Hubungkan ulang di Master Data.')
    let refresh: string
    try {
      refresh = decrypt(auth.refresh_token)
    } catch {
      // Kunci enkripsi (AUTH_SECRET) berbeda dari saat akun dihubungkan
      throw new Error('Akses akun Google tidak bisa dibaca. Admin perlu klik "Hubungkan akun Google" lagi di Master Data.')
    }
    body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: client.id, client_secret: client.secret })
  } else {
    const sa = serviceAccount()!
    const now = Math.floor(Date.now() / 1000)
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
      iss: sa.client_email,
      scope: `${SCOPE} ${SHEETS_SCOPE} ${DRIVE_EDIT_SCOPE}`,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }))}`
    const signature = b64url(createSign('RSA-SHA256').update(unsigned).sign(sa.private_key))
    body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` })
  }
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json.access_token) {
    if (account.mode === 'oauth' && json.error === 'invalid_grant') {
      throw new Error(`Akses Google ${account.email} sudah kedaluwarsa atau dicabut. Admin perlu klik "Hubungkan akun Google" lagi.`)
    }
    throw new Error(`Login Google gagal: ${json.error_description ?? json.error ?? res.status}`)
  }
  globalForDrive.papDriveTokens.set(key, { token: json.access_token, exp: Date.now() + Number(json.expires_in ?? 3600) * 1000 })
  return json.access_token as string
}

// ID file / folder / spreadsheet dari URL Google API (untuk mengingat akun yang punya akses)
function resourceOf(url: string) {
  const u = decodeURIComponent(url)
  return u.match(/\/(?:files|spreadsheets)\/([a-zA-Z0-9_-]{20,})/)?.[1] ?? u.match(/'([a-zA-Z0-9_-]{20,})' in parents/)?.[1] ?? null
}
// Salinan / file turunan memakai akun yang sama dengan file asalnya
export function rememberGoogleResource(id: string, sameAs: string) {
  const acc = accountCache.papDriveResource?.get(sameAs)
  if (acc) accountCache.papDriveResource!.set(id, acc)
}
// Ditolak karena izin aplikasi / API mati / kuota: tidak dicoba dengan akun lain
const NOT_ACCESS = /insufficient|scope|SERVICE_DISABLED|has not been used|is disabled|rateLimit|quota/i

// Permintaan ke Google dengan akun yang punya akses ke file tersebut (akun utama dulu, lalu akun tambahan)
export async function googleFetch(url: string | URL, init: RequestInit = {}, resource?: string | null) {
  const accounts = await driveAccounts()
  if (!accounts.length) throw new Error('Google Drive belum terhubung.')
  const res0 = resource ?? resourceOf(String(url))
  accountCache.papDriveResource ??= new Map()
  const known = res0 ? accountCache.papDriveResource.get(res0) : undefined
  const order = known ? [...accounts.filter((a) => a.key === known), ...accounts.filter((a) => a.key !== known)] : accounts
  let last: Response | null = null
  let tokenError: Error | null = null
  for (const [i, acc] of order.entries()) {
    let token: string
    try {
      token = await accessToken(acc.key)
    } catch (e) {
      tokenError ??= e as Error
      continue
    }
    const res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } })
    const more = i < order.length - 1
    if ((res.status === 403 || res.status === 404) && more) {
      const text = await res.clone().text().catch(() => '')
      if (!NOT_ACCESS.test(text)) {
        last = res
        continue
      }
    }
    if (res.ok && res0) accountCache.papDriveResource.set(res0, acc.key)
    return res
  }
  if (last) return last
  throw tokenError ?? new Error('Google Drive belum terhubung.')
}

export class DriveError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function driveGet<T>(path: string, params: Record<string, string> = {}) {
  const url = new URL(`https://www.googleapis.com/drive/v3/${path}`)
  for (const [k, v] of Object.entries({ supportsAllDrives: 'true', ...params })) url.searchParams.set(k, v)
  const res = await googleFetch(url)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new DriveError(res.status, json.error?.message ?? `Google Drive error ${res.status}`)
  return json as T
}

type DriveItem = {
  id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; hasThumbnail?: boolean; webViewLink?: string
  shortcutDetails?: { targetId: string; targetMimeType: string }
}
const FOLDER = 'application/vnd.google-apps.folder'
const SHORTCUT = 'application/vnd.google-apps.shortcut'

async function listChildren(folderId: string) {
  const items: DriveItem[] = []
  let pageToken = ''
  do {
    const res = await driveGet<{ files: DriveItem[]; nextPageToken?: string }>('files', {
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, hasThumbnail, webViewLink, shortcutDetails)',
      pageSize: '1000',
      includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}),
    })
    items.push(...res.files)
    pageToken = res.nextPageToken ?? ''
  } while (pageToken)
  return items
}

// Thumbnail dari Drive (diambil server; tautan thumbnail Drive butuh otorisasi & cepat kedaluwarsa)
export async function fetchThumbnail(fileId: string, size: number) {
  const meta = await driveGet<{ thumbnailLink?: string }>(`files/${encodeURIComponent(fileId)}`, { fields: 'thumbnailLink' })
  if (!meta.thumbnailLink) return null
  const res = await googleFetch(meta.thumbnailLink.replace(/=s\d+$/, `=s${size}`), {}, fileId)
  if (!res.ok) return null
  return { data: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') ?? 'image/jpeg' }
}

// "2026-10-15T08:30:00.000Z" -> waktu WIB "2026-10-15 15:30:00"
const toWib = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') : null)
const baseName = (name: string) => name.replace(/\.[^.]+$/, '').trim()

type FolderRow = RowDataPacket & { id: string; root_id: number; name: string; path: string; depth: number; bulan: string | null; brand: string | null; kategori: 'logo' | 'cetak' }

// Folder dipindai ulang tiap RESCAN_HOURS jam; folder baru dipindai secepatnya.
const RESCAN_HOURS = 6
// Jumlah folder yang dipindai bersamaan (batas Google Drive API cukup longgar)
const PARALLEL = 6
const LABELS_VERSION = 2

// Nama folder bulan (Indonesia / Inggris, mis. "january", "Maret", "Agustus", "Oct")
const MONTHS = new Set([
  'januari', 'january', 'jan', 'februari', 'february', 'feb', 'maret', 'march', 'mar', 'april', 'apr', 'mei', 'may', 'juni', 'june', 'jun',
  'juli', 'july', 'jul', 'agustus', 'august', 'agu', 'aug', 'ags', 'september', 'sept', 'sep', 'oktober', 'october', 'okt', 'oct',
  'november', 'nov', 'desember', 'december', 'des', 'dec',
])
const isMonth = (name: string) => MONTHS.has(name.trim().toLowerCase().replace(/\s+\d{4}$/, ''))

// Label folder anak. Struktur Cetak di Drive tidak seragam:
//   Cetak 2026 / Oktober / NT laundry / file      (bulan lalu brand)
//   Cetak 2024 / ons laundry / file               (langsung brand)
//   Cetak 2025 / campuran keduanya
// Folder dianggap "bulan" hanya bila namanya nama bulan; selain itu folder brand/customer.
// Logo: PAP logo desain / <kategori: LAUNDRY, BERAS, UMUM> / <brand> / file (kategori disimpan di kolom bulan).
function childLabels(folder: FolderRow, name: string) {
  if (folder.kategori === 'logo') {
    return { bulan: folder.depth === 0 ? name : folder.bulan, brand: folder.depth === 0 ? null : folder.brand ?? name }
  }
  const month = !folder.brand && isMonth(name)
  return { bulan: folder.bulan ?? (month ? name : null), brand: folder.brand ?? (month ? null : name) }
}

async function scanFolder(folder: FolderRow) {
  const [[{ scanStart }]] = await db.query<(RowDataPacket & { scanStart: string })[]>('SELECT NOW() AS scanStart')
  const children = await listChildren(folder.id)
  if (folder.depth === 0) await db.query('UPDATE drive_roots SET last_error = NULL WHERE id = ?', [folder.root_id])

  const subfolders: unknown[][] = []
  const fileRows: unknown[][] = []
  for (const item of children) {
    const isShortcut = item.mimeType === SHORTCUT && item.shortcutDetails
    const id = isShortcut ? item.shortcutDetails!.targetId : item.id
    const mime = isShortcut ? item.shortcutDetails!.targetMimeType : item.mimeType
    if (mime === FOLDER) {
      const { bulan, brand } = childLabels(folder, item.name)
      subfolders.push([id, folder.root_id, folder.id, item.name.slice(0, 255), (folder.path ? `${folder.path} / ${item.name}` : item.name).slice(0, 1000), folder.depth + 1, bulan?.slice(0, 60) ?? null, brand?.slice(0, 255) ?? null, LABELS_VERSION])
    } else {
      // File di luar folder brand (langsung di root/bulan/kategori): nama file dipakai sebagai brand
      const brand = folder.brand ?? baseName(item.name)
      fileRows.push([id, folder.root_id, folder.id, item.name.slice(0, 255), mime.slice(0, 150), item.size ? Number(item.size) : null, toWib(item.modifiedTime),
        item.hasThumbnail ? 1 : 0, item.webViewLink ?? null, folder.bulan, brand.slice(0, 255), scanStart])
    }
  }
  if (subfolders.length) {
    await db.query(
      `INSERT INTO drive_folders (id, root_id, parent_id, name, path, depth, bulan, brand, labels_v) VALUES ?
       ON DUPLICATE KEY UPDATE parent_id = VALUES(parent_id), name = VALUES(name), path = VALUES(path), depth = VALUES(depth), bulan = VALUES(bulan), brand = VALUES(brand)`,
      [subfolders],
    )
  }
  if (fileRows.length) {
    await db.query(
      `INSERT INTO drive_files (id, root_id, folder_id, name, mime, size, modified_at, has_thumbnail, web_link, bulan, brand, synced_at) VALUES ?
       ON DUPLICATE KEY UPDATE folder_id = VALUES(folder_id), name = VALUES(name), mime = VALUES(mime), size = VALUES(size), modified_at = VALUES(modified_at),
         has_thumbnail = VALUES(has_thumbnail), web_link = VALUES(web_link), bulan = VALUES(bulan),
         customer_id = IF(customer_manual = 1 OR brand <=> VALUES(brand), customer_id, NULL), brand = VALUES(brand), synced_at = VALUES(synced_at)`,
      [fileRows],
    )
  }
  // File / subfolder yang sudah tidak ada di Drive dihapus dari daftar
  await db.query('DELETE FROM drive_files WHERE folder_id = ? AND synced_at < ?', [folder.id, scanStart])
  const keep = subfolders.map((x) => x[0] as string)
  const [gone] = await db.query<(RowDataPacket & { id: string })[]>(
    `SELECT id FROM drive_folders WHERE parent_id = ? ${keep.length ? 'AND id NOT IN (?)' : ''}`,
    keep.length ? [folder.id, keep] : [folder.id],
  )
  if (gone.length) await removeFolders(gone.map((g) => g.id))
  await db.query('UPDATE drive_folders SET scanned_at = NOW() WHERE id = ?', [folder.id])
  return fileRows.length
}

// Penelusuran bertahap (BFS, beberapa folder sekaligus) dalam batas waktu; sisa dilanjutkan putaran berikutnya.
// Urutan: folder dangkal dulu (agar label induk benar), tahun terbaru lebih dulu.
export async function syncDrive(budgetMs = 25_000) {
  const started = Date.now()
  await db.query(
    `INSERT IGNORE INTO drive_folders (id, root_id, parent_id, name, path, depth, labels_v) SELECT folder_id, id, NULL, label, '', 0, ${LABELS_VERSION} FROM drive_roots WHERE aktif = 1`,
  )
  // Label versi lama (folder pertama selalu dianggap bulan): pindai ulang semua folder sekali
  await db.query('UPDATE drive_folders SET scanned_at = NULL, labels_v = ? WHERE labels_v < ?', [LABELS_VERSION, LABELS_VERSION])
  let folders = 0
  let files = 0
  const errors: string[] = []
  // Sisakan waktu untuk satu batch terakhir + pencocokan customer
  while (Date.now() - started < budgetMs - 4_000) {
    const [batch] = await db.query<FolderRow[]>(
      `SELECT f.*, r.kategori FROM drive_folders f JOIN drive_roots r ON r.id = f.root_id AND r.aktif = 1
       WHERE f.scanned_at IS NULL OR f.scanned_at < NOW() - INTERVAL ? HOUR
       ORDER BY (f.scanned_at IS NOT NULL), f.depth, r.sort_order, f.scanned_at LIMIT ?`,
      [RESCAN_HOURS, PARALLEL],
    )
    if (!batch.length) break
    let fatal = false
    await Promise.all(batch.map(async (folder) => {
      try {
        files += await scanFolder(folder)
        folders++
      } catch (error) {
        const message = error instanceof DriveError && (error.status === 404 || error.status === 403)
          ? `Tidak punya akses ke folder "${folder.path || folder.name}". Bagikan folder ke ${(await driveAccount())?.email ?? 'akun Google yang terhubung'}.`
          : (error as Error).message
        errors.push(message)
        if (folder.depth === 0) await db.query('UPDATE drive_roots SET last_error = ? WHERE id = ?', [message.slice(0, 500), folder.root_id])
        await db.query('UPDATE drive_folders SET scanned_at = NOW() WHERE id = ?', [folder.id])
        if (!(error instanceof DriveError)) fatal = true
      }
    }))
    if (fatal) break
  }
  await matchCustomers()
  const [[pending]] = await db.query<(RowDataPacket & { n: number })[]>(
    `SELECT COUNT(*) AS n FROM drive_folders f JOIN drive_roots r ON r.id = f.root_id AND r.aktif = 1 WHERE f.scanned_at IS NULL`,
  )
  return { folders, files, pending: Number(pending.n), errors: [...new Set(errors)] }
}

async function removeFolders(ids: string[]) {
  let level = ids
  while (level.length) {
    const [children] = await db.query<(RowDataPacket & { id: string })[]>('SELECT id FROM drive_folders WHERE parent_id IN (?)', [level])
    await db.query('DELETE FROM drive_files WHERE folder_id IN (?)', [level])
    await db.query('DELETE FROM drive_folders WHERE id IN (?)', [level])
    level = children.map((c) => c.id)
  }
}

// Cocokkan nama folder brand dengan nama customer (tanpa PT/CV/UD/Toko, spasi & tanda baca).
// Yang sudah dihubungkan manual oleh admin tidak diubah.
export async function matchCustomers() {
  const norm = (col: string) => `REGEXP_REPLACE(REGEXP_REPLACE(LOWER(${col}), '^(pt|cv|ud|toko)[ .]+', ''), '[^a-z0-9]', '')`
  await db.query(
    `UPDATE drive_files f JOIN (
       SELECT ${norm('name')} AS k, MIN(id) AS id FROM customers GROUP BY k
     ) c ON c.k = ${norm('f.brand')} AND c.k <> ''
     SET f.customer_id = c.id WHERE f.customer_manual = 0 AND f.customer_id IS NULL AND f.brand IS NOT NULL`,
  )
}

export async function driveStatus() {
  const [roots] = await db.query<RowDataPacket[]>(
    `SELECT r.id, r.label, r.kategori, r.tahun, r.folder_id, r.aktif, r.last_error,
       (SELECT COUNT(*) FROM drive_files f WHERE f.root_id = r.id) AS files,
       (SELECT MAX(scanned_at) FROM drive_folders d WHERE d.root_id = r.id) AS last_scan,
       (SELECT COUNT(*) FROM drive_folders d WHERE d.root_id = r.id AND d.scanned_at IS NULL) AS pending
     FROM drive_roots r ORDER BY r.sort_order`,
  )
  return roots.map((r) => ({ ...r, files: Number(r.files), pending: Number(r.pending) }))
}

// ---- Google Sheet (dibaca dengan akun Google yang sama dengan Logo & Desain) ----
export type SheetTab = { title: string; rows: string[][] }

// Link file Drive apa pun (Google Sheet, file Excel "/file/d/<id>", "open?id=<id>") atau id langsung -> id
export function driveFileId(urlOrId: string) {
  const m = urlOrId.match(/\/(?:spreadsheets|file|document|presentation)\/d\/([a-zA-Z0-9_-]{20,})/) ?? urlOrId.match(/[?&]id=([a-zA-Z0-9_-]{20,})/)
  if (m) return m[1]
  return /^[a-zA-Z0-9_-]{20,}$/.test(urlOrId.trim()) ? urlOrId.trim() : null
}

// "https://docs.google.com/spreadsheets/d/<id>/edit..." atau id langsung -> id
export function spreadsheetId(urlOrId: string) {
  const m = urlOrId.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)
  if (m) return m[1]
  return /^[a-zA-Z0-9_-]{20,}$/.test(urlOrId.trim()) ? urlOrId.trim() : null
}

// Semua tab beserta isinya. Sheets API dipakai bila aktif di project Google (teks seperti tampil di sheet);
// bila tidak aktif: ekspor XLSX lewat Drive API (semua tab, tanggal berupa angka seri Excel).
export async function readSpreadsheet(id: string): Promise<SheetTab[]> {
  const meta = await googleFetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties(title,hidden)`)
  if (meta.ok) {
    const titles = ((await meta.json()).sheets as { properties: { title: string; hidden?: boolean } }[]).filter((s) => !s.properties.hidden).map((s) => s.properties.title)
    if (!titles.length) return []
    const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchGet`)
    for (const t of titles) url.searchParams.append('ranges', `'${t.replace(/'/g, "''")}'`)
    const res = await googleFetch(url, {}, id)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new DriveError(res.status, json.error?.message ?? `Google Sheets error ${res.status}`)
    return titles.map((title, i) => ({ title, rows: ((json.valueRanges?.[i]?.values ?? []) as unknown[][]).map((r) => r.map((c) => String(c ?? ''))) }))
  }
  return readXlsx(await downloadSpreadsheetXlsx(id))
}

// File XLSX spreadsheet (berisi juga gambar yang ditempel di sel): Google Sheet diekspor, file Excel di Drive diunduh apa adanya
export async function downloadSpreadsheetXlsx(id: string): Promise<Buffer> {
  const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const res = await googleFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(xlsx)}`)
  if (!res.ok) {
    // File Excel (.xlsx) yang diunggah ke Drive bukan Google Sheet sehingga tidak bisa diekspor: unduh file aslinya
    const media = await googleFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`)
    if (media.ok) return Buffer.from(await media.arrayBuffer())
    const j = await res.json().catch(() => ({}))
    throw new DriveError(res.status, res.status === 404 || res.status === 403
      ? 'Spreadsheet tidak ditemukan atau belum dibagikan ke akun Google yang terhubung. Bagikan spreadsheet ke salah satu akun tersebut (Viewer).'
      : j.error?.message ?? `Google Drive error ${res.status}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

// Isi file sebagai PDF: Google Slides/Docs/Sheets diekspor, PDF diunduh apa adanya (dipakai preview materi Training)
export async function drivePdf(fileId: string, mime: string | null) {
  const id = encodeURIComponent(fileId)
  const res = mime?.startsWith('application/vnd.google-apps.')
    ? await googleFetch(`https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=application/pdf`)
    : await googleFetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`)
  if (!res.ok) {
    const json = await res.json().catch(() => ({}))
    const tooBig = json.error?.errors?.[0]?.reason === 'exportSizeLimitExceeded'
    throw new DriveError(res.status, tooBig ? 'File terlalu besar untuk preview. Buka langsung di Google Drive.' : json.error?.message ?? `Google Drive error ${res.status}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

// Isi satu folder Drive (dipakai SOP Mesin); shortcut diganti dengan file tujuannya
export async function listDriveFolder(folderId: string) {
  return (await listChildren(folderId)).map((item) => {
    const shortcut = item.mimeType === SHORTCUT && item.shortcutDetails
    return {
      id: shortcut ? item.shortcutDetails!.targetId : item.id,
      name: item.name,
      mimeType: shortcut ? item.shortcutDetails!.targetMimeType : item.mimeType,
      size: item.size ? Number(item.size) : null,
      modified: toWib(item.modifiedTime),
      isFolder: (shortcut ? item.shortcutDetails!.targetMimeType : item.mimeType) === FOLDER,
    }
  })
}
