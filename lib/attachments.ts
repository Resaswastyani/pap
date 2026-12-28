import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { fail, str } from '@/lib/api'
import { db } from '@/lib/db'
import { fetchDriveFile, trashDriveFile, uploadedDriveFile } from '@/lib/drive-upload'
import { readLink } from '@/lib/marketing'
import { ATTACHMENT_MAX_BYTES, SAMPLE_ATTACHMENT_MAX_BYTES, VIDEO_ATTACHMENT_MAX_BYTES } from '@/lib/permissions'

// Lampiran generik (file apa pun maks 2 MB, atau link):
// - prospect / sample: lampiran data Prospek & Request Sample
// - activity / request_log / stage / job: lampiran catatan (tabel note_attachments)
const OWNERS = {
  prospect: { table: 'prospect_attachments', fk: 'prospect_id', type: null },
  sample: { table: 'sample_attachments', fk: 'sample_id', type: null },
  activity: { table: 'note_attachments', fk: 'owner_id', type: 'activity' },
  request_log: { table: 'note_attachments', fk: 'owner_id', type: 'request_log' },
  stage: { table: 'note_attachments', fk: 'owner_id', type: 'stage' },
  job: { table: 'note_attachments', fk: 'owner_id', type: 'job' },
  maintenance_log: { table: 'note_attachments', fk: 'owner_id', type: 'maintenance_log' },
  purchase_request: { table: 'note_attachments', fk: 'owner_id', type: 'purchase_request' },
  repair: { table: 'note_attachments', fk: 'owner_id', type: 'repair' },
  ticket: { table: 'note_attachments', fk: 'owner_id', type: 'ticket' },
  damage_log: { table: 'note_attachments', fk: 'owner_id', type: 'damage_log' },
  complaint: { table: 'note_attachments', fk: 'owner_id', type: 'complaint' },
  tech_analysis: { table: 'note_attachments', fk: 'owner_id', type: 'tech_analysis' },
  order_custom: { table: 'note_attachments', fk: 'owner_id', type: 'order_custom' },
} as const
export type AttachmentOwner = keyof typeof OWNERS
export const NOTE_OWNERS = ['activity', 'request_log', 'stage', 'job', 'repair', 'maintenance_log', 'purchase_request', 'ticket', 'damage_log', 'complaint', 'order_custom', 'tech_analysis'] as const
export type NoteOwner = (typeof NOTE_OWNERS)[number]
export const isNoteOwner = (value: string): value is NoteOwner => (NOTE_OWNERS as readonly string[]).includes(value)

export type AttachmentRow = RowDataPacket & {
  id: number; kind: 'file' | 'link'; name: string; url: string | null; mime: string | null; size: number | null; data: Buffer | null; uploaded_by: number
}

const scope = (owner: AttachmentOwner, alias = '') => {
  const o = OWNERS[owner]
  return { table: o.table, where: `${alias}${o.fk} = ?${o.type ? ` AND ${alias}owner_type = '${o.type}'` : ''}` }
}

export function validAttachmentFile(value: unknown, allowVideo = false, max = ATTACHMENT_MAX_BYTES) {
  if (!(value instanceof File) || !value.size) return fail(400, 'File wajib dipilih.')
  if (!value.name.trim()) fail(400, 'Nama file tidak valid.')
  const video = allowVideo && (value.type.startsWith('video/') || /\.(mp4|mov|m4v|3gp|webm|mkv|avi)$/i.test(value.name))
  if (video && value.size > VIDEO_ATTACHMENT_MAX_BYTES) fail(400, `${value.name}: video maksimal 10 MB. Untuk video lebih besar, simpan di Google Drive lalu tambahkan sebagai link.`)
  if (!video && value.size > max) fail(400, `${value.name}: ukuran maksimal ${max / 1024 / 1024} MB.`)
  return value
}

// File besar: isinya di Google Drive perusahaan, kolom url = "drive:<id file>" dan data kosong
const DRIVE_PREFIX = 'drive:'
export const driveIdOf = (row: { kind: string; url: string | null }) => (row.kind === 'file' && row.url?.startsWith(DRIVE_PREFIX) ? row.url.slice(DRIVE_PREFIX.length) : null)

const LIST_COLS = 'a.id, a.kind, a.name, a.url, a.mime, a.size, a.uploaded_by, a.created_at, u.name AS uploaded_by_name'

export async function listAttachments(owner: AttachmentOwner, ownerId: number) {
  const s = scope(owner, 'a.')
  const [rows] = await db.query<RowDataPacket[]>(`SELECT ${LIST_COLS} FROM ${s.table} a JOIN users u ON u.id = a.uploaded_by WHERE ${s.where} ORDER BY a.id`, [ownerId])
  return rows
}

// Tempelkan daftar lampiran ke setiap catatan (satu query untuk semua catatan)
export async function withNoteAttachments<T extends { id: number }>(owner: NoteOwner, notes: T[]) {
  if (!notes.length) return notes.map((n) => ({ ...n, attachments: [] as RowDataPacket[] }))
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT a.owner_id, ${LIST_COLS} FROM note_attachments a JOIN users u ON u.id = a.uploaded_by
     WHERE a.owner_type = ? AND a.owner_id IN (?) ORDER BY a.id`,
    [owner, notes.map((n) => n.id)],
  )
  const byNote = new Map<number, RowDataPacket[]>()
  for (const { owner_id, ...row } of rows) byNote.set(owner_id, [...(byNote.get(owner_id) ?? []), row as RowDataPacket])
  return notes.map((n) => ({ ...n, attachments: byNote.get(n.id) ?? [] }))
}

// Multipart: "file" untuk file, atau "url" (+ "name") untuk link
export async function addAttachment(owner: AttachmentOwner, ownerId: number, form: FormData, userId: number) {
  const o = OWNERS[owner]
  const cols = o.type ? 'owner_type, ' : ''
  const typeVal = o.type ? [o.type] : []
  const fileValue = form.get('file')
  if (fileValue instanceof File && fileValue.size) {
    const file = validAttachmentFile(fileValue, owner === 'prospect' || owner === 'damage_log', owner === 'sample' || owner === 'request_log' ? SAMPLE_ATTACHMENT_MAX_BYTES : ATTACHMENT_MAX_BYTES)
    // execute (bukan query): isi file dikirim apa adanya. query mengubahnya jadi teks hex 2x lipat, file > 8 MB melewati batas 16 MB database
    // aislop-ignore-next-line security/sql-injection -- nama tabel & kolom dari konstanta OWNERS; semua nilai lewat parameter
    await db.execute(`INSERT INTO ${o.table} (${cols}${o.fk}, kind, name, mime, size, data, uploaded_by) VALUES (${o.type ? '?, ' : ''}?, 'file', ?, ?, ?, ?, ?)`, [
      ...typeVal, ownerId, file.name.slice(0, 255), (file.type || 'application/octet-stream').slice(0, 150), file.size, Buffer.from(await file.arrayBuffer()), userId,
    ])
    return { kind: 'file' as const, name: file.name }
  }
  // File yang sudah dikirim browser langsung ke Google Drive (lihat app/api/samples/[id]/drive)
  const driveId = str(form.get('drive_file_id'), 200)
  if (driveId && owner === 'sample') {
    const file = await uploadedDriveFile(driveId, ownerId, userId)
    const [[exists]] = await db.query<RowDataPacket[]>('SELECT id FROM sample_attachments WHERE sample_id = ? AND url = ?', [ownerId, DRIVE_PREFIX + driveId])
    if (!exists) await db.query("INSERT INTO sample_attachments (sample_id, kind, name, url, mime, size, uploaded_by) VALUES (?, 'file', ?, ?, ?, ?, ?)", [ownerId, file.name.slice(0, 255), DRIVE_PREFIX + driveId, file.mimeType.slice(0, 150), file.size, userId])
    return { kind: 'file' as const, name: file.name }
  }
  const link = readLink(form.get('url'), str(form.get('name'), 255) || undefined)
  await db.query(`INSERT INTO ${o.table} (${cols}${o.fk}, kind, name, url, uploaded_by) VALUES (${o.type ? '?, ' : ''}?, 'link', ?, ?, ?)`, [...typeVal, ownerId, link.name, link.url, userId])
  return { kind: 'link' as const, name: link.name }
}

export async function getAttachment(owner: AttachmentOwner, id: number) {
  const o = OWNERS[owner]
  const [[row]] = await db.query<(AttachmentRow & { owner_id: number })[]>(`SELECT *, ${o.fk} AS owner_id FROM ${o.table} WHERE id = ?`, [id])
  return row ?? fail(404, 'Lampiran tidak ditemukan.')
}

// Lampiran catatan: jenis pemiliknya dibaca dari baris lampiran
export async function getNoteAttachment(id: number) {
  const [[row]] = await db.query<(AttachmentRow & { owner_id: number; owner_type: NoteOwner })[]>('SELECT * FROM note_attachments WHERE id = ?', [id])
  return row ?? fail(404, 'Lampiran tidak ditemukan.')
}

export async function deleteAttachment(owner: AttachmentOwner, id: number) {
  await db.query(`DELETE FROM ${OWNERS[owner].table} WHERE id = ?`, [id])
}

// Hapus lampiran catatan yang catatannya sudah tidak ada (dipanggil setelah catatan/tahap dihapus)
export async function deleteNoteAttachments(owner: NoteOwner, ownerIds: number[]) {
  if (ownerIds.length) await db.query('DELETE FROM note_attachments WHERE owner_type = ? AND owner_id IN (?)', [owner, ownerIds])
}

// Lampiran di Google Drive: diteruskan lewat server, jadi file tetap privat dan akses mengikuti hak akses di SIMPAP
export async function driveAttachmentResponse(row: AttachmentRow, driveId: string, request: Request, download: boolean) {
  const res = await fetchDriveFile(driveId, request.headers.get('range'))
  const inline = !download && INLINE.test(row.mime ?? '')
  const headers = new Headers({
    'Content-Type': inline ? row.mime! : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  })
  for (const h of ['content-length', 'content-range']) if (res.headers.get(h)) headers.set(h, res.headers.get(h)!)
  return new NextResponse(res.body, { status: res.status, headers })
}
export const trashAttachment = async (row: AttachmentRow) => {
  const id = driveIdOf(row)
  if (id) await trashDriveFile(id)
}

// Gambar, PDF & video umum ditampilkan / diputar di browser; format lain selalu diunduh (aman untuk file apa pun)
const INLINE = /^(image\/(jpeg|png|webp|gif)|application\/pdf|video\/(mp4|webm|quicktime))$/
export function attachmentResponse(row: AttachmentRow, download: boolean) {
  if (row.kind === 'link') return NextResponse.redirect(row.url!)
  const inline = !download && INLINE.test(row.mime ?? '')
  return new NextResponse(new Uint8Array(row.data!), {
    headers: {
      'Content-Type': inline ? row.mime! : 'application/octet-stream',
      'Content-Length': String(row.size ?? row.data!.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      // Isi file per id tidak pernah berubah: simpan di cache browser agar dibuka ulang tanpa unduh lagi
      'Cache-Control': 'private, max-age=2592000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
