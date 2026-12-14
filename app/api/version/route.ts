import { NextResponse } from 'next/server'
import { handle, requireUser, str } from '@/lib/api'
import { announceVersion, APP_VERSION, changesSince, currentVersionLabel } from '@/lib/app-version'

// Versi yang sedang berjalan di server + catatan perubahan sejak versi yang dimuat browser (?from=<hash>).
// Dipakai banner "Versi baru tersedia" di tab yang masih membuka versi lama.
export const GET = handle(async (request: Request) => {
  await requireUser()
  await announceVersion()
  const from = str(new URL(request.url).searchParams.get('from'), 40) || null
  return NextResponse.json(
    { version: APP_VERSION, label: await currentVersionLabel(), changes: from && from !== APP_VERSION ? changesSince(from, 10).slice(0, 15) : [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
})
