import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, readJson, requireUser } from '@/lib/api'
import { listResinPrices, readResinInput, requireResinPrices, requireResinWriter, resinCan, saveResinPrice } from '@/lib/resin-prices'

// Info Harga Bahan Baku: semua riwayat harga per tanggal (terbaru dulu)
export const GET = handle(async () => {
  const user = await requireUser()
  requireResinPrices(user)
  return NextResponse.json({ items: await listResinPrices(), can: resinCan(user) })
})

// Tambah: { tanggal, catatan?, rows: [{ supplier, harga: { hd, pp, pe }, keterangan? }] }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireResinWriter(user)
  const v = readResinInput(await readJson(request))
  const id = await saveResinPrice(null, v, user.id)
  await logActivity(request, user, {
    module: 'Info Harga Bahan Baku', action: 'create', entity: { type: 'resin_price', id, label: v.tanggal },
    description: `Menambah info harga bahan baku ${v.tanggal} (${v.rows.map((r) => r.supplier).join(', ')})`,
  })
  return NextResponse.json({ ok: true, id })
})
