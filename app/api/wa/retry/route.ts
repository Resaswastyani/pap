import { NextResponse } from 'next/server'
import { handle } from '@/lib/api'
import { checkGatewaySecret, retryPending } from '@/lib/wa-agent'

// Dipanggil gateway tiap 2 menit: proses ulang pesan yang tadinya gagal diproses AI (kuota / server Gemini sibuk)
export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  return NextResponse.json({ ok: true, diproses: await retryPending() })
})
