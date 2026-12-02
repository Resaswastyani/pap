import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Versi aplikasi (hash commit) & catatan perubahan (40 commit terakhir) ditanam saat build:
// dipakai pemberitahuan "SIMPAP diperbarui" & banner versi baru (lib/app-version.ts, components/pap/version-banner.tsx)
const git = (args) => {
  try {
    // cwd = folder aplikasi (server dev bisa dijalankan dari folder induk)
    return execSync(`git ${args}`, { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}
const APP_VERSION = process.env.APP_VERSION || git('rev-parse --short=7 HEAD') || 'dev'
const APP_CHANGELOG = git('log -n 40 --no-merges --format=%h%x1f%cI%x1f%s')

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: APP_VERSION, APP_CHANGELOG },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Minta browser (Chrome/Edge/Samsung Internet) mengirim model HP & versi OS pada request berikutnya,
  // dipakai log aktivitas untuk mencatat merek perangkat (User-Agent Android modern menyembunyikan model).
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'Accept-CH', value: 'Sec-CH-UA-Model, Sec-CH-UA-Platform-Version' },
      // Semua halaman, API, PDF & file: jangan diindeks / diarsipkan mesin pencari
      { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet, noimageindex' },
    ] }]
  },
}

export default nextConfig
