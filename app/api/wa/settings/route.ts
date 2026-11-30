import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { getSettings, requireWaAgent, saveSetting } from '@/lib/wa-agent'

export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  const s = await getSettings()
  // Pilihan sales untuk janji temu otomatis (Marketing aktif)
  const [sales] = await db.query<RowDataPacket[]>("SELECT u.id, u.name FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code LIKE 'marketing%' ORDER BY u.name")
  return NextResponse.json({ settings: s, sales, ai: !!process.env.GEMINI_API_KEY })
})

// { auto_reply, default_sales_id, info_pembayaran, info_perusahaan, broadcast_jeda_detik }
export const PUT = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  if ('auto_reply' in b) await saveSetting('auto_reply', b.auto_reply === true ? '1' : '0')
  if ('default_sales_id' in b) {
    const id = int(b.default_sales_id)
    if (id) {
      const [[u]] = await db.query<RowDataPacket[]>('SELECT id FROM users WHERE id = ? AND is_active = 1', [id])
      if (!u) fail(400, 'Sales tidak ditemukan.')
    }
    await saveSetting('default_sales_id', id ? String(id) : null)
  }
  if ('info_pembayaran' in b) await saveSetting('info_pembayaran', str(b.info_pembayaran, 1000) || null)
  if ('info_perusahaan' in b) await saveSetting('info_perusahaan', str(b.info_perusahaan, 2000) || null)
  if ('broadcast_jeda_detik' in b) await saveSetting('broadcast_jeda_detik', String(Math.min(600, Math.max(8, int(b.broadcast_jeda_detik) ?? 20))))
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_settings', id: 0, label: 'Pengaturan' }, description: 'Mengubah pengaturan AI Agent WhatsApp' })
  return NextResponse.json({ ok: true, toast: 'Pengaturan AI Agent disimpan.' })
})
