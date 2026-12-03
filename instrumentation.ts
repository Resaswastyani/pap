// Saat server Next.js start (setelah deploy): beri tahu semua user bahwa ada versi baru (sekali per versi)
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { announceVersion } = await import('./lib/app-version')
  setTimeout(() => { announceVersion() }, 5000)
}
