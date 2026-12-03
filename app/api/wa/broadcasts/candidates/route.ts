import { NextResponse } from 'next/server'
import { fail, handle, int, requireUser, str } from '@/lib/api'
import { requireWaAgent } from '@/lib/wa-agent'
import { candidates } from '@/lib/wa-blast'

// Calon penerima broadcast / sapa prospek (hanya kontak yang pernah chat ke nomor itu & tidak STOP):
// ?number_id=&q=&label=&jenis=customer|prospek|baru&sektor=&crm=pelanggan|pembeli|nonaktif|...&diam=<hari tidak ada chat>
export const GET = handle(async (request: Request) => {
  const user = await requireUser()
  requireWaAgent(user)
  const p = new URL(request.url).searchParams
  const numberId = int(p.get('number_id')) ?? fail(400, 'Pilih nomor pengirim.')
  const items = await candidates({
    numberId, q: str(p.get('q'), 100) || undefined, label: str(p.get('label'), 40) || undefined, jenis: str(p.get('jenis'), 20) || undefined,
    sektor: str(p.get('sektor'), 40) || undefined, crm: str(p.get('crm'), 40) || undefined, diamHari: int(p.get('diam')) ?? undefined,
  })
  return NextResponse.json({ items })
})
