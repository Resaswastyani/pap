import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { db } from '@/lib/db'
import { canManageMaster } from '@/lib/master'

type Ctx = { params: Promise<{ fileId: string }> }

// Admin menghubungkan SATU file desain ke customer secara manual (null = kembalikan ke pencocokan otomatis).
// Satu file hanya milik satu customer (kolom customer_id); satu customer boleh punya banyak file.
export const PATCH = handle(async (request: Request, ctx: Ctx) => {
  const user = await requireUser()
  if (!canManageMaster(user)) fail(403, 'Hanya Admin / Super Admin yang dapat mengubah master data.')
  const fileId = str((await ctx.params).fileId, 100)
  const body = await readJson(request)
  // int(null) = 0: kosong / 0 berarti dilepas (customer_id NULL), bukan customer id 0
  const customerId = int(body.customer_id) || null
  if (customerId) {
    const [[c]] = await db.query<(RowDataPacket & { id: number })[]>('SELECT id FROM customers WHERE id = ?', [customerId])
    if (!c) fail(400, 'Customer tidak ditemukan.')
  }
  // Hanya file ini yang diubah (dulu ikut mengubah semua file di folder yang sama, termasuk folder bulan berisi banyak brand)
  const [res] = await db.query<ResultSetHeader>('UPDATE drive_files SET customer_id = ?, customer_manual = ? WHERE id = ?', [customerId, customerId ? 1 : 0, fileId])
  if (!res.affectedRows) fail(404, 'File desain tidak ditemukan.')
  return NextResponse.json({ ok: true })
})
