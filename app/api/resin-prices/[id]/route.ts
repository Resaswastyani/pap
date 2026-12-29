import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser } from '@/lib/api'
import { softDelete } from '@/lib/recycle-bin'
import { loadResinPrice, readResinInput, requireResinWriter, resinChanges, saveResinPrice } from '@/lib/resin-prices'

type Ctx = { params: Promise<{ id: string }> }
async function open(ctx: Ctx) {
  const user = await requireUser()
  requireResinWriter(user)
  return { user, old: await loadResinPrice(int((await ctx.params).id) ?? fail(404, 'Info harga tidak ditemukan.')) }
}

export const PUT = handle(async (request: Request, ctx: Ctx) => {
  const { user, old } = await open(ctx)
  const v = readResinInput(await readJson(request))
  await saveResinPrice(old.id, v, user.id)
  await logActivity(request, user, {
    module: 'Info Harga Bahan Baku', action: 'update', entity: { type: 'resin_price', id: old.id, label: v.tanggal },
    description: `Mengubah info harga bahan baku ${v.tanggal}`, changes: resinChanges(old, v),
  })
  return NextResponse.json({ ok: true })
})

// Masuk ke Data Terhapus (bisa dipulihkan)
export const DELETE = handle(async (request: Request, ctx: Ctx) => {
  const { user, old } = await open(ctx)
  await softDelete({ table: 'resin_price_updates', id: old.id, modul: 'Info Harga Bahan Baku', label: old.tanggal, user })
  await logActivity(request, user, {
    module: 'Info Harga Bahan Baku', action: 'delete', entity: { type: 'resin_price', id: old.id, label: old.tanggal },
    description: `Menghapus info harga bahan baku ${old.tanggal}`,
  })
  return NextResponse.json({ ok: true })
})
