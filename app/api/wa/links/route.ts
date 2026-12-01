import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, publicOrigin, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { loadNumber, newLinkCode, requireWaAgent } from '@/lib/wa-agent'

// Link pelacak UTM: dibagikan di iklan / bio / website; klik -> /wa/<kode> -> WhatsApp dengan pesan berkode
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT l.id, l.number_id, n.nama AS number_nama, l.code, l.nama, l.utm_source, l.utm_medium, l.utm_campaign, l.utm_content, l.utm_term, l.pesan_awal, l.klik, l.aktif,
       DATE_FORMAT(l.created_at, '%Y-%m-%d') AS created_at,
       (SELECT COUNT(*) FROM wa_contacts w WHERE w.link_id = l.id) AS chat,
       (SELECT COUNT(*) FROM wa_contacts w WHERE w.link_id = l.id AND (w.customer_id IS NOT NULL OR w.prospect_id IS NOT NULL)) AS jadi_crm
     FROM wa_links l JOIN wa_numbers n ON n.id = l.number_id ORDER BY l.id DESC LIMIT 200`,
  )
  const origin = publicOrigin(request)
  return NextResponse.json({ items: rows.map((r) => ({ ...r, aktif: !!r.aktif, klik: Number(r.klik), chat: Number(r.chat), jadi_crm: Number(r.jadi_crm), url: `${origin}/wa/${r.code}` })) })
})

// { number_id, nama, utm_source, utm_medium, utm_campaign, utm_content, utm_term, pesan_awal }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  const v = {
    number_id: (await loadNumber(Number(b.number_id) || 0)).id,
    nama: str(b.nama, 150) || fail(400, 'Isi nama link.'),
    utm_source: str(b.utm_source, 100) || fail(400, 'Isi utm_source (mis. instagram, facebook, google).'),
    utm_medium: str(b.utm_medium, 100) || null, utm_campaign: str(b.utm_campaign, 150) || null,
    utm_content: str(b.utm_content, 150) || null, utm_term: str(b.utm_term, 150) || null,
    pesan_awal: str(b.pesan_awal, 500) || 'Halo PAP, saya mau tanya kemasan plastik.',
  }
  const code = newLinkCode()
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_links SET ?', [{ ...v, code, created_by: user.id }])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_link', id: res.insertId, label: v.nama }, description: `Membuat link UTM WhatsApp "${v.nama}" (${v.utm_source})` })
  return NextResponse.json({ ok: true, id: res.insertId, url: `${publicOrigin(request)}/wa/${code}`, toast: 'Link pelacak dibuat.' })
})
