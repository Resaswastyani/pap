// Unggah file besar ke Google Drive perusahaan (lampiran Request Sample > 10 MB).
// Selalu memakai satu akun khusus, tidak pernah akun lain yang terhubung: file milik perusahaan tidak boleh
// tersimpan di Drive pribadi. Akunnya dihubungkan Admin di Master Data > Logo & Desain > "Tambah akun Google lain".
import { fail } from '@/lib/api'
import { accessToken, driveAccounts, googleFetch } from '@/lib/drive'
import { DRIVE_ATTACHMENT_MAX_BYTES } from '@/lib/permissions'

const UPLOAD_EMAIL = (process.env.GOOGLE_UPLOAD_EMAIL?.trim() || 'informasiteknologi1.igp@gmail.com').toLowerCase()
const FOLDER_NAME = 'SIMPAP - Lampiran Request Sample'
const FILES = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'

async function uploadAccount() {
  return (await driveAccounts()).find((a) => a.mode === 'oauth' && a.email.toLowerCase() === UPLOAD_EMAIL) ?? null
}
export const driveUploadReady = async () => !!(await uploadAccount())

async function call(url: string, init: RequestInit = {}) {
  const account = await uploadAccount()
  if (!account) return fail(400, `Akun Google ${UPLOAD_EMAIL} belum terhubung. Admin perlu menghubungkannya di Master Data > Logo & Desain.`)
  const token = await accessToken(account.key).catch((e: Error) => fail(502, e.message))
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } })
  if (res.ok) return res
  const text = await res.text().catch(() => '')
  console.error('[drive-upload]', res.status, text.slice(0, 500))
  if (/storageQuota/i.test(text)) return fail(507, 'Penyimpanan Google Drive perusahaan penuh. Hubungi tim IT.')
  if (/insufficient|scope/i.test(text)) return fail(502, `Izin edit Google Drive untuk ${UPLOAD_EMAIL} belum dicentang. Admin perlu menghubungkan ulang akun itu dan mencentang semua izin.`)
  if (res.status === 404) return fail(404, 'File tidak ditemukan di Google Drive.')
  return fail(502, 'Google Drive sedang tidak bisa dipakai. Coba lagi beberapa saat.')
}

// Folder tujuan: dicari dari penandanya (tetap ketemu walau diganti nama / dipindah), dibuat bila belum ada
async function uploadFolder() {
  const q = "appProperties has { key='simpap' and value='sample-folder' } and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
  const found = await (await call(`${FILES}?${new URLSearchParams({ q, fields: 'files(id)', orderBy: 'createdTime', pageSize: '1' })}`)).json()
  if (found.files?.[0]?.id) return found.files[0].id as string
  const made = await (await call(`${FILES}?fields=id`, { method: 'POST', body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', appProperties: { simpap: 'sample-folder' } }) })).json()
  return made.id as string
}

// Sesi unggah sekali pakai: browser mengirim isi file langsung ke alamat ini. Alamatnya hanya berlaku untuk satu file.
export async function startDriveUpload(sample: { id: number; nomor: string }, userId: number, file: { name: string; mime: string; size: number }, origin: string) {
  if (!file.name) fail(400, 'Nama file tidak valid.')
  if (!(file.size > 0)) fail(400, 'File kosong.')
  if (file.size > DRIVE_ATTACHMENT_MAX_BYTES) fail(400, `${file.name}: ukuran maksimal 500 MB.`)
  const mime = file.mime || 'application/octet-stream'
  const res = await call(`${UPLOAD}?uploadType=resumable&fields=id`, {
    method: 'POST',
    // Origin: agar Google mengizinkan browser di alamat SIMPAP mengirim ke sesi ini (CORS)
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(file.size), Origin: origin },
    body: JSON.stringify({
      name: `${sample.nomor} - ${file.name}`, mimeType: mime, parents: [await uploadFolder()],
      appProperties: { simpap: 'sample', sampleId: String(sample.id), userId: String(userId) },
    }),
  })
  return res.headers.get('location') ?? fail(502, 'Google Drive tidak memberi alamat unggah. Coba lagi.')
}

// Pastikan file benar-benar diunggah lewat SIMPAP untuk sample & user ini (bukan id file Drive sembarang)
export async function uploadedDriveFile(id: string, sampleId: number, userId: number) {
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) fail(400, 'File Google Drive tidak valid.')
  const f = await (await call(`${FILES}/${id}?fields=id,name,mimeType,size,trashed,appProperties`)).json()
  const p = f.appProperties ?? {}
  if (f.trashed || p.simpap !== 'sample' || p.sampleId !== String(sampleId) || p.userId !== String(userId)) fail(400, 'File Google Drive tidak cocok dengan request sample ini.')
  return { name: String(f.name).replace(/^\S+ - /, ''), mimeType: String(f.mimeType ?? 'application/octet-stream'), size: Number(f.size) || 0 }
}

export async function fetchDriveFile(id: string, range: string | null) {
  const res = await googleFetch(`${FILES}/${id}?alt=media&supportsAllDrives=true`, range ? { headers: { Range: range } } : {}, id)
  if (res.ok) return res
  if (res.status === 404) return fail(404, 'File sudah tidak ada di Google Drive.')
  if (res.status === 416) return fail(416, 'Bagian file tidak tersedia.')
  return fail(502, 'File di Google Drive sedang tidak bisa dibuka. Coba lagi beberapa saat.')
}

// Ke Sampah Drive, bukan hapus permanen. Gagal = file tertinggal di Drive saja, lampiran di SIMPAP tetap terhapus.
export async function trashDriveFile(id: string) {
  await call(`${FILES}/${id}`, { method: 'PATCH', body: JSON.stringify({ trashed: true }) }).catch((e) => console.error('[drive-upload] gagal membuang file', id, e))
}
