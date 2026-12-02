import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'

// { aktif: boolean } — link nonaktif tetap mengarah ke WhatsApp, hanya tidak menghitung klik / atribusi
export const PATCH = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Link tidak ditemukan.')
  const b = await readJson(request)
  await db.query('UPDATE wa_links SET aktif = ? WHERE id = ?', [b.aktif === true ? 1 : 0, id])
  return NextResponse.json({ ok: true })
})
