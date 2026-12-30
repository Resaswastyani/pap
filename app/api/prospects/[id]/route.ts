import { approvedDesigns } from '@/lib/requests'
import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { syncProspectAnalyses } from '@/lib/tech-analysis'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { withNoteAttachments } from '@/lib/attachments'
import { db } from '@/lib/db'
import {
  canActProspect, canEditProspect, canFollowUpProspect, loadProspect, loadProspectProducts, readProspectProducts, saveProspectProducts, logActivity, parseDateTime, PROSPECT_STATUS, readProspectInput, readProspectJenis, requireMarketing,
  readSalesIds, requireMarketingUser, saveProspectSales, serializeVisit, VISIT_SELECT, type ProspectStatus,
} from '@/lib/marketing'
import { notify } from '@/lib/notifications'
import { pushToUsers } from '@/lib/push'
import { softDelete } from '@/lib/recycle-bin'

type Ctx = { params: Promise<{ id: string }> }

// Detail prospek + timeline aktivitas + jadwal visit
export const GET = handle(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser()
  requireMarketing(user, 'prospek')
  const prospect = await loadProspect(Number((await params).id), user)
  const [activities] = await db.query<RowDataPacket[]>(
    `SELECT a.id, a.jenis, a.hasil, a.status_from, a.status_to, a.visit_id, a.created_at, u.name AS user_name
     FROM marketing_activities a JOIN users u ON u.id = a.user_id WHERE a.prospect_id = ? ORDER BY a.id DESC LIMIT 200`,
    [prospect.id],
  )
  const notes = await withNoteAttachments('activity', activities as (RowDataPacket & { id: number })[])
  const [visits] = await db.query<RowDataPacket[]>(`${VISIT_SELECT} WHERE v.prospect_id = ? ORDER BY v.jadwal DESC`, [prospect.id])
  // Desain hasil request desain yang disetujui customer (file di Data Produk + desain lewat link)
  const designs = await approvedDesigns('prospect_id', prospect.id)
  return NextResponse.json({ item: { ...prospect, products: await loadProspectProducts(prospect.id) }, designs: designs.files, designLinks: designs.links, activities: notes, visits: visits.map(serializeVisit), canEdit: canEditProspect(user, prospect as never), canFollowUp: canFollowUpProspect(user, prospect as never), canSupervise: canActProspect(user) })
})

// Ubah data prospek, sales/maintenance, status, atau jadwal follow-up (field yang dikirim saja)
export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const user = await requireUser()
  requireMarketing(user, 'prospek')
  const prospect = await loadProspect(Number((await params).id), user)
  if (!canEditProspect(user, prospect as never)) fail(403, 'Anda hanya dapat mengubah prospek milik Anda.')
  const body = await readJson(request)
  const sets: string[] = []
  const values: unknown[] = []
  const notes: string[] = []
  const toNotify: { userId: number; title: string; type: 'prospek_baru' }[] = []

  if (body.nama_usaha !== undefined) {
    // jenis_prospek hanya dikirim dari form; berpindah dari 'lama' ke 'baru' melepas customer-nya
    const pilihan = body.jenis_prospek === undefined ? null : await readProspectJenis(body)
    if (pilihan) {
      sets.push('jenis_prospek = ?')
      values.push(pilihan.jenis)
      if (pilihan.customer || prospect.jenis_prospek === 'lama') {
        sets.push('customer_id = ?')
        values.push(pilihan.customer?.id ?? null)
      }
    }
    const input = readProspectInput(pilihan?.customer ? { ...body, nama_usaha: pilihan.customer.name } : body)
    const products = readProspectProducts(body)
    if (products) {
      input.kebutuhan = products.map((p) => p.label).join('; ').slice(0, 500) || null
      await saveProspectProducts(prospect.id, products)
    }
    for (const [key, value] of Object.entries(input)) {
      sets.push(`${key} = ?`)
      values.push(value)
    }
  }

  // Sales prospek (bisa lebih dari satu): sales_ids = daftar baru, urutan pertama = sales utama.
  // assigned_to tunggal (cara lama) = mengganti sales utama, sales lain tetap.
  let salesBody = body.sales_ids
  if (salesBody === undefined && body.assigned_to !== undefined) {
    const others = prospect.sales_ids.filter((sid: number) => sid !== prospect.assigned_to && sid !== int(body.assigned_to))
    salesBody = body.assigned_to ? [body.assigned_to, ...others] : others
  }
  const picked = await readSalesIds(salesBody)
  if (picked) {
    const before: number[] = prospect.sales_ids
    const after = picked.map((s) => s.id)
    if (!canActProspect(user) && (after.some((sid) => !before.includes(sid) && sid !== user.id) || before.some((sid) => !after.includes(sid) && sid !== user.id))) {
      fail(403, 'Hanya Lead, Marketing Digital, Development, atau Maintenance yang dapat membagikan prospek ke sales lain.')
    }
    if (after.join(',') !== before.join(',')) {
      await saveProspectSales(prospect.id, after)
      const added = picked.filter((s) => !before.includes(s.id))
      const removed = before.filter((sid) => !after.includes(sid))
      notes.push(after.length ? `Sales: ${picked.map((s) => s.name).join(', ')}${added.length ? ` (ditambah ${added.map((s) => s.name).join(', ')})` : ''}${removed.length ? ` (${removed.length} sales dilepas)` : ''}` : 'Sales dikosongkan')
      for (const s of added) if (s.id !== user.id) toNotify.push({ userId: s.id, type: 'prospek_baru', title: `Prospek baru untuk Anda: ${prospect.nama_usaha}` })
    }
  }

  let status = prospect.status as ProspectStatus
  if (body.status !== undefined) {
    const next = str(body.status, 30) as ProspectStatus
    if (!(next in PROSPECT_STATUS)) fail(400, 'Status prospek tidak valid.')
    if (next !== status) {
      if (next === 'gagal' && !str(body.alasan_gagal, 500)) fail(400, 'Isi alasan prospek gagal.')
      sets.push('status = ?', 'alasan_gagal = ?')
      values.push(next, next === 'gagal' ? str(body.alasan_gagal, 500) : null)
      await logActivity(db, { prospectId: prospect.id, userId: user.id, jenis: 'status', hasil: next === 'gagal' ? `Alasan: ${str(body.alasan_gagal, 500)}` : null, statusFrom: status, statusTo: next })
      status = next
    }
  }

  // Handover ke Marketing Maintenance (setelah order pertama)
  if (body.maintenance_to !== undefined) {
    const maint = await requireMarketingUser(body.maintenance_to, 'Marketing Maintenance')
    if ((maint?.id ?? null) !== prospect.maintenance_to) {
      sets.push('maintenance_to = ?')
      values.push(maint?.id ?? null)
      if (maint) {
        await logActivity(db, { prospectId: prospect.id, userId: user.id, jenis: 'handover', hasil: `Diserahkan ke Marketing Maintenance: ${maint.name}${str(body.catatan_handover, 1000) ? `. ${str(body.catatan_handover, 1000)}` : ''}` })
        if (maint.id !== user.id) toNotify.push({ userId: maint.id, type: 'prospek_baru', title: `Handover customer baru: ${prospect.nama_usaha}` })
      }
    }
  }

  if (body.next_followup_at !== undefined) {
    sets.push('next_followup_at = ?')
    values.push(parseDateTime(body.next_followup_at, 'Jadwal follow-up'))
  }

  if (sets.length) await db.query(`UPDATE prospects SET ${sets.join(', ')} WHERE id = ?`, [...values, prospect.id])
  // Spek teknik per produk dari form: analisa teknik dibuat / diperbarui & diserahkan ke Dept Teknik
  const analisa = body.nama_usaha !== undefined ? await syncProspectAnalyses(prospect.id, body.products, user) : null
  for (const note of notes) await logActivity(db, { prospectId: prospect.id, userId: user.id, jenis: 'catatan', hasil: note })
  const created: number[] = []
  for (const n of toNotify) {
    created.push(...(await notify([n.userId], {
      type: n.type,
      title: n.title,
      body: [prospect.kontak_nama, prospect.kota, prospect.kebutuhan].filter(Boolean).join(' · ') || `Dari ${user.name}`,
      prospectId: prospect.id,
      refKey: `prospek:${prospect.id}:${n.userId}:${status}`,
    })))
  }
  await pushToUsers(created)
  return NextResponse.json({ ok: true, analisa })
})

export const DELETE = handle(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser()
  requireMarketing(user, 'prospek')
  const prospect = await loadProspect(Number((await params).id), user)
  if (!canActProspect(user) && prospect.created_by !== user.id) fail(403, 'Hanya pembuat prospek, Lead, atau tim Marketing yang dapat menghapus.')
  // Lampiran catatan aktivitas (polimorfik, bukan FK) ikut masuk Data Terhapus
  await softDelete({
    table: 'prospects', id: prospect.id, modul: 'Prospek', user,
    extra: [{ table: 'note_attachments', where: "owner_type = 'activity' AND owner_id IN (SELECT id FROM marketing_activities WHERE prospect_id = ?)", params: [prospect.id] }],
  })
  return NextResponse.json({ ok: true })
})
