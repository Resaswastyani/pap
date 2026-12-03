import { NextResponse } from 'next/server'
import { handle } from '@/lib/api'
import { checkGatewaySecret } from '@/lib/wa-agent'
import { dailyLearning } from '@/lib/wa-train'

// Dipanggil gateway tiap 30 menit: Latih AI otomatis sekali sehari (mulai 01.00 WIB) dari balasan tim kemarin
export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  return NextResponse.json({ ok: true, dipelajari: await dailyLearning() })
})
