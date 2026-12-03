import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { gateway, loadNumber, readSalesId, requireWaAgent, syncGateway } from '@/lib/wa-agent'

type Ctx = { params: Promise<{ id: string }> }
const numberId = async (ctx: Ctx) => int((await ctx.params).id) ?? fail(404, 'Nomor WhatsApp tidak ditemukan.')

// Ubah nomor: { nama, sales_id, auto_reply, aktif, boleh_broadcast, kuota_jam, kuota_hari, lepas_jeda }
export const PATCH = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const n = await loadNumber(await numberId(ctx))
  const b = await readJson(request)
  const patch: Record<string, unknown> = {}
  if ('nama' in b) patch.nama = str(b.nama, 100) || fail(400, 'Nama nomor wajib diisi.')
  if ('sales_id' in b) patch.sales_id = await readSalesId(b.sales_id)
  if ('auto_reply' in b) patch.auto_reply = b.auto_reply === true ? 1 : 0
  if ('aktif' in b) patch.aktif = b.aktif === true ? 1 : 0
  if ('boleh_broadcast' in b) patch.boleh_broadcast = b.boleh_broadcast === true ? 1 : 0
  if ('kuota_jam' in b) patch.kuota_jam = Math.min(200, Math.max(1, int(b.kuota_jam) ?? 25))
  if ('kuota_hari' in b) patch.kuota_hari = Math.min(1000, Math.max(1, int(b.kuota_hari) ?? 150))
  if (b.lepas_jeda === true) { patch.jeda_sampai = null; patch.jeda_alasan = null }
  if (!Object.keys(patch).length) fail(400, 'Tidak ada perubahan.')
  await db.query('UPDATE wa_numbers SET ? WHERE id = ?', [patch, n.id])
  if ('aktif' in patch) await syncGateway()
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_number', id: n.id, label: n.nama }, description: `Mengubah nomor WhatsApp "${n.nama}"` })
  return NextResponse.json({ ok: true, toast: `Nomor "${String(patch.nama ?? n.nama)}" disimpan.` })
})

// { action: 'logout' } memutus tautan perangkat nomor ini (perlu scan QR lagi)
export const POST = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const n = await loadNumber(await numberId(ctx))
  if ((await readJson(request)).action !== 'logout') fail(400, 'Aksi tidak dikenal.')
  await gateway('/logout', { n: n.id })
  await db.query('UPDATE wa_numbers SET phone = NULL WHERE id = ?', [n.id])
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_number', id: n.id, label: n.nama }, description: `Memutus WhatsApp nomor "${n.nama}"` })
  return NextResponse.json({ ok: true, toast: `WhatsApp "${n.nama}" diputus. Scan QR lagi untuk menautkan.` })
})
