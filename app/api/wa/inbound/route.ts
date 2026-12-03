import { after, NextResponse } from 'next/server'
import { handle, readJson } from '@/lib/api'
import { checkGatewaySecret, processInbound, saveInbound, type InboundPayload } from '@/lib/wa-agent'

// Dipanggil gateway WhatsApp (wa-gateway) untuk setiap pesan chat pribadi: pesan customer atau pesan yang dikirim dari HP.
// Diproses AI setelah respons dikirim agar gateway tidak menunggu.
export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const body: Partial<InboundPayload> = await readJson(request)
  const saved = await saveInbound({ ...body, id: String(body.id ?? ''), jid: String(body.jid ?? '') })
  if (saved && !saved.fromMe) {
    after(() => processInbound(saved.contactId, saved.messageId).catch((e) => console.error('[wa-agent] proses', e)))
  }
  return NextResponse.json({ ok: true, saved: !!saved })
})
