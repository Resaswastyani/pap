import type { ResultSetHeader } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { gatewayConfigured, gatewaySessions, listNumbers, readSalesId, requireWaAgent, syncGateway, type GwSession } from '@/lib/wa-agent'

// Daftar nomor WhatsApp + status koneksi / QR dari gateway. Nomor HP yang tersambung disimpan untuk link UTM.
export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  const numbers = await listNumbers()
  let sessions: Record<string, GwSession> = {}
  let error: string | null = null
  if (gatewayConfigured()) {
    try { sessions = await gatewaySessions() } catch (e) { error = (e as Error).message }
  }
  for (const n of numbers) {
    const phone = sessions[n.id]?.me?.phone
    if (phone && phone !== n.phone) {
      await db.query('UPDATE wa_numbers SET phone = ? WHERE id = ?', [phone, n.id])
      n.phone = phone
    }
  }
  return NextResponse.json({
    configured: gatewayConfigured(), error,
    items: numbers.map((n) => {
      const s = sessions[n.id]
      const connection = !gatewayConfigured() ? 'off' : error ? 'unreachable' : !n.aktif ? 'nonaktif' : s?.connection ?? 'connecting'
      return { ...n, connection, qr: s?.qr ?? null, me: s?.me ?? null }
    }),
  })
})

// Tambah nomor: { nama, sales_id }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  const nama = str(b.nama, 100) || fail(400, 'Isi nama nomor (mis. Marketing 5).')
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_numbers SET ?', [{ nama, sales_id: await readSalesId(b.sales_id) }])
  await syncGateway()
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_number', id: res.insertId, label: nama }, description: `Menambah nomor WhatsApp "${nama}"` })
  return NextResponse.json({ ok: true, id: res.insertId, toast: `Nomor "${nama}" ditambahkan. Scan QR-nya untuk menautkan.` })
})
