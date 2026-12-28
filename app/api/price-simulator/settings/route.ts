import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, readJson, requireUser } from '@/lib/api'
import { requireSimulator, saveAcuan, SIM_PAGE } from '@/lib/price-simulator'

// Acuan kalkulator (blok kuning di Excel): hanya Super Admin
export const PUT = handle(async (request: Request) => {
  const user = await requireUser()
  requireSimulator(user)
  const { kode, changes } = await saveAcuan(await readJson(request), user)
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'update', entity: { type: 'price_sim_settings', id: kode === 'pp' ? 2 : 1, label: kode === 'pp' ? 'PP' : 'HD/PE' },
    description: `Mengubah acuan kalkulator harga jual ${kode === 'pp' ? 'PP' : 'HD/PE'}`, changes,
  })
  return NextResponse.json({ ok: true })
})
