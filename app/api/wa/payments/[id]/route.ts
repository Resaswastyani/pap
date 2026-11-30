import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent, sendToContact } from '@/lib/wa-agent'

// Verifikasi bukti bayar (setelah dicek di mutasi BCA): { status: 'terverifikasi' | 'ditolak', faktur_number, catatan, kabari: true }
// Hanya dicatat di SIMPAP; penerimaan di Accurate tetap diinput tim Accounting (Accurate tidak diubah SIMPAP).
export const PATCH = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Data pembayaran tidak ditemukan.')
  const [[p]] = await db.query<RowDataPacket[]>('SELECT id, contact_id, nominal, status FROM wa_payments WHERE id = ?', [id])
  if (!p) fail(404, 'Data pembayaran tidak ditemukan.')
  const b = await readJson(request)
  const status = ['terverifikasi', 'ditolak', 'menunggu'].includes(String(b.status)) ? String(b.status) : fail(400, 'Status tidak valid.')
  const faktur = str(b.faktur_number, 80) || null
  let owing: number | null = null
  if (faktur) {
    const [[f]] = await db.query<RowDataPacket[]>('SELECT owing FROM accurate_sales_invoices WHERE number = ?', [faktur])
    if (!f) fail(400, `Faktur ${faktur} tidak ada di data Accurate (sinkron).`)
    owing = f!.owing === null ? null : Number(f!.owing)
  }
  await db.query('UPDATE wa_payments SET status = ?, faktur_number = ?, faktur_owing = ?, catatan = ?, verified_by = ?, verified_at = ? WHERE id = ?', [
    status, faktur, owing, str(b.catatan, 500) || null, status === 'menunggu' ? null : user.id, status === 'menunggu' ? null : new Date(), id,
  ])
  const nominal = p!.nominal === null ? '' : ` Rp ${Number(p!.nominal).toLocaleString('id-ID')}`
  if (b.kabari === true && status !== 'menunggu') {
    const text = status === 'terverifikasi'
      ? `Terima kasih, pembayaran${nominal}${faktur ? ` untuk faktur ${faktur}` : ''} sudah kami terima dan terverifikasi. 🙏`
      : `Mohon maaf, pembayaran${nominal} belum dapat kami verifikasi${b.catatan ? ` (${str(b.catatan, 300)})` : ''}. Mohon kirim ulang bukti transfer yang jelas atau hubungi tim kami.`
    await sendToContact(Number(p!.contact_id), text, 'manual', user.id)
  }
  await db.query("UPDATE wa_tickets SET status = ? WHERE contact_id = ? AND jenis = 'pembayaran' AND status IN ('baru','diproses')", [status === 'menunggu' ? 'baru' : 'selesai', p!.contact_id])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_payment', id, label: `Pembayaran${nominal}` }, description: `Pembayaran WhatsApp${nominal} ${status}${faktur ? ` (${faktur})` : ''}` })
  return NextResponse.json({ ok: true, toast: `Pembayaran${nominal} ${status === 'terverifikasi' ? 'terverifikasi' : status === 'ditolak' ? 'ditolak' : 'dikembalikan ke menunggu'}.` })
})
