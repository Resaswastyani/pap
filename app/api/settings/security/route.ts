import { NextResponse } from 'next/server'
import { fail, handle, requireUser } from '@/lib/api'
import { canSeeIt } from '@/lib/it-status'
import { securityOverview } from '@/lib/security-events'

// Pengaturan › IT: peristiwa keamanan 30 hari terakhir (indikasi serangan) + penerima notifikasi (divisi Staff IT)
export const GET = handle(async () => {
  const user = await requireUser()
  if (!canSeeIt(user)) fail(403, 'Halaman IT hanya untuk Super Admin / Staff IT.')
  return NextResponse.json(await securityOverview())
})
