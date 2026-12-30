import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { isApprover, loadSimulasi, putuskan, requireSimulator, SIM_PAGE } from '@/lib/price-simulator'

// Keputusan Direksi / Super Admin untuk indeks profit di bawah 1: { action: 'setujui' | 'tolak', versi, catatan? }
export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireSimulator(user)
  if (!(await isApprover(user))) fail(403, 'Hanya Direksi (Sebastian Wibowo / Pak Wibowo) atau Super Admin yang dapat memutuskan harga ini.')
  const sim = await loadSimulasi((await ctx.params).id)
  const body = await readJson(request)
  if (body.action !== 'setujui' && body.action !== 'tolak') fail(400, 'Aksi persetujuan tidak valid.')
  const setuju = body.action === 'setujui'
  const catatan = str(body.catatan, 500) || null
  if (!setuju && !catatan) fail(400, 'Tulis alasan penolakan agar marketing bisa memperbaiki harga.')
  await putuskan(sim, setuju, catatan, int(body.versi), user)
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'update', entity: { type: 'price_simulation', id: sim.id, label: sim.nomor },
    description: `${setuju ? 'Menyetujui' : 'Menolak'} harga jual ${sim.nomor} untuk ${sim.nama_customer}${catatan ? `: ${catatan}` : ''}`,
  })
  return NextResponse.json({ ok: true })
})
