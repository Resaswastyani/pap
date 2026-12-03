// Gateway WhatsApp untuk AI Agent SIMPAP (Baileys / WhatsApp Web, tidak resmi) — banyak nomor sekaligus.
// - Daftar nomor diambil dari SIMPAP (GET /api/wa/gateway/numbers); tiap nomor = satu sesi WhatsApp di AUTH_DIR/<id>
//   (tautkan dengan scan QR dari menu AI Agent WhatsApp › Koneksi di SIMPAP).
// - Pesan chat pribadi diteruskan ke SIMPAP: POST <SIMPAP_URL>/api/wa/inbound (dengan n = id nomor).
// - HTTP lokal (hanya 127.0.0.1) untuk SIMPAP: GET /status, POST /send, POST /logout, POST /sync.
// - Broadcast tiap nomor diambil dari SIMPAP satu per satu (GET /api/wa/outbox?n=) dengan jeda agar nomor tidak diblokir.
// Lingkungan: WA_GATEWAY_SECRET (wajib, sama dengan di SIMPAP), SIMPAP_URL (mis. http://127.0.0.1:3001), PORT (default 3101), AUTH_DIR.
import http from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, fetchLatestWaWebVersion, getContentType, isLidUser, isPnUser,
  jidDecode, makeCacheableSignalKeyStore, normalizeMessageContent, useMultiFileAuthState,
} from '@whiskeysockets/baileys'
import P from 'pino'
import QRCode from 'qrcode'

const SECRET = process.env.WA_GATEWAY_SECRET
const SIMPAP_URL = (process.env.SIMPAP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '')
const PORT = Number(process.env.PORT || 3101)
const AUTH_DIR = process.env.AUTH_DIR || './auth'
if (!SECRET) { console.error('WA_GATEWAY_SECRET belum diset'); process.exit(1) }

const logger = P({ level: process.env.LOG_LEVEL || 'warn' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let waVersion

// id nomor -> { id, sock, connection, qr, me, stopped }
const sessions = new Map()

// Isi pesan Baileys sesuai jenis file: gambar / video dengan keterangan, audio, selain itu dokumen (PDF, Word, Excel, ...)
function mediaContent(buf, mime, name, text) {
  const caption = text || undefined
  if (/^image\/(jpeg|png|webp)$/.test(mime)) return [{ image: buf, mimetype: mime, caption }]
  if (/^video\/(mp4|3gpp)$/.test(mime)) return [{ video: buf, mimetype: mime, caption }]
  if (mime.startsWith('audio/')) return [{ audio: buf, mimetype: mime }, ...(text ? [{ text }] : [])]
  return [{ document: buf, mimetype: mime || 'application/octet-stream', fileName: name || 'lampiran', caption }]
}
async function sendAll(sock, jid, contents) {
  let last = null
  for (const c of contents) last = await sock.sendMessage(jid, c)
  return last
}

// Lampiran broadcast diambil sekali dari SIMPAP lalu disimpan sementara (dipakai untuk semua penerima)
const mediaCache = new Map()
async function broadcastMedia(id) {
  if (!mediaCache.has(id)) {
    const res = await fetch(`${SIMPAP_URL}/api/wa/outbox/media/${id}`, { headers: { 'x-wa-secret': SECRET }, signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`Lampiran broadcast ${id} tidak bisa diambil (${res.status})`)
    if (mediaCache.size >= 3) mediaCache.delete(mediaCache.keys().next().value)
    mediaCache.set(id, Buffer.from(await res.arrayBuffer()))
  }
  return mediaCache.get(id)
}

async function simpap(path, body) {
  const res = await fetch(`${SIMPAP_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-wa-secret': SECRET },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `SIMPAP ${res.status}`)
  return json
}

const phoneOf = (jid) => (jid && isPnUser(jid) ? jidDecode(jid)?.user ?? null : null)
const authDir = (id) => join(AUTH_DIR, String(id))

// Sesi lama (sebelum multi-nomor) tersimpan langsung di AUTH_DIR: pindahkan ke AUTH_DIR/1 agar tidak perlu scan ulang
async function migrateLegacyAuth() {
  if (!existsSync(join(AUTH_DIR, 'creds.json')) || existsSync(authDir(1))) return
  await mkdir(authDir(1), { recursive: true })
  for (const f of await readdir(AUTH_DIR, { withFileTypes: true })) {
    if (f.isFile()) await rename(join(AUTH_DIR, f.name), join(authDir(1), f.name))
  }
  logger.warn('Sesi lama dipindah ke nomor 1')
}

async function forward(s, msg) {
  const jid = msg.key?.remoteJid
  if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return
  const content = normalizeMessageContent(msg.message)
  if (!content) return
  const type = getContentType(content)
  const body = content[type] ?? {}
  let text = content.conversation ?? content.extendedTextMessage?.text ?? body.caption ?? null
  // Lampiran: gambar, dokumen (PDF, Word, Excel, ...), video, pesan suara / audio (maks 15 MB). Kontak (vcard) dikirim sebagai teks.
  let media = null
  if (['imageMessage', 'documentMessage', 'videoMessage', 'audioMessage'].includes(type)) {
    const size = Number(body.fileLength ?? 0)
    const mime = body.mimetype?.split(';')[0] || 'application/octet-stream'
    const name = body.fileName ?? (type === 'audioMessage' ? (body.ptt ? 'pesan-suara.ogg' : 'audio') : null)
    if (size && size > 15 * 1024 * 1024) text = `${text ? `${text}\n` : ''}[lampiran ${name ?? mime} terlalu besar untuk diteruskan, ${Math.round(size / 1048576)} MB]`
    else {
      try {
        const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger, reuploadRequest: s.sock.updateMediaMessage })
        if (buf.length <= 15 * 1024 * 1024) media = { mime, name, base64: buf.toString('base64') }
      } catch (e) { logger.warn({ e: e.message }, 'gagal unduh lampiran') }
    }
  } else if (type === 'contactMessage' || type === 'contactsArrayMessage') {
    const cards = type === 'contactMessage' ? [body] : body.contacts ?? []
    text = cards.map((c) => `[kontak] ${c.displayName ?? ''}\n${c.vcard ?? ''}`).join('\n').slice(0, 3000)
  } else if (type === 'locationMessage') {
    text = `[lokasi] ${body.name ?? ''} ${body.address ?? ''} https://maps.google.com/?q=${body.degreesLatitude},${body.degreesLongitude}`.trim()
  }
  if (!text && !media) return // reaksi, stiker, pesan sistem, dll.
  // Nomor HP: dari JID PN, atau pasangan LID -> PN
  let phone = phoneOf(jid) ?? phoneOf(msg.key.remoteJidAlt)
  if (!phone && isLidUser(jid)) phone = phoneOf(await s.sock.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null))
  const payload = { n: s.id, id: msg.key.id, jid, phone, pushName: msg.pushName ?? null, fromMe: !!msg.key.fromMe, text, media, timestamp: Number(msg.messageTimestamp) || null }
  for (let i = 0; i < 3; i++) {
    try { await simpap('/api/wa/inbound', payload); return } catch (e) { logger.warn({ e: e.message }, 'gagal kirim ke SIMPAP'); await sleep(2000 * (i + 1)) }
  }
}

async function connect(s) {
  if (s.stopped) return
  // aislop-ignore-next-line react-hooks/rules-of-hooks -- fungsi Baileys (bukan React hook) yang namanya diawali "use"
  const { state: auth, saveCreds } = await useMultiFileAuthState(authDir(s.id))
  // Versi WhatsApp Web terbaru (versi bawaan Baileys bisa kedaluwarsa -> ditolak server dengan kode 405)
  if (!waVersion) {
    waVersion = (await fetchLatestWaWebVersion({}).catch(() => null))?.version
      ?? (await fetchLatestBaileysVersion().catch(() => null))?.version ?? null
  }
  const sock = makeWASocket({
    ...(waVersion ? { version: waVersion } : {}), logger,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, logger) },
    browser: Browsers.ubuntu('SIMPAP'), markOnlineOnConnect: false, syncFullHistory: false,
  })
  s.sock = sock
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (sock !== s.sock) return // socket lama setelah sambung ulang
    if (qr) { s.qr = await QRCode.toDataURL(qr, { margin: 1, width: 300 }); s.connection = 'qr' }
    if (connection === 'open') {
      s.connection = 'open'; s.qr = null
      const id = sock.user?.id ?? ''
      s.me = { id, phone: jidDecode(id)?.user ?? null, name: sock.user?.name ?? null }
      logger.warn({ n: s.id, phone: s.me.phone }, 'WhatsApp tersambung')
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      // 408 = QR belum di-scan sampai kedaluwarsa (normal untuk nomor yang belum ditautkan)
      logger[code === DisconnectReason.timedOut ? 'debug' : 'warn']({ n: s.id, code, e: lastDisconnect?.error?.message }, 'koneksi WhatsApp terputus')
      s.me = null
      s.qr = null // QR lama tidak berlaku lagi; QR baru muncul setelah tersambung ulang
      if (code === DisconnectReason.loggedOut) {
        // Perangkat dilepas dari HP: hapus sesi, tampilkan QR baru
        s.connection = 'logged_out'
        await rm(authDir(s.id), { recursive: true, force: true })
      } else s.connection = 'connecting'
      if (!s.stopped) setTimeout(() => connect(s).catch((e) => console.error('connect', s.id, e)), 3000)
    }
  })
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const m of messages) await forward(s, m).catch((e) => logger.warn({ e: e.message }, 'forward'))
  })
}

// Broadcast per nomor: ambil satu pesan dari SIMPAP, kirim, laporkan, lalu jeda (acak 80–140% dari pengaturan)
// Kirim satu pesan broadcast lalu laporkan hasilnya ke SIMPAP
async function sendOutboxItem(s, item) {
  let ok = false, waId = null, error = null
  try {
    await s.sock.sendPresenceUpdate('composing', item.jid).catch(() => {})
    await sleep(1500 + Math.random() * 2500)
    const contents = item.media
      ? mediaContent(await broadcastMedia(item.broadcast_id), item.media.mime, item.media.name, item.text)
      : [{ text: item.text }]
    const r = await sendAll(s.sock, item.jid, contents)
    ok = true; waId = r?.key?.id ?? null
  } catch (e) { error = e.message }
  await simpap('/api/wa/outbox', { id: item.id, ok, wa_id: waId, error })
}

// Satu putaran broadcast; mengembalikan lama jeda sebelum putaran berikutnya (ms)
async function broadcastTick(s) {
  if (s.connection !== 'open') return 30_000
  const { item, jeda, tunggu } = await simpap(`/api/wa/outbox?n=${s.id}`)
  // Di luar jam kerja / kuota habis / dijeda: tunggu sesuai SIMPAP (dicek ulang paling lama tiap 15 menit)
  if (!item) return tunggu ? Math.min(Number(tunggu) * 1000, 900_000) : 30_000
  await sendOutboxItem(s, item)
  return Math.round((Number(jeda) || 20) * 1000 * (0.8 + Math.random() * 0.6))
}

async function broadcastLoop(s) {
  while (!s.stopped) {
    const wait = await broadcastTick(s).catch((e) => { logger.warn({ e: e.message }, 'broadcast'); return 30_000 })
    await sleep(wait)
  }
}

function startSession(id) {
  const s = { id, sock: null, connection: 'connecting', qr: null, me: null, stopped: false }
  sessions.set(id, s)
  connect(s).catch((e) => console.error('connect', id, e))
  broadcastLoop(s)
}

async function stopSession(id) {
  const s = sessions.get(id)
  if (!s) return
  s.stopped = true
  sessions.delete(id)
  s.sock?.end(undefined)
}

// Samakan sesi dengan daftar nomor aktif di SIMPAP
async function sync() {
  const { numbers } = await simpap('/api/wa/gateway/numbers')
  const want = new Set(numbers.map((n) => Number(n.id)))
  for (const id of want) if (!sessions.has(id)) startSession(id)
  for (const id of Array.from(sessions.keys())) if (!want.has(id)) await stopSession(id)
}
// Minta SIMPAP memproses ulang pesan yang gagal diproses AI (kuota / server AI sibuk) tiap 2 menit,
// dan tiap 30 menit memicu Latih AI otomatis (SIMPAP sendiri yang membatasi sekali sehari mulai 01.00 WIB)
// serta pembuatan draft follow-up quotation yang jatuh tempo
async function retryLoop() {
  for (let n = 1; ; n++) {
    await sleep(120_000)
    await simpap('/api/wa/retry', {}).catch((e) => logger.warn({ e: e.message }, 'retry AI'))
    if (n % 15 === 0) {
      await simpap('/api/wa/learn', {}).catch((e) => logger.warn({ e: e.message }, 'latih AI'))
      await simpap('/api/wa/followups', {}).catch((e) => logger.warn({ e: e.message }, 'follow-up quotation'))
    }
  }
}
async function syncLoop() {
  for (;;) {
    try { await sync() } catch (e) { logger.warn({ e: e.message }, 'sync nomor') }
    await sleep(60_000)
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []
    req.on('data', (c) => { size += c.length; if (size > 25 * 1024 * 1024) { reject(new Error('Body terlalu besar')); req.destroy() } else chunks.push(c) })
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { reject(new Error('JSON tidak valid')) } })
  })
}

const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const view = (s) => ({ connection: s.connection, qr: s.qr, me: s.me })

http.createServer(async (req, res) => {
  if (req.headers['x-wa-secret'] !== SECRET) return send(res, 401, { error: 'Unauthorized' })
  try {
    if (req.method === 'GET' && req.url === '/status') {
      return send(res, 200, { sessions: Object.fromEntries([...sessions].map(([id, s]) => [id, view(s)])) })
    }
    if (req.method === 'POST' && req.url === '/sync') { await sync(); return send(res, 200, { ok: true }) }
    if (req.method === 'POST' && (req.url === '/send' || req.url === '/logout')) {
      const b = await readBody(req)
      const s = sessions.get(Number(b.n))
      if (!s) return send(res, 404, { error: 'Nomor WhatsApp tidak aktif di gateway.' })
      if (req.url === '/logout') {
        await s.sock?.logout().catch(() => {})
        return send(res, 200, { ok: true })
      }
      if (s.connection !== 'open') return send(res, 409, { error: 'Nomor WhatsApp ini belum tersambung.' })
      const media = b.media ?? b.image // image: format lama
      if (!b.jid || (!b.text && !media)) return send(res, 400, { error: 'jid dan text wajib.' })
      const contents = media ? mediaContent(Buffer.from(media.base64, 'base64'), media.mime, media.name, b.text ? String(b.text) : '') : [{ text: String(b.text) }]
      const r = await sendAll(s.sock, b.jid, contents)
      return send(res, 200, { ok: true, id: r?.key?.id ?? null })
    }
    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    return send(res, 500, { error: e.message })
  }
}).listen(PORT, '127.0.0.1', () => logger.warn({ port: PORT, simpap: SIMPAP_URL }, 'wa-gateway berjalan'))

migrateLegacyAuth().catch((e) => console.error('migrasi sesi', e)).finally(syncLoop)
retryLoop()
