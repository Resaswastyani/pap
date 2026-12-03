import type { RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { handle, readJson, requireUser } from '@/lib/api'
import { db } from '@/lib/db'
import { checkGatewaySecret, requireWaAgent } from '@/lib/wa-agent'
import { runFollowups } from '@/lib/wa-followup'

// Daftar follow-up quotation: ?status=draft|terkirim|dilewati|batal (kosong = semua, draft di atas)
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const status = new URL(request.url).searchParams.get('status')
  const ok = ['draft', 'terkirim', 'dilewati', 'batal'].includes(status ?? '')
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT f.id, f.quotation_id, f.ke, f.phone, f.pesan, f.status, f.alasan, f.contact_id,
       DATE_FORMAT(f.created_at, '%Y-%m-%d %H:%i') AS created_at, DATE_FORMAT(f.sent_at, '%Y-%m-%d %H:%i') AS sent_at, DATE_FORMAT(f.replied_at, '%Y-%m-%d %H:%i') AS replied_at,
       q.nomor, q.kepada, q.kontak, DATE_FORMAT(q.sent_at, '%Y-%m-%d') AS quotation_sent, n.nama AS number_nama, u.name AS sales_name, s.name AS sent_name
     FROM wa_followups f JOIN quotations q ON q.id = f.quotation_id JOIN wa_numbers n ON n.id = f.number_id
     LEFT JOIN users u ON u.id = q.created_by LEFT JOIN users s ON s.id = f.sent_by
     ${ok ? 'WHERE f.status = ?' : ''} ORDER BY FIELD(f.status, 'draft', 'terkirim', 'dilewati', 'batal'), f.id DESC LIMIT 200`, ok ? [status] : [],
  )
  const [set] = await db.query<RowDataPacket[]>("SELECT k, v FROM wa_settings WHERE k IN ('followup_aktif', 'followup_hari')")
  const s = new Map(set.map((r) => [String(r.k), String(r.v ?? '')]))
  return NextResponse.json({ items: rows, aktif: s.get('followup_aktif') !== '0', hari: s.get('followup_hari') || '3,7' })
})

// Gateway (x-wa-secret, tiap 30 menit) atau tombol "Cek sekarang": buat draft follow-up yang sudah jatuh tempo.
// Pengaturan dari tim: { aktif: boolean, hari: "3,7" }
export const POST = handle(async (request: Request) => {
  if (request.headers.get('x-wa-secret')) {
    checkGatewaySecret(request)
    return NextResponse.json({ ok: true, dibuat: await runFollowups() })
  }
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  if (typeof b.aktif === 'boolean') await db.query("INSERT INTO wa_settings (k, v) VALUES ('followup_aktif', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [b.aktif ? '1' : '0'])
  if (typeof b.hari === 'string' && /^\d{1,2},\d{1,2}$/.test(b.hari.replace(/\s/g, ''))) {
    await db.query("INSERT INTO wa_settings (k, v) VALUES ('followup_hari', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [b.hari.replace(/\s/g, '')])
  }
  if (typeof b.aktif === 'boolean' || typeof b.hari === 'string') return NextResponse.json({ ok: true, toast: 'Pengaturan follow-up disimpan.' })
  const n = await runFollowups()
  return NextResponse.json({ ok: true, dibuat: n, toast: n ? `${n} draft follow-up baru dibuat.` : 'Belum ada quotation yang perlu di-follow up.' })
})
