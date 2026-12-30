import { NextResponse } from 'next/server'
import { handle, requireUser, str } from '@/lib/api'
import { cariNamaCustomer, requireSimulator } from '@/lib/price-simulator'

// Pilihan "Nama customer" di kalkulator: ?q=
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireSimulator(user)
  return NextResponse.json({ items: await cariNamaCustomer(str(new URL(request.url).searchParams.get('q'), 100), user) })
})
