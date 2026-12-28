import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, readJson, requireUser } from '@/lib/api'
import { loadSimulasi, requireOwner, saveSimulasi, SIM_PAGE } from '@/lib/price-simulator'
import { softDelete } from '@/lib/recycle-bin'

type Ctx = { params: Promise<{ id: string }> }
async function open(ctx: Ctx) {
  const user = await requireUser()
  const old = await loadSimulasi((await ctx.params).id)
  requireOwner(user, old)
  return { user, old }
}

export const PUT = handle(async (request: Request, ctx: Ctx) => {
  const { user, old } = await open(ctx)
  const sim = await saveSimulasi(old, await readJson(request), user)
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'update', entity: { type: 'price_simulation', id: sim.id, label: sim.nomor },
    description: `Mengubah simulasi harga jual ${sim.nomor} untuk ${sim.nama_customer}${sim.status === 'menunggu' ? ' (minta persetujuan Direksi)' : ''}`,
  })
  return NextResponse.json({ item: sim })
})

// Masuk ke Data Terhapus (bisa dipulihkan)
export const DELETE = handle(async (request: Request, ctx: Ctx) => {
  const { user, old } = await open(ctx)
  await softDelete({ table: 'price_simulations', id: old.id, modul: SIM_PAGE, label: `${old.nomor} · ${old.nama_customer}`, user })
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'delete', entity: { type: 'price_simulation', id: old.id, label: old.nomor }, description: `Menghapus simulasi harga jual ${old.nomor} (${old.nama_customer})`,
  })
  return NextResponse.json({ ok: true })
})
