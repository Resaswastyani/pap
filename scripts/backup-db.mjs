// Backup database produksi ke folder backups/ (dijalankan Windows Task Scheduler tiap 2 jam).
// Dump dibuat di server lewat SSH (mariadb-dump | gzip), dialirkan langsung ke file lokal, lalu diverifikasi.
// Konfigurasi di .env.local (tidak di-commit): BACKUP_SSH_TARGET, BACKUP_SSH_KEY, BACKUP_REMOTE_ENV.
// Status terakhir ditulis ke backups/status.json (dibaca pengecek Claude untuk notifikasi ke HP).
import { spawn } from 'node:child_process'
import { appendFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createGunzip } from 'node:zlib'

const ROOT = resolve(import.meta.dirname, '..')
try { process.loadEnvFile(join(ROOT, '.env.local')) } catch { /* konfigurasi bisa juga dari environment */ }

const DIR = join(ROOT, 'backups', 'produksi')
const STATUS = join(ROOT, 'backups', 'status.json')
const LOG = join(ROOT, 'backups', 'backup.log')
// Bawaan: simpan 7 hari saja. Bisa diatur per laptop di .env.local: BACKUP_KEEP_ALL_DAYS, BACKUP_KEEP_DAILY_DAYS
const KEEP_ALL_DAYS = Number(process.env.BACKUP_KEEP_ALL_DAYS) || 7 // semua backup 2 jam disimpan 7 hari
const KEEP_DAILY_DAYS = Number(process.env.BACKUP_KEEP_DAILY_DAYS) || 7 // lebih dari ini dihapus (= KEEP_ALL_DAYS: tidak ada simpanan harian)
const DAY = 24 * 60 * 60 * 1000

const target = process.env.BACKUP_SSH_TARGET
const key = process.env.BACKUP_SSH_KEY
const remoteEnv = process.env.BACKUP_REMOTE_ENV || '/home/pap/app/.env.production.local'
const ssh = process.env.BACKUP_SSH_BIN || (process.platform === 'win32' ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' : 'ssh')

mkdirSync(DIR, { recursive: true })
const log = (msg) => appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`)
const pad = (n) => String(n).padStart(2, '0')
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`

// Password DB tidak muncul di argumen proses: dibaca dari file env server ke MYSQL_PWD.
// Dump ditulis dulu ke file sementara di server, baru dikirim: kalau langsung dialirkan lewat SSH,
// koneksi laptop yang lambat membuat mariadb-dump tertahan > net_write_timeout dan diputus server.
const REMOTE = `set -e -o pipefail; set -a; . '${remoteEnv}'; set +a; T=$(mktemp /var/tmp/pap-backup.XXXXXX.sql.gz); trap 'rm -f "$T"' EXIT; MYSQL_PWD="$DB_PASSWORD" mariadb-dump -h "\${DB_HOST:-127.0.0.1}" -u "$DB_USER" --single-transaction --quick --routines --triggers --events --hex-blob --default-character-set=utf8mb4 "$DB_NAME" | gzip -6 > "$T"; cat "$T"`

function dump(file) {
  return new Promise((ok, fail) => {
    const args = ['-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=30', ...(key ? ['-i', key] : []), target, 'bash -s']
    const child = spawn(ssh, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    child.stdin.end(`${REMOTE}\n`)
    const out = createWriteStream(file)
    let err = ''
    child.stdout.pipe(out)
    child.stderr.on('data', (c) => { err += c })
    child.on('error', fail)
    child.on('close', (code) => out.end(() => (code === 0 ? ok() : fail(new Error(`ssh/dump keluar dengan kode ${code}: ${err.trim().slice(0, 300)}`)))))
  })
}

// File gzip utuh dan dump sampai selesai (mariadb-dump menulis "-- Dump completed" di akhir)
function verify(file) {
  return new Promise((ok, fail) => {
    let tail = ''
    createReadStream(file).pipe(createGunzip())
      .on('data', (c) => { tail = (tail + c.toString('latin1')).slice(-400) })
      .on('error', (e) => fail(new Error(`file backup rusak: ${e.message}`)))
      .on('end', () => (tail.includes('Dump completed') ? ok() : fail(new Error('dump tidak lengkap (tanpa "Dump completed")'))))
  })
}

function prune() {
  const now = Date.now()
  const files = readdirSync(DIR).filter((f) => /^pap-produksi-\d{8}-\d{4}\.sql\.gz$/.test(f)).sort()
  const keptDay = new Set()
  let removed = 0
  for (const f of files) {
    const p = join(DIR, f)
    const age = now - statSync(p).mtimeMs
    const day = f.slice(13, 21)
    if (age <= KEEP_ALL_DAYS * DAY) continue
    if (age <= KEEP_DAILY_DAYS * DAY && !keptDay.has(day)) { keptDay.add(day); continue }
    unlinkSync(p)
    removed++
  }
  for (const f of readdirSync(DIR).filter((f) => f.endsWith('.part'))) unlinkSync(join(DIR, f))
  return removed
}

function summary() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.sql.gz'))
  const total = files.reduce((s, f) => s + statSync(join(DIR, f)).size, 0)
  const fs = statfsSync(DIR)
  return { jumlah_file: files.length, total_gb: +(total / 1024 ** 3).toFixed(2), sisa_disk_gb: +((fs.bavail * fs.bsize) / 1024 ** 3).toFixed(1) }
}

const started = new Date()
const name = `pap-produksi-${stamp(started)}.sql.gz`
const part = join(DIR, `${name}.part`)
let prev = {}
try { prev = JSON.parse(readFileSync(STATUS, 'utf8')) } catch { /* belum ada */ }

try {
  if (!target) throw new Error('BACKUP_SSH_TARGET belum diisi di .env.local')
  await dump(part)
  await verify(part)
  renameSync(part, join(DIR, name))
  const size = statSync(join(DIR, name)).size
  const removed = prune()
  const status = { ok: true, waktu: started.toISOString(), terakhir_berhasil: started.toISOString(), file: `backups/produksi/${name}`, ukuran_mb: +(size / 1024 ** 2).toFixed(1), durasi_detik: Math.round((Date.now() - started) / 1000), dihapus: removed, gagal_berturut: 0, error: null, ...summary() }
  writeFileSync(STATUS, JSON.stringify(status, null, 2))
  log(`OK ${name} ${status.ukuran_mb} MB, ${status.durasi_detik} dtk, hapus ${removed}`)
} catch (e) {
  if (existsSync(part)) unlinkSync(part)
  const status = { ...prev, ok: false, waktu: started.toISOString(), terakhir_berhasil: prev.terakhir_berhasil ?? null, gagal_berturut: (prev.gagal_berturut ?? 0) + 1, error: String(e.message ?? e).slice(0, 500), ...summary() }
  writeFileSync(STATUS, JSON.stringify(status, null, 2))
  log(`GAGAL ${status.error}`)
  process.exitCode = 1
}
