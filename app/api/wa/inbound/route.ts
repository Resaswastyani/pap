import { after, NextResponse } from 'next/server'
import { handle, readJson } from '@/lib/api'
import { checkGatewaySecret, processInbound, saveInbound, type InboundPayload } from '@/lib/wa-agent'
import { onCustomerReply } from '@/lib/wa-followup'

// Dipanggil gateway WhatsApp (wa-gateway) untuk setiap pesan chat pribadi: pesan customer atau pesan yang dikirim dari HP.
// Diproses AI setelah respons dikirim agar gateway tidak menunggu.
export const POST = handle(async (request: Request) => {
  checkGatewaySecret(request)
  const body: Partial<InboundPayload> = await readJson(request)
  const saved = await saveInbound({ ...body, id: String(body.id ?? ''), jid: String(body.jid ?? '') })
  if (saved && !saved.fromMe) {
    after(() => processInbound(saved.contactId, saved.messageId).catch((e) => console.error('[wa-agent] proses', e)))
    // Balasan atas follow-up quotation: beri tahu sales pembuat quotation
    after(() => onCustomerReply(saved.contactId, typeof body.text === 'string' ? body.text : null).catch((e) => console.error('[wa-agent] follow-up', e)))
  }
  return NextResponse.json({ ok: true, saved: !!saved })
})
