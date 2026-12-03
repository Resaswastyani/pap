import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

type Ctx = { params: Promise<{ id: string }> }
const exampleId = async (ctx: Ctx) => int((await ctx.params).id) ?? fail(404, 'Contoh tidak ditemukan.')

// Ubah contoh: { pertanyaan, balasan, aktif }
export const PATCH = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = await exampleId(ctx)
  const b = await readJson(request)
  const patch: Record<string, unknown> = {}
  if ('pertanyaan' in b) patch.pertanyaan = str(b.pertanyaan, 2000) || fail(400, 'Isi pesan customer.')
  if ('balasan' in b) patch.balasan = str(b.balasan, 3000) || fail(400, 'Isi balasan yang benar.')
  if ('aktif' in b) patch.aktif = b.aktif === true ? 1 : 0
  if (!Object.keys(patch).length) fail(400, 'Tidak ada perubahan.')
  await db.query('UPDATE wa_examples SET ? WHERE id = ?', [patch, id])
  return NextResponse.json({ ok: true, toast: false })
})

export const DELETE = handle(async (_request: Request, ctx: Ctx) => {
  const user = await requireUser()
  requireWaAgent(user)
  await db.query('DELETE FROM wa_examples WHERE id = ?', [await exampleId(ctx)])
  return NextResponse.json({ ok: true, toast: 'Contoh dihapus.' })
})
