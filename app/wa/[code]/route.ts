import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { waNumber } from '@/lib/wa-agent'

// Link pelacak publik (tanpa login): hitung klik lalu buka WhatsApp nomor tujuan link dengan pesan berkode "#KODE".
// Saat chat masuk, kode itu mengaitkan kontak dengan UTM link ini.
export async function GET(_request: Request, ctx: { params: Promise<{ code: string }> }) {
  const code = (await ctx.params).code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)
  const [[l]] = await db.query<RowDataPacket[]>('SELECT id, number_id, pesan_awal, aktif FROM wa_links WHERE code = ?', [code])
  const number = ((await waNumber(l ? Number(l.number_id) : 1)) || process.env.WA_PUBLIC_NUMBER || '').replace(/\D/g, '')
  if (!number) return new NextResponse('Nomor WhatsApp belum tersedia.', { status: 503 })
  if (l?.aktif) await db.query('UPDATE wa_links SET klik = klik + 1 WHERE id = ?', [l.id])
  const text = l ? `${String(l.pesan_awal ?? 'Halo PAP')} [#${code}]` : 'Halo PAP'
  return NextResponse.redirect(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, 302)
}
