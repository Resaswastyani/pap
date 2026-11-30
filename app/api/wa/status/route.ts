import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser } from '@/lib/api'
import { gateway, gatewayConfigured, requireWaAgent } from '@/lib/wa-agent'

type GwStatus = { connection: string; qr: string | null; me: { id: string; phone: string | null; name: string | null } | null }

// Status koneksi WhatsApp (QR untuk ditautkan bila belum login)
export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  if (!gatewayConfigured()) return NextResponse.json({ configured: false, connection: 'off', qr: null, me: null })
  try {
    return NextResponse.json({ configured: true, ...(await gateway<GwStatus>('/status')) })
  } catch (e) {
    return NextResponse.json({ configured: true, connection: 'unreachable', qr: null, me: null, error: (e as Error).message })
  }
})

// { action: 'logout' } memutus tautan perangkat (perlu scan QR lagi)
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  if (b.action !== 'logout') fail(400, 'Aksi tidak dikenal.')
  await gateway('/logout', {})
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'update', entity: { type: 'wa_gateway', id: 0, label: 'WhatsApp' }, description: 'Memutus tautan WhatsApp AI Agent' })
  return NextResponse.json({ ok: true, toast: 'WhatsApp diputus. Scan QR lagi untuk menautkan.' })
})
