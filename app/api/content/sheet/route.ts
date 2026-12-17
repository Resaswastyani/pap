import { NextResponse } from 'next/server'
import { fail, handle, int, readJson, requireUser, str } from '@/lib/api'
import { canEditContent, requireContent } from '@/lib/content'
import { existingKeys, importContentPlans, loadSheetSources, readContentSheet, removeSheetUrl, saveSheetUrl, type ContentSheetSource, type SheetPlan } from '@/lib/content-sheet'
import { DriveError, driveAccount, driveAccounts } from '@/lib/drive'

export const maxDuration = 60

// Baca semua sheet (utama + per tahun). Sheet yang gagal dibaca (mis. belum dibagikan ke akun Google) tidak
// menghentikan sheet lain: pesan errornya dikembalikan per sheet.
async function readAll() {
  if (!(await driveAccount())) fail(400, 'Akun Google belum terhubung. Hubungkan dulu di Master Data > Logo & Desain.')
  const sources = await loadSheetSources()
  const sheets: (ContentSheetSource & { tabs: Awaited<ReturnType<typeof readContentSheet>>['tabs']; error: string | null; count: number })[] = []
  const plans: SheetPlan[] = []
  for (const src of sources) {
    try {
      const res = await readContentSheet(src.url, src.year, src.year === null)
      plans.push(...res.plans)
      sheets.push({ ...src, tabs: res.tabs, error: null, count: res.plans.length })
    } catch (error) {
      const message = error instanceof DriveError || (error instanceof Error && /Google|Akses|tidak valid/i.test(error.message)) ? (error as Error).message : null
      if (!message) throw error
      sheets.push({ ...src, tabs: [], error: message, count: 0 })
    }
  }
  // Kunci sama (tanggal + judul + platform) di dua sheet: cukup sekali (sheet terakhir / per tahun menang)
  return { sheets, plans: [...new Map(plans.map((p) => [p.key, p])).values()] }
}

// Pratinjau semua Google Sheet konten planning: kolom yang dikenali + baris yang akan diimpor (baru / diperbarui)
export const GET = handle(async () => {
  const user = await requireUser()
  requireContent(user)
  // Semua akun Google terhubung (utama dulu): sheet dibaca dengan akun mana pun yang punya akses
  const account = (await driveAccounts()).map((a) => a.email).join(', ') || null
  const { sheets, plans } = await readAll()
  const known = await existingKeys(plans.map((p) => p.key))
  return NextResponse.json({
    url: sheets[0]?.url ?? '', sheets, account, tabs: sheets.flatMap((s) => s.tabs), canEdit: canEditContent(user),
    plans: plans.map((p) => ({ ...p, baru: !known.has(p.key) })),
  })
})

// Simpan link Google Sheet: { url } = sheet utama, { url, year } = sheet khusus tahun itu
export const PUT = handle(async (request: Request) => {
  const user = await requireUser()
  requireContent(user)
  if (!canEditContent(user)) fail(403, 'Kalender konten dikelola Marketing Digital.')
  const body = await readJson(request)
  const year = body.year === null || body.year === undefined || body.year === '' ? null : (int(body.year) ?? fail(400, 'Tahun tidak valid.'))
  await saveSheetUrl(str(body.url, 1000), user.id, year)
  return NextResponse.json({ ok: true })
})

// Lepas sheet khusus tahun: { year } (konten yang sudah diimpor tetap ada)
export const DELETE = handle(async (request: Request) => {
  const user = await requireUser()
  requireContent(user)
  if (!canEditContent(user)) fail(403, 'Kalender konten dikelola Marketing Digital.')
  const year = int((await readJson(request)).year) ?? fail(400, 'Tahun tidak valid.')
  await removeSheetUrl(year)
  return NextResponse.json({ ok: true })
})

// Impor / sinkron semua baris dari semua Google Sheet ke Kalender Konten
export const POST = handle(async () => {
  const user = await requireUser()
  requireContent(user)
  if (!canEditContent(user)) fail(403, 'Kalender konten dikelola Marketing Digital.')
  const { sheets, plans } = await readAll()
  if (!plans.length) fail(400, sheets.find((s) => s.error)?.error ?? 'Tidak ada baris yang bisa diimpor. Pastikan sheet punya kolom tanggal dan judul / topik konten.')
  const res = await importContentPlans(plans, user.id)
  return NextResponse.json({ ...res, gagal: sheets.filter((s) => s.error).map((s) => ({ year: s.year, error: s.error })) })
})
