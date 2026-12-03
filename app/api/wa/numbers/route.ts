import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { logActivity } from '@/lib/activity'
import { fail, handle, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { gatewayConfigured, gatewaySessions, getSettings, listNumbers, readSalesId, requireWaAgent, syncGateway, type GwSession } from '@/lib/wa-agent'
import { canBroadcastNow, jamKerjaText, officeStatus } from '@/lib/wa-quota'

// Daftar nomor WhatsApp + status koneksi / QR dari gateway. Nomor HP yang tersambung disimpan untuk link UTM.
export const GET = handle(async () => {
  const user = await requireUser()
  requireWaAgent(user)
  const numbers = await listNumbers()
  let sessions: Record<string, GwSession> = {}
  let error: string | null = null
  if (gatewayConfigured()) {
    try { sessions = await gatewaySessions() } catch (e) { error = (e as Error).message }
  }
  for (const n of numbers) {
    const phone = sessions[n.id]?.me?.phone
    if (phone && phone !== n.phone) {
      await db.query('UPDATE wa_numbers SET phone = ? WHERE id = ?', [phone, n.id])
      n.phone = phone
    }
  }
  // Status broadcast tiap nomor: boleh kirim sekarang? kuota terpakai (termasuk dari HP), dijeda sampai kapan
  const s = await getSettings()
  // Jam kerja sekarang & kapan buka lagi (WIB) untuk tampilan tab Broadcast
  const office = officeStatus(s.jam_kerja)
  const kantor = { buka: office.buka, lanjut: new Date(Date.now() + 7 * 3600e3 + office.tungguMenit * 60000).toISOString().slice(0, 16).replace('T', ' ') }
  const blast = await Promise.all(numbers.map((n) => canBroadcastNow(n.id, s.jam_kerja)))
  const [cfg] = await db.query<RowDataPacket[]>('SELECT id, boleh_broadcast, kuota_jam, kuota_hari FROM wa_numbers')
  const cfgOf = new Map(cfg.map((r) => [Number(r.id), r]))
  return NextResponse.json({
    configured: gatewayConfigured(), error, jam_kerja: jamKerjaText(s.jam_kerja), kantor,
    items: numbers.map((n, i) => {
      const c = cfgOf.get(n.id)
      const b = blast[i]
      const broadcast = { boleh: !!c?.boleh_broadcast, kuota_jam: Number(c?.kuota_jam ?? 25), kuota_hari: Number(c?.kuota_hari ?? 150), siap: b.boleh, alasan: b.alasan, sampai: b.sampai, usage: b.usage }
      const sess = sessions[n.id]
      const connection = !gatewayConfigured() ? 'off' : error ? 'unreachable' : !n.aktif ? 'nonaktif' : sess?.connection ?? 'connecting'
      return { ...n, connection, qr: sess?.qr ?? null, me: sess?.me ?? null, broadcast }
    }),
  })
})

// Tambah nomor: { nama, sales_id }
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const b = await readJson(request)
  const nama = str(b.nama, 100) || fail(400, 'Isi nama nomor (mis. Marketing 5).')
  const [res] = await db.query<ResultSetHeader>('INSERT INTO wa_numbers SET ?', [{ nama, sales_id: await readSalesId(b.sales_id) }])
  await syncGateway()
  await logActivity(request, user, { module: 'AI Agent WhatsApp', action: 'create', entity: { type: 'wa_number', id: res.insertId, label: nama }, description: `Menambah nomor WhatsApp "${nama}"` })
  return NextResponse.json({ ok: true, id: res.insertId, toast: `Nomor "${nama}" ditambahkan. Scan QR-nya untuk menautkan.` })
})
