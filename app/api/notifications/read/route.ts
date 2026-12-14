import { NextResponse } from 'next/server'
import { handle, readJson, requireUser } from '@/lib/api'
import { db } from '@/lib/db'

// Tandai dibaca: { ids: [1, 2] } atau { all: true } (semua); { all: true, tab: 'pembaruan' | 'umum' } = hanya satu tab panel lonceng
export const POST = handle(async (request: Request) => {
  const user = await requireUser()
  const body = await readJson(request)
  if (body.all === true) {
    const tab = body.tab === 'pembaruan' ? " AND ref_key LIKE 'versi:%'" : body.tab === 'umum' ? " AND ref_key NOT LIKE 'versi:%'" : ''
    // aislop-ignore-next-line security/sql-injection -- ${tab} hanya potongan SQL tetap di atas, bukan input pengguna
    await db.query(`UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL${tab}`, [user.id])
  } else {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger).slice(0, 100)
    if (ids.length) await db.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL AND id IN (?)', [user.id, ids])
  }
  return NextResponse.json({ ok: true })
})
