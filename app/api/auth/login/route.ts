import bcrypt from 'bcryptjs'
import { NextResponse } from 'next/server'
import { insertLog } from '@/lib/activity'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkCaptcha } from '@/lib/recaptcha'
import { originError } from '@/lib/security'
import { recordSecurityEvent } from '@/lib/security-events'
import { findUserByEmail, toProfile } from '@/lib/users'

export async function POST(request: Request) {
  const blocked = originError(request)
  if (blocked) {
    await recordSecurityEvent(request, 'csrf', `Login: ${blocked}`)
    return NextResponse.json({ error: blocked }, { status: 403 })
  }
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!email || !password) return NextResponse.json({ error: 'Email dan password wajib diisi.' }, { status: 400 })

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || null
  const captcha = await checkCaptcha({ token: body?.captchaToken, v2Token: body?.captchaV2Token }, ip).catch((error) => {
    console.error('[auth/login] recaptcha', error)
    return { ok: false as const, error: 'Layanan verifikasi captcha tidak dapat dihubungi. Coba lagi.' }
  })
  if (!captcha.ok) {
    // Bot biasanya gagal di captcha: tetap dihitung sebagai login gagal (indikasi brute force)
    await recordSecurityEvent(request, 'login_gagal', `Email: ${email.slice(0, 120)} · verifikasi captcha gagal`)
    return NextResponse.json({ error: captcha.error }, { status: 403 })
  }

  try {
    const user = await findUserByEmail(email)
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      await recordSecurityEvent(request, 'login_gagal', `Email: ${email.slice(0, 120)}${user ? '' : ' (akun tidak terdaftar)'}`, user?.id ?? null)
      await insertLog(request, { id: user?.id ?? null, name: user?.name ?? email }, { module: 'Autentikasi', action: 'login_failed', entity: { type: 'user', id: user?.id ?? null, label: email }, description: user ? 'Login gagal: password salah' : `Login gagal: email ${email} tidak terdaftar` })
      return NextResponse.json({ error: 'Email atau password salah.' }, { status: 401 })
    }
    if (!user.is_active) {
      await insertLog(request, { id: user.id, name: user.name }, { module: 'Autentikasi', action: 'login_failed', entity: { type: 'user', id: user.id, label: email }, description: 'Login ditolak: akun dinonaktifkan' })
      return NextResponse.json({ error: 'Akun dinonaktifkan. Hubungi admin.' }, { status: 403 })
    }

    await db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id])
    // "Ingat saya": sesi bertahan 30 hari (tanpa itu 8 jam)
    await createSession({ id: user.id }, body?.remember === true)
    await insertLog(request, { id: user.id, name: user.name }, { module: 'Autentikasi', action: 'login', entity: { type: 'user', id: user.id, label: email }, description: body?.remember === true ? 'Login ke sistem (ingat saya)' : 'Login ke sistem' })
    return NextResponse.json({ user: await toProfile(user) })
  } catch (error) {
    console.error('[auth/login]', error)
    return NextResponse.json({ error: dbErrorMessage(error) }, { status: 500 })
  }
}

// Pesan yang menjelaskan penyebab umum gagal koneksi ke MySQL Hostinger
function dbErrorMessage(error: unknown) {
  const code = (error as { code?: string })?.code
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Host database tidak ditemukan. Periksa DB_HOST di .env.local.'
    case 'ETIMEDOUT':
    case 'ECONNREFUSED':
      return 'Koneksi ke database ditolak/timeout. Pastikan Remote MySQL di hPanel sudah mengizinkan IP ini.'
    case 'ER_ACCESS_DENIED_ERROR':
    case 'ER_DBACCESS_DENIED_ERROR':
      return 'Akses database ditolak. Periksa DB_USER, DB_PASSWORD, dan izin Remote MySQL.'
    case 'ER_BAD_DB_ERROR':
      return 'Database tidak ditemukan. Periksa DB_NAME.'
    case 'ER_NO_SUCH_TABLE':
      return 'Tabel users belum ada. Import db/schema.sql lewat phpMyAdmin.'
    default:
      return 'Tidak dapat terhubung ke database.'
  }
}
