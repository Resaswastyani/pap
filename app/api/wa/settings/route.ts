import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { getSettings, readSalesId, requireWaAgent, saveSetting } from '@/lib/wa-agent'

export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  const s = await getSettings()
  // Pilihan sales untuk janji temu otomatis (Marketing aktif)
  const [sales] = await db.query<RowDataPacket[]>("SELECT u.id, u.name FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code LIKE 'marketing%' ORDER BY u.name")
  return NextResponse.json({ settings: s, sales, ai: !!process.env.GEMINI_API_KEY })
})

// { default_sales_id, bayar_ppn, bayar_nonppn, info_perusahaan, batas_ukuran, produk_umum, broadcast_jeda_detik } — balas otomatis & sales diatur per nomor (/api/wa/numbers)
export const PUT = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  if ('default_sales_id' in b) {
    const id = await readSalesId(b.default_sales_id)
    await saveSetting('default_sales_id', id ? String(id) : null)
  }
  if ('bayar_ppn' in b) await saveSetting('bayar_ppn', str(b.bayar_ppn, 1000) || null)
  if ('bayar_nonppn' in b) await saveSetting('bayar_nonppn', str(b.bayar_nonppn, 1000) || null)
  if ('info_perusahaan' in b) await saveSetting('info_perusahaan', str(b.info_perusahaan, 2000) || null)
  if ('info_pemesanan' in b) await saveSetting('info_pemesanan', str(b.info_pemesanan, 4000) || null) // kosong = kembali ke standar
  if ('jam_kerja' in b) await saveSetting('jam_kerja', str(b.jam_kerja, 300) || null) // kosong = jam kerja standar
  if ('produk_umum' in b) await saveSetting('produk_umum', str(b.produk_umum, 1000) ?? '')
  if ('batas_ukuran' in b) await saveSetting('batas_ukuran', str(b.batas_ukuran, 2000) || null) // kosong = kembali ke standar
  if ('broadcast_jeda_detik' in b) await saveSetting('broadcast_jeda_detik', String(Math.min(600, Math.max(8, int(b.broadcast_jeda_detik) ?? 20))))
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_settings', id: 0, label: 'Pengaturan' }, description: 'Mengubah pengaturan AI Agent WhatsApp' })
  return NextResponse.json({ ok: true, toast: 'Pengaturan AI Agent disimpan.' })
})
