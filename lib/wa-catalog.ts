// Produk print umum (motif standar siap jual, bukan custom / logo customer) untuk jawaban AI Agent WhatsApp.
// Dikenali dari nama barang jadi di Accurate (hanya baca, tabel sinkron) yang cocok dengan kata kunci di pengaturan.
import type { RowDataPacket } from 'mysql2'
import { db } from '@/lib/db'

export const PRODUK_UMUM_DEFAULT = ['PRINT BIRU', 'PRINT ORANGE', 'PRINT UNGU', 'PRINT PINK', 'PRINT GREEN YELLOW'].join('\n')

const title = (t: string) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bHd\b/g, 'HD').replace(/\bPp\b/g, 'PP').replace(/\bPe\b/g, 'PE')

// Daftar produk print umum: per produk (tanpa ukuran) -> ukuran yang ada + status stok ready / kosong (tanpa jumlah)
export async function generalProducts(keywords: string) {
  const keys = keywords.split(/\r?\n/).map((k) => k.trim().toUpperCase()).filter((k) => k.length >= 3).slice(0, 30)
  if (!keys.length) return []
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT name, quantity FROM accurate_items
     WHERE COALESCE(suspended, 0) = 0 AND item_produced = 1 AND UPPER(name) NOT LIKE '%- BS' AND UPPER(name) NOT LIKE 'AFVAL%'
       AND (${keys.map(() => 'UPPER(name) LIKE ?').join(' OR ')}) ORDER BY name LIMIT 200`,
    keys.map((k) => `%${k}%`),
  )
  const groups = new Map<string, { ukuran: string; stok: 'ready' | 'kosong' }[]>()
  for (const r of rows) {
    const name = String(r.name).trim()
    const m = name.match(/^(.*?)\s+UK\.?\s*(.+)$/i)
    const base = title(m ? m[1] : name)
    const list = groups.get(base) ?? []
    list.push({ ukuran: m ? m[2].trim() : '-', stok: Number(r.quantity) > 0 ? 'ready' : 'kosong' })
    groups.set(base, list)
  }
  return [...groups].map(([produk, ukuran]) => ({ produk, ukuran }))
}
