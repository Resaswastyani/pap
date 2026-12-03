import { NextResponse } from 'next/server'
import { handle, int, readJson, str } from '@/lib/api'
import { broadcastResult, checkGatewaySecret } from '@/lib/wa-agent'
import { afterBroadcastResult, nextSafeItem } from '@/lib/wa-blast'

// Antrian broadcast untuk gateway: GET ?n=<id nomor> = pesan berikutnya bila nomor boleh mengirim sekarang
// (boleh broadcast, jam kerja, kuota jam / 24 jam termasuk pesan dari HP), selain itu { tunggu: detik, alasan }.
// POST = hasil kirim { id, ok, wa_id, error } (gagal beruntun -> jeda darurat)
export const GET = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const n = int(new URL(request.url).searchParams.get('n')) ?? 1
  return NextResponse.json(await nextSafeItem(n))
})

export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const b = await readJson(request)
  const id = int(b.id)
  if (id) {
    await broadcastResult(id, b.ok === true, str(b.wa_id, 100) || null, str(b.error, 255) || null)
    await afterBroadcastResult(id, b.ok === true)
  }
  return NextResponse.json({ ok: true })
})
