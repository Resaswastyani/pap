import { NextResponse } from 'next/server'
import { handle } from '@/lib/api'
import { checkGatewaySecret, listNumbers } from '@/lib/wa-agent'

// Untuk gateway WhatsApp: daftar nomor aktif yang sesinya harus dijalankan
export const GET = handle(async (request: Request) => {
  checkGatewaySecret(request)
  return NextResponse.json({ numbers: (await listNumbers(true)).map((n) => ({ id: n.id })) })
})
