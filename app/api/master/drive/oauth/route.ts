import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser, publicOrigin } from '@/lib/api'
import { disconnectDriveAccount, driveAuthUrl, oauthConfigured } from '@/lib/drive'
import { canManageMaster } from '@/lib/master'

const STATE_COOKIE = 'pap_drive_oauth'
// ?tambah=1: hubungkan sebagai akun Google tambahan (akun utama tetap)
const MODE_COOKIE = 'pap_drive_oauth_mode'
const callbackUrl = (request: Request) => `${publicOrigin(request)}/api/master/drive/oauth/callback`

// Admin: mulai "Hubungkan akun Google" -> diarahkan ke halaman izin Google
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  if (!canManageMaster(user)) fail(403, 'Hanya Admin / Super Admin yang dapat menghubungkan Google Drive.')
  if (!oauthConfigured()) fail(400, 'GOOGLE_OAUTH_CLIENT_ID dan GOOGLE_OAUTH_CLIENT_SECRET belum diisi di environment server.')
  const state = randomBytes(24).toString('base64url')
  const store = await cookies()
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/api/master/drive/oauth', maxAge: 600 }
  store.set(STATE_COOKIE, state, opts)
  store.set(MODE_COOKIE, new URL(request.url).searchParams.get('tambah') === '1' ? 'tambah' : 'utama', opts)
  return NextResponse.redirect(driveAuthUrl(callbackUrl(request), state))
})

// Admin: putuskan akun Google (izin di Google ikut dicabut). { id } = akun tertentu (default akun utama)
export const DELETE = handle(async (request: Request) => {
  const user = await requireUser()
  if (!canManageMaster(user)) fail(403, 'Hanya Admin / Super Admin yang dapat memutuskan Google Drive.')
  const body = await readJson(request).catch(() => ({} as Record<string, unknown>))
  await disconnectDriveAccount(int(body.id) ?? 1)
  return NextResponse.json({ ok: true })
})
