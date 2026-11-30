// Gateway WhatsApp untuk AI Agent SIMPAP (Baileys / WhatsApp Web, tidak resmi).
// - Menyimpan sesi WhatsApp di AUTH_DIR (tautkan dengan scan QR dari menu AI Agent WhatsApp di SIMPAP).
// - Pesan chat pribadi diteruskan ke SIMPAP: POST <SIMPAP_URL>/api/wa/inbound.
// - HTTP lokal (hanya 127.0.0.1) untuk SIMPAP: GET /status, POST /send, POST /logout.
// - Broadcast diambil dari SIMPAP satu per satu (GET /api/wa/outbox) dengan jeda agar nomor tidak diblokir.
// Lingkungan: WA_GATEWAY_SECRET (wajib, sama dengan di SIMPAP), SIMPAP_URL (mis. http://127.0.0.1:3001), PORT (default 3101), AUTH_DIR.
import http from 'node:http'
import { rm } from 'node:fs/promises'
import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, getContentType, isLidUser, isPnUser,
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
const state = { sock: null, connection: 'connecting', qr: null, me: null }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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

async function forward(msg) {
  const jid = msg.key?.remoteJid
  if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return
  const content = normalizeMessageContent(msg.message)
  if (!content) return
  const type = getContentType(content)
  const text = content.conversation ?? content.extendedTextMessage?.text ?? content.imageMessage?.caption ?? content.documentMessage?.caption ?? null
  let image = null
  if (type === 'imageMessage') {
    try {
      const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger, reuploadRequest: state.sock.updateMediaMessage })
      if (buf.length <= 5 * 1024 * 1024) image = { mime: content.imageMessage.mimetype || 'image/jpeg', base64: buf.toString('base64') }
    } catch (e) { logger.warn({ e: e.message }, 'gagal unduh gambar') }
  }
  if (!text && !image) return // reaksi, stiker, pesan sistem, dll.
  // Nomor HP: dari JID PN, atau pasangan LID -> PN
  let phone = phoneOf(jid) ?? phoneOf(msg.key.remoteJidAlt)
  if (!phone && isLidUser(jid)) phone = phoneOf(await state.sock.signalRepository?.lidMapping?.getPNForLID(jid).catch(() => null))
  const payload = { id: msg.key.id, jid, phone, pushName: msg.pushName ?? null, fromMe: !!msg.key.fromMe, text, image, timestamp: Number(msg.messageTimestamp) || null }
  for (let i = 0; i < 3; i++) {
    try { await simpap('/api/wa/inbound', payload); return } catch (e) { logger.warn({ e: e.message }, 'gagal kirim ke SIMPAP'); await sleep(2000 * (i + 1)) }
  }
}

async function start() {
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
  const sock = makeWASocket({
    ...(version ? { version } : {}), logger,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, logger) },
    browser: Browsers.ubuntu('SIMPAP'), markOnlineOnConnect: false, syncFullHistory: false,
  })
  state.sock = sock
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) { state.qr = await QRCode.toDataURL(qr, { margin: 1, width: 300 }); state.connection = 'qr' }
    if (connection === 'open') {
      state.connection = 'open'; state.qr = null
      const id = sock.user?.id ?? ''
      state.me = { id, phone: jidDecode(id)?.user ?? null, name: sock.user?.name ?? null }
      console.log('WhatsApp tersambung', state.me.phone)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      state.me = null
      if (code === DisconnectReason.loggedOut) {
        // Perangkat dilepas dari HP: hapus sesi, tampilkan QR baru
        state.connection = 'logged_out'
        await rm(AUTH_DIR, { recursive: true, force: true })
      } else state.connection = 'connecting'
      setTimeout(() => start().catch((e) => console.error('start', e)), 3000)
    }
  })
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const m of messages) await forward(m).catch((e) => logger.warn({ e: e.message }, 'forward'))
  })
}

// Broadcast: ambil satu pesan dari SIMPAP, kirim, laporkan, lalu jeda (acak 80–140% dari pengaturan)
async function broadcastLoop() {
  for (;;) {
    let wait = 30_000
    try {
      if (state.connection === 'open') {
        const { item, jeda } = await simpap('/api/wa/outbox')
        if (item) {
          let ok = false, waId = null, error = null
          try {
            await state.sock.sendPresenceUpdate('composing', item.jid).catch(() => {})
            await sleep(1500 + Math.random() * 2500)
            const r = await state.sock.sendMessage(item.jid, { text: item.text })
            ok = true; waId = r?.key?.id ?? null
          } catch (e) { error = e.message }
          await simpap('/api/wa/outbox', { id: item.id, ok, wa_id: waId, error })
          wait = Math.round((Number(jeda) || 20) * 1000 * (0.8 + Math.random() * 0.6))
        }
      }
    } catch (e) { logger.warn({ e: e.message }, 'broadcast') }
    await sleep(wait)
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []
    req.on('data', (c) => { size += c.length; if (size > 12 * 1024 * 1024) { reject(new Error('Body terlalu besar')); req.destroy() } else chunks.push(c) })
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch { reject(new Error('JSON tidak valid')) } })
  })
}

const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }

http.createServer(async (req, res) => {
  if (req.headers['x-wa-secret'] !== SECRET) return send(res, 401, { error: 'Unauthorized' })
  try {
    if (req.method === 'GET' && req.url === '/status') return send(res, 200, { connection: state.connection, qr: state.qr, me: state.me })
    if (req.method === 'POST' && req.url === '/send') {
      if (state.connection !== 'open') return send(res, 409, { error: 'WhatsApp belum tersambung.' })
      const b = await readBody(req)
      if (!b.jid || (!b.text && !b.image)) return send(res, 400, { error: 'jid dan text wajib.' })
      const content = b.image ? { image: Buffer.from(b.image.base64, 'base64'), mimetype: b.image.mime, caption: b.text || undefined } : { text: String(b.text) }
      const r = await state.sock.sendMessage(b.jid, content)
      return send(res, 200, { ok: true, id: r?.key?.id ?? null })
    }
    if (req.method === 'POST' && req.url === '/logout') {
      await state.sock?.logout().catch(() => {})
      return send(res, 200, { ok: true })
    }
    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    return send(res, 500, { error: e.message })
  }
}).listen(PORT, '127.0.0.1', () => console.log(`wa-gateway di 127.0.0.1:${PORT} -> ${SIMPAP_URL}`))

start().catch((e) => { console.error(e); process.exit(1) })
broadcastLoop()
