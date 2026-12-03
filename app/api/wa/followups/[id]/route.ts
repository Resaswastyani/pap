import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { requireWaAgent } from '@/lib/wa-agent'
import { sendFollowup, skipFollowup } from '@/lib/wa-followup'

// { action: 'kirim', pesan? } kirim draft (boleh diedit) | { action: 'lewati' } | { pesan } simpan perubahan draft
export const PATCH = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser()
  requireWaAgent(user)
  const id = int((await ctx.params).id) ?? fail(404, 'Follow-up tidak ditemukan.')
  const b = await readJson(request)
  if (b.action === 'kirim') {
    const nomor = await sendFollowup(id, user.id, str(b.pesan, 2000) || undefined)
    await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_followup', id, label: nomor }, description: `Mengirim follow-up quotation ${nomor}` })
    return NextResponse.json({ ok: true, toast: `Follow-up ${nomor} terkirim.` })
  }
  if (b.action === 'lewati') {
    const nomor = await skipFollowup(id, user.id)
    return NextResponse.json({ ok: true, toast: `Follow-up ${nomor} dilewati.` })
  }
  const pesan = str(b.pesan, 2000) || fail(400, 'Isi pesan follow-up.')
  await db.query("UPDATE wa_followups SET pesan = ? WHERE id = ? AND status = 'draft'", [pesan, id])
  return NextResponse.json({ ok: true, toast: 'Draft follow-up disimpan.' })
})
