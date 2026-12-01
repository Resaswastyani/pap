import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { contactName, isRekening, loadContact, readMedia, REKENING, requireWaAgent, sendRekening, sendToContact, WA_LABELS } from '@/lib/wa-agent'

type Ctx = { params: Promise<{ id: string }> }
const contactId = async (ctx: Ctx) => int((await ctx.params).id) ?? fail(404, 'Kontak tidak ditemukan.')

// Detail chat: kontak + 200 pesan terakhir (gambar lewat /api/wa/media/<id>); membuka chat = sudah dibaca
export const GET = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = await contactId(ctx)
  const c = await loadContact(id)
  const [msgs] = await db.query<RowDataPacket[]>(
    `SELECT m.id, m.arah, m.sumber, m.teks, m.media_mime, m.media_nama, m.media IS NOT NULL AS ada_file, m.label, m.ai_json, m.status, m.error, DATE_FORMAT(m.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, u.name AS created_name
     FROM wa_messages m LEFT JOIN users u ON u.id = m.created_by WHERE m.contact_id = ? ORDER BY m.id DESC LIMIT 200`, [id],
  )
  const [tickets] = await db.query<RowDataPacket[]>("SELECT id, nomor, jenis, judul, status, DATE_FORMAT(jadwal, '%Y-%m-%d %H:%i') AS jadwal, visit_id, complaint_id FROM wa_tickets WHERE contact_id = ? ORDER BY id DESC LIMIT 20", [id])
  if (Number(c.unread)) await db.query('UPDATE wa_contacts SET unread = 0 WHERE id = ?', [id])
  const parse = (v: unknown) => { try { return v ? JSON.parse(String(v)) : null } catch { return null } }
  return NextResponse.json({
    contact: {
      id: Number(c.id), number_id: Number(c.number_id), number_nama: c.number_nama, number_phone: c.number_phone, jid: c.jid, phone: c.phone, nama: c.nama, push_name: c.push_name, label: c.label, ai_paused: !!c.ai_paused, opt_out: !!c.opt_out,
      customer_id: c.customer_id, customer_name: c.customer_name, prospect_id: c.prospect_id, prospect_name: c.prospect_name, prospect_status: c.prospect_status,
      utm_source: c.utm_source, utm_medium: c.utm_medium, utm_campaign: c.utm_campaign, utm_content: c.utm_content, utm_term: c.utm_term, link_nama: c.link_nama,
      display: contactName(c),
    },
    messages: msgs.reverse().map((m) => ({ ...m, ai: parse(m.ai_json), ai_json: undefined, has_media: !!m.ada_file, ada_file: undefined })),
    tickets,
  })
})

// Kirim pesan manual: { text, lampiran?: { name, mime, base64 } }, atau { rekening: 'ppn' | 'nonppn' } untuk mengirim rekening + QRIS
export const POST = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = await contactId(ctx)
  const b = await readJson(request)
  if (isRekening(b.rekening)) {
    await sendRekening(id, b.rekening, 'manual', user.id)
    return NextResponse.json({ ok: true, toast: `Rekening ${REKENING[b.rekening]} terkirim.` })
  }
  const lampiran = readMedia(b.lampiran)
  const text = str(b.text, 4000) || (lampiran ? '' : fail(400, 'Tulis pesan atau lampirkan file.'))
  await sendToContact(id, text, 'manual', user.id, lampiran)
  return NextResponse.json({ ok: true })
})

// Ubah kontak: { label, nama, ai_paused, opt_out }
export const PATCH = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = await contactId(ctx)
  const c = await loadContact(id)
  const b = await readJson(request)
  const patch: Record<string, unknown> = {}
  if ('label' in b) patch.label = b.label && String(b.label) in WA_LABELS ? String(b.label) : null
  if ('nama' in b) patch.nama = str(b.nama, 150) || null
  if ('ai_paused' in b) patch.ai_paused = b.ai_paused === true ? 1 : 0
  if ('opt_out' in b) patch.opt_out = b.opt_out === true ? 1 : 0
  if (!Object.keys(patch).length) fail(400, 'Tidak ada perubahan.')
  await db.query('UPDATE wa_contacts SET ? WHERE id = ?', [patch, id])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_contact', id, label: contactName(c) }, description: `Mengubah kontak WhatsApp ${contactName(c)}` })
  return NextResponse.json({ ok: true })
})
