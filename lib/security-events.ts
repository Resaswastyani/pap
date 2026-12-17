// Peristiwa keamanan (indikasi serangan): dicatat di tabel security_events dan dikirim sebagai notifikasi
// (+ push HP) ke anggota divisi Staff IT. Tidak pernah menggagalkan request: semua error hanya di-log.
import type { RowDataPacket } from 'mysql2'
import { after } from 'next/server'
import { getSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { notify } from '@/lib/notifications'
import { pushToUsers } from '@/lib/push'

export type SecurityKind = 'csrf' | 'sql_injection' | 'xss' | 'path_traversal' | 'login_gagal' | 'akses_ditolak'
type Level = 'rendah' | 'sedang' | 'tinggi'

// threshold = jumlah kejadian (IP sama, dalam `minutes` menit) sebelum IT diberi tahu
export const SECURITY_RULES: Record<SecurityKind, { label: string; level: Level; threshold: number; minutes: number; title: string }> = {
  csrf: { label: 'Upaya CSRF', level: 'tinggi', threshold: 1, minutes: 30, title: 'Upaya CSRF diblokir' },
  sql_injection: { label: 'Pola SQL injection', level: 'tinggi', threshold: 1, minutes: 30, title: 'Indikasi SQL injection' },
  xss: { label: 'Pola XSS', level: 'tinggi', threshold: 1, minutes: 30, title: 'Indikasi serangan XSS' },
  path_traversal: { label: 'Path traversal', level: 'tinggi', threshold: 1, minutes: 30, title: 'Indikasi path traversal' },
  login_gagal: { label: 'Login gagal', level: 'rendah', threshold: 5, minutes: 15, title: 'Login gagal berulang (indikasi brute force)' },
  akses_ditolak: { label: 'Akses ditolak', level: 'sedang', threshold: 10, minutes: 10, title: 'Akses ditolak berulang' },
}

const IT_DIVISION = 'staff_it'
const KEEP_DAYS = 90

export function clientIp(request: Request) {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip') || null
}

// Pola serangan umum. Sengaja ketat agar teks bisnis biasa (catatan, spesifikasi) tidak ikut terdeteksi.
const PATTERNS: [SecurityKind, RegExp][] = [
  ['sql_injection', /\bunion\b[\s(]+(all\s+)?select\b|'\s*or\s+'?\d+'?\s*=\s*'?\d+|\b(sleep|benchmark|pg_sleep)\s*\(\s*\d|\binformation_schema\b|;\s*(drop|truncate|alter)\s+table\b|\bxp_cmdshell\b|\bload_file\s*\(|\binto\s+(out|dump)file\b/i],
  ['xss', /<\s*script\b|javascript\s*:|<[^>]+\son(error|load|mouseover|focus|click|toggle|begin)\s*=|<\s*(iframe|object|embed)\b|document\.cookie|\bsrcdoc\s*=/i],
  ['path_traversal', /(\.\.[/\\]){2,}|%2e%2e(%2f|%5c|\/)|\/etc\/passwd|\bwin\.ini\b/i],
]

// Endpoint yang isinya memang teks bebas dari luar (pesan WA customer, impor chat) tidak dipindai
const SKIP_BODY = [/^\/api\/wa\/inbound/, /^\/api\/wa\/examples/]
const MAX_BODY = 256 * 1024

export function findAttack(text: string): { kind: SecurityKind; match: string } | null {
  for (const [kind, re] of PATTERNS) {
    const m = text.match(re)
    if (m) return { kind, match: m[0].slice(0, 80) }
  }
  return null
}

const decode = (s: string) => {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')) } catch { return s }
}

// Dipanggil handle() untuk setiap request API: pindai URL & isian (JSON / form). Body diklon sebelum handler membacanya.
export function inspectRequest(request: Request) {
  try {
    const url = new URL(request.url)
    const textBody = request.method !== 'GET' && request.method !== 'HEAD' && !SKIP_BODY.some((re) => re.test(url.pathname))
      && /json|x-www-form-urlencoded|text\/plain/i.test(request.headers.get('content-type') ?? '')
      && Number(request.headers.get('content-length') ?? 0) <= MAX_BODY
    const copy = textBody ? request.clone() : null
    after(async () => {
      const inUrl = findAttack(decode(url.pathname + url.search))
      const body = copy ? (await copy.text().catch(() => '')).slice(0, MAX_BODY) : ''
      const found = inUrl ?? (body ? findAttack(body.includes('%') ? decode(body) : body) : null)
      if (found) await recordSecurityEvent(request, found.kind, `${inUrl ? 'Di URL' : 'Di isian'}: ${found.match}`)
    })
  } catch (e) {
    console.error('[keamanan] pindai', e)
  }
}

async function itUsers() {
  const [rows] = await db.query<RowDataPacket[]>(
    'SELECT u.id FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code = ?', [IT_DIVISION],
  )
  return rows.map((r) => Number(r.id))
}

// Catat satu peristiwa; bila jumlahnya dari IP yang sama mencapai ambang, kirim notifikasi ke divisi Staff IT
// (maks. 1 notifikasi per jenis + IP per 30 menit).
export async function recordSecurityEvent(request: Request, kind: SecurityKind, detail: string, userId?: number | null) {
  try {
    const rule = SECURITY_RULES[kind]
    const url = new URL(request.url)
    const ip = clientIp(request)
    const uid = userId ?? (await getSession().catch(() => null))?.id ?? null
    await db.query(
      'INSERT INTO security_events (jenis, tingkat, ip, user_id, method, path, detail, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [kind, rule.level, ip, uid, request.method, url.pathname.slice(0, 255), detail.slice(0, 500), (request.headers.get('user-agent') ?? '').slice(0, 255) || null],
    )
    if (Math.random() < 0.02) await db.query('DELETE FROM security_events WHERE created_at < NOW() - INTERVAL ? DAY', [KEEP_DAYS])

    const [[count]] = await db.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS n FROM security_events WHERE jenis = ? AND ip <=> ? AND created_at >= NOW() - INTERVAL ? MINUTE', [kind, ip, rule.minutes],
    )
    const n = Number(count?.n ?? 0)
    if (n < rule.threshold) return
    const users = await itUsers()
    if (!users.length) return
    const [[who]] = uid ? await db.query<RowDataPacket[]>('SELECT name FROM users WHERE id = ?', [uid]) : [[null]]
    const bucket = Math.floor(Date.now() / (30 * 60 * 1000))
    const body = [
      rule.threshold > 1 ? `${n}x dalam ${rule.minutes} menit` : null,
      `IP ${ip ?? 'tidak diketahui'}`,
      who?.name ? `akun ${who.name}` : null,
      `${request.method} ${url.pathname}`,
      detail,
    ].filter(Boolean).join(' · ')
    await pushToUsers(await notify(users, { type: 'keamanan', title: `⚠ ${rule.title}`, body, page: 'Pengaturan', pageId: 1, refKey: `keamanan:${kind}:${ip ?? '-'}:${bucket}` }))
  } catch (e) {
    console.error('[keamanan] catat', e)
  }
}

export type SecurityEventRow = { id: number; jenis: SecurityKind; tingkat: Level; ip: string | null; user_name: string | null; method: string | null; path: string | null; detail: string | null; user_agent: string | null; created_at: string }

// Ringkasan untuk Pengaturan > IT
export async function securityOverview() {
  const [events] = await db.query<RowDataPacket[]>(
    `SELECT e.id, e.jenis, e.tingkat, e.ip, u.name AS user_name, e.method, e.path, e.detail, e.user_agent, e.created_at
     FROM security_events e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.created_at >= NOW() - INTERVAL 30 DAY ORDER BY e.id DESC LIMIT 100`,
  )
  const [counts] = await db.query<RowDataPacket[]>(
    `SELECT jenis, SUM(created_at >= NOW() - INTERVAL 1 DAY) AS hari, COUNT(*) AS bulan, COUNT(DISTINCT ip) AS ip
     FROM security_events WHERE created_at >= NOW() - INTERVAL 30 DAY GROUP BY jenis`,
  )
  const [it] = await db.query<RowDataPacket[]>(
    'SELECT u.name FROM users u JOIN divisions d ON d.id = u.division_id WHERE u.is_active = 1 AND d.code = ? ORDER BY u.name', [IT_DIVISION],
  )
  return {
    events: events as SecurityEventRow[],
    ringkasan: (Object.keys(SECURITY_RULES) as SecurityKind[]).map((k) => {
      const c = counts.find((r) => r.jenis === k)
      return { jenis: k, label: SECURITY_RULES[k].label, tingkat: SECURITY_RULES[k].level, aturan: SECURITY_RULES[k].threshold > 1 ? `notifikasi bila ≥${SECURITY_RULES[k].threshold}x / ${SECURITY_RULES[k].minutes} menit` : 'notifikasi langsung', hari: Number(c?.hari ?? 0), bulan: Number(c?.bulan ?? 0), ip: Number(c?.ip ?? 0) }
    }),
    penerima: it.map((r) => String(r.name)),
  }
}
