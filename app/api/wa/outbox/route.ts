import { NextResponse } from 'next/server'
import { handle, int, readJson, str } from '@/lib/api'
import { broadcastResult, checkGatewaySecret, getSettings, nextBroadcastItem } from '@/lib/wa-agent'

// Antrian broadcast untuk gateway: GET = pesan berikutnya (+ jeda detik), POST = hasil kirim { id, ok, wa_id, error }
export const GET = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const [item, s] = await Promise.all([nextBroadcastItem(), getSettings()])
  return NextResponse.json({ item, jeda: s.broadcast_jeda_detik })
})

export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const b = await readJson(request)
  const id = int(b.id)
  if (id) await broadcastResult(id, b.ok === true, str(b.wa_id, 100) || null, str(b.error, 255) || null)
  return NextResponse.json({ ok: true })
})
