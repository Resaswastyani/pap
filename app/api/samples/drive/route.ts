import { NextResponse } from 'next/server'
import { handle, requireUser } from '@/lib/api'
import { driveUploadReady } from '@/lib/drive-upload'
import { requireRequestMenu } from '@/lib/requests'

// Apakah penyimpanan file besar (Google Drive perusahaan) sudah aktif
export const GET = handle(async () => {
  const user = await requireUser()
  requireRequestMenu(user, 'sample')
  return NextResponse.json({ ready: await driveUploadReady() })
})
