import { NextResponse } from 'next/server'
import { handle, int, readJson, str } from '@/lib/api'
import { broadcastResult, checkGatewaySecret, getSettings, nextBroadcastItem } from '@/lib/wa-agent'

// Antrian broadcast untuk gateway: GET ?n=<id nomor> = pesan berikutnya dari nomor itu (+ jeda detik), POST = hasil kirim { id, ok, wa_id, error }
export const GET = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const n = int(new URL(request.url).searchParams.get('n')) ?? 1
  const [item, s] = await Promise.all([nextBroadcastItem(n), getSettings()])
  return NextResponse.json({ item, jeda: s.broadcast_jeda_detik })
})

export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const b = await readJson(request)
  const id = int(b.id)
  if (id) await broadcastResult(id, b.ok === true, str(b.wa_id, 100) || null, str(b.error, 255) || null)
  return NextResponse.json({ ok: true })
})
