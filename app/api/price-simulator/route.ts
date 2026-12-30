import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, readJson, requireUser } from '@/lib/api'
import { loadSimData, requireSimulator, requireWriter, saveSimulasi, SIM_PAGE } from '@/lib/price-simulator'

export const GET = handle(async () => {
  const user = await requireUser()
  requireSimulator(user)
  return NextResponse.json(await loadSimData(user))
})

// { bahan, prospect_id | customer_id, nama_produk, lebar, tebal, jumlah_order, harga (termasuk PPN): [polos, 1W, 2W, 3W, 4W], khusus? (Super Admin), catatan? }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWriter(user)
  const sim = await saveSimulasi(null, await readJson(request), user)
  await logActivity(request, user, {
    module: SIM_PAGE, action: 'create', entity: { type: 'price_simulation', id: sim.id, label: sim.nomor },
    description: `Menyimpan simulasi harga jual ${sim.nomor} untuk ${sim.nama_customer}${sim.status === 'menunggu' ? ' (minta persetujuan Direksi)' : ''}`,
  })
  return NextResponse.json({ item: sim })
})
