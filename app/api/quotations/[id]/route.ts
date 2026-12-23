import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { canEditHppParams, loadSettings } from '@/lib/hpp'
import { canApproveQuotation, canManageQuotation, canWriteQuotation, loadQuotation, QUOTATION_APPROVAL_REQUIRED, loadQuotationItems, readQuotationInput, requireQuotation, saveQuotationItems } from '@/lib/quotations'
import { softDelete } from '@/lib/recycle-bin'

type Ctx = { params: Promise<{ id: string }> }
const quotationId = async (ctx: Ctx) => int((await ctx.params).id) ?? fail(404, 'Quotation tidak ditemukan.')

export const GET = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireQuotation(user)
  const item = await loadQuotation(await quotationId(ctx), user)
  return NextResponse.json({
    item,
    items: await loadQuotationItems(item.id),
    doc: await loadSettings('doc.'),
    canEdit: item.status !== 'batal' && (canManageQuotation(user, item as { created_by: number }) || canEditHppParams(user)),
    canWrite: canWriteQuotation(user),
    canApprove: canApproveQuotation(user),
    isOwner: item.created_by === user.id,
    approvalRequired: QUOTATION_APPROVAL_REQUIRED,
  })
})

// Ubah penawaran yang masih draft (seluruh isi diganti)
export const PATCH = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireQuotation(user)
  const item = await loadQuotation(await quotationId(ctx), user)
  if (item.status === 'batal') fail(400, 'Penawaran yang dibatalkan tidak dapat diubah. Buat revisi baru bila perlu.')
  if (!canManageQuotation(user, item as { created_by: number }) && !canEditHppParams(user)) fail(403, 'Hanya Marketing / GM yang dapat mengubah penawaran.')
  const { header, items } = await readQuotationInput(await readJson(request), user)
  await db.query(
    `UPDATE quotations SET prospect_id = ?, customer_id = ?, kepada = ?, kontak = ?, telepon = ?, whatsapp = ?, alamat = ?, tanggal = ?, berlaku_hari = ?, pakai_ppn = ?,
       ppn_persen = ?, subtotal = ?, ppn = ?, total = ?, syarat = ?, ppn_note_auto = 0, rekening = ?, telepon_kop = ?, catatan = ?, pakai_ongkir = ?, ongkir_per_kg = ?, ongkir_berat_kg = ?, pakai_diskon = ?, diskon_tipe = ?, diskon_nilai = ?, diskon = ? WHERE id = ?`,
    [header.prospect_id, header.customer_id, header.kepada, header.kontak, header.telepon, header.whatsapp, header.alamat, header.tanggal, header.berlaku_hari, header.pakai_ppn,
      header.ppn_persen, header.subtotal, header.ppn, header.total, header.syarat, header.rekening, header.telepon_kop, header.catatan, header.pakai_ongkir, header.ongkir_per_kg, header.ongkir_berat_kg, header.pakai_diskon, header.diskon_tipe, header.diskon_nilai, header.diskon, item.id],
  )
  await saveQuotationItems(item.id, items)
  // Isi penawaran yang sudah disetujui berubah: harus disetujui ulang (kecuali yang mengubah penyetuju sendiri)
  if (QUOTATION_APPROVAL_REQUIRED && item.approval === 'disetujui' && !canApproveQuotation(user)) {
    await db.query('UPDATE quotations SET approval = NULL, approval_note = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?', [item.id])
  }
  return NextResponse.json({ ok: true })
})

export const DELETE = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireQuotation(user)
  const item = await loadQuotation(await quotationId(ctx), user)
  if (item.status !== 'draft') fail(400, 'Penawaran yang sudah dikirim tidak dapat dihapus; gunakan Batal.')
  if (!canManageQuotation(user, item as { created_by: number })) fail(403, 'Hanya Marketing / GM yang dapat menghapus penawaran.')
  await softDelete({ table: 'quotations', id: item.id, modul: 'Quotation', label: `${item.nomor} · ${item.kepada ?? ''}`, user })
  return NextResponse.json({ ok: true })
})
