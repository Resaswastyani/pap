import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, readJson, requireUser } from '@/lib/api'
import { BAHAN } from '@/lib/price-simulator-calc'
import { requireSimulator, saveAcuan, SIM_PAGE } from '@/lib/price-simulator'

// Acuan kalkulator (blok kuning di Excel): hanya Super Admin
export const PUT = handle(async (request: Request) => {
  const user = await requireUser()
  requireSimulator(user)
  const { kode, changes } = await saveAcuan(await readJson(request), user)
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'update', entity: { type: 'price_sim_settings', id: BAHAN.indexOf(kode) + 1, label: kode.toUpperCase() },
    description: `Mengubah acuan kalkulator harga jual ${kode.toUpperCase()}`, changes,
  })
  return NextResponse.json({ ok: true })
})
