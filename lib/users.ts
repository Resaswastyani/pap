import type { RowDataPacket } from 'mysql2'
import { getSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { ALL_MENU_KEYS, PERMISSION_MENUS, type MenuKey } from '@/lib/menus'
import { ALL_PERMISSIONS, type PermissionCode } from '@/lib/permissions'

export type UserProfile = {
  id: number
  name: string
  email: string
  division: { id: number; code: string; name: string }
  role: { id: number; code: string; name: string; isAdmin: boolean; isSuperAdmin: boolean }
  permissions: PermissionCode[]
  menus: MenuKey[]
  // Aksi yang dicabut untuk role user di matriks Menu x Aksi: "menu:action" (mis. "prospek:delete")
  denied: string[]
  // Versi foto profil (untuk URL ?v= agar cache browser diperbarui saat foto diganti); null = belum ada foto
  avatar: string | null
  // NIP data karyawan (HRD) yang terhubung ke akun ini; dipakai Izin & Cuti agar pengguna hanya mengajukan untuk dirinya
  employeeNip: string | null
}

type UserRow = RowDataPacket & {
  id: number
  name: string
  email: string
  password_hash: string
  is_active: number
  role_id: number
  role_code: string
  role_name: string
  is_admin: number
  is_super_admin: number
  division_id: number
  division_code: string
  division_name: string
  avatar_at: number | null
  employee_nip: string | null
}

const USER_SELECT = `SELECT u.id, u.name, u.email, u.password_hash, u.is_active, u.role_id,
  r.code AS role_code, r.name AS role_name, r.is_admin, r.is_super_admin,
  u.division_id, d.code AS division_code, d.name AS division_name, u.employee_nip,
  (SELECT UNIX_TIMESTAMP(ua.updated_at) FROM user_avatars ua WHERE ua.user_id = u.id) AS avatar_at
  FROM users u JOIN roles r ON r.id = u.role_id JOIN divisions d ON d.id = u.division_id`

export async function findUserByEmail(email: string) {
  const [rows] = await db.query<UserRow[]>(`${USER_SELECT} WHERE u.email = ? LIMIT 1`, [email])
  return rows[0] ?? null
}

export async function findUserById(id: number) {
  const [rows] = await db.query<UserRow[]>(`${USER_SELECT} WHERE u.id = ? LIMIT 1`, [id])
  return rows[0] ?? null
}

// Permission efektif = permission role + tambahan user (allowed=1) - pencabutan user (allowed=0)
export async function getEffectivePermissions(userId: number, roleId: number) {
  const [rows] = await db.query<(RowDataPacket & { code: PermissionCode })[]>(
    `SELECT p.code FROM permissions p
     WHERE (p.id IN (SELECT permission_id FROM role_permissions WHERE role_id = ?)
            AND p.id NOT IN (SELECT permission_id FROM user_permissions WHERE user_id = ? AND allowed = 0))
        OR p.id IN (SELECT permission_id FROM user_permissions WHERE user_id = ? AND allowed = 1)`,
    [roleId, userId, userId],
  )
  const granted = new Set(rows.map((row) => row.code))
  return ALL_PERMISSIONS.filter((code) => granted.has(code))
}

// Super admin selalu dapat semua menu & permission
export async function toProfile(user: UserRow): Promise<UserProfile> {
  const isSuperAdmin = !!user.is_super_admin
  let permissions: PermissionCode[] = ALL_PERMISSIONS
  let menus: MenuKey[] = ALL_MENU_KEYS
  let denied: string[] = []
  if (!isSuperAdmin) {
    permissions = await getEffectivePermissions(user.id, user.role_id)
    const [rows] = await db.query<(RowDataPacket & { menu_key: MenuKey })[]>('SELECT menu_key FROM division_menus WHERE division_id = ?', [user.division_id])
    const allowed = new Set<string>(rows.map((row) => row.menu_key))
    for (const [menu, permission] of Object.entries(PERMISSION_MENUS)) if (permissions.includes(permission as PermissionCode)) allowed.add(menu)
    allowed.add('data-terhapus')
    allowed.add('tiket')
    // Action Plan terbuka untuk semua; isi dibatasi per akun (lihat lib/action-plan.ts apScope)
    allowed.add('action-plan')
    // Info Harga Bahan Baku: semua user bisa memantau harga; yang boleh mengubah diatur di lib/resin-prices.ts
    allowed.add('info-harga-bahan')
    // Matriks Menu x Aksi (Manajemen Role): aksi yang dicabut untuk role ini; "Lihat" dicabut = menu ditutup
    const [deny] = await db.query<(RowDataPacket & { menu_key: string; action: string })[]>('SELECT menu_key, action FROM role_menu_denials WHERE role_id = ?', [user.role_id])
    denied = deny.map((d) => `${d.menu_key}:${d.action}`)
    const noView = new Set(deny.filter((d) => d.action === 'view').map((d) => d.menu_key))
    menus = ALL_MENU_KEYS.filter((key) => allowed.has(key) && !noView.has(key))
  }
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    division: { id: user.division_id, code: user.division_code, name: user.division_name },
    role: { id: user.role_id, code: user.role_code, name: user.role_name, isAdmin: !!user.is_admin, isSuperAdmin },
    permissions,
    menus,
    denied,
    avatar: user.avatar_at ? String(user.avatar_at) : null,
    employeeNip: user.employee_nip ?? null,
  }
}

export function can(profile: UserProfile, permission: PermissionCode) {
  return profile.role.isSuperAdmin || profile.permissions.includes(permission)
}

// General Manager (divisi GM) atau role Admin / Super Admin
export const isManagement = (profile: UserProfile) => profile.role.isAdmin || profile.division.code === 'general_manager'

// Kepala divisi (role Lead) di salah satu divisi ini
export const isLeadOf = (profile: UserProfile, ...divisions: string[]) => profile.role.code === 'lead' && divisions.includes(profile.division.code)

// Penerima notifikasi persetujuan: Lead divisi tertentu + semua user divisi GM
export async function leadAndGmUsers(leadDivisions: string[]) {
  const [rows] = await db.query<(RowDataPacket & { id: number })[]>(
    `SELECT u.id FROM users u JOIN divisions d ON d.id = u.division_id JOIN roles r ON r.id = u.role_id
     WHERE u.is_active = 1 AND ((r.code = 'lead' AND d.code IN (?)) OR d.code = 'general_manager')`,
    [leadDivisions.length ? leadDivisions : ['']],
  )
  return rows.map((r) => r.id)
}

// User yang sedang login (null bila sesi tidak valid atau akun dinonaktifkan)
// Cache 15 detik per user agar permintaan beruntun (mis. dashboard memuat belasan data) tidak membaca ulang profil.
// Perubahan akun / hak akses (Manajemen User & Role) memanggil clearProfileCache sehingga langsung berlaku.
const profileCache = globalThis as unknown as { papProfiles?: Map<number, { at: number; profile: UserProfile | null }> }
const PROFILE_TTL = 15_000
export function clearProfileCache(userId?: number) {
  if (userId === undefined) profileCache.papProfiles?.clear()
  else profileCache.papProfiles?.delete(userId)
}

export async function getCurrentUser() {
  const session = await getSession()
  if (!session) return null
  const cache = (profileCache.papProfiles ??= new Map())
  const hit = cache.get(session.id)
  if (hit && Date.now() - hit.at < PROFILE_TTL) return hit.profile
  const user = await findUserById(session.id)
  const profile = !user || !user.is_active ? null : await toProfile(user)
  cache.set(session.id, { at: Date.now(), profile })
  if (cache.size > 500) cache.delete(cache.keys().next().value!)
  return profile
}
