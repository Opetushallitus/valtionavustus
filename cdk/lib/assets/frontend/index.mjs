import { synthetics } from '@aws/synthetics-playwright'
import { checkFrontend } from './check.mjs'

export async function handler() {
  try {
    const browser = await synthetics.launch()
    const context = await browser.newContext({ serviceWorkers: 'block' })
    await checkFrontend(context, () => synthetics.newPage(context), {
      hakijaUrl: process.env.HAKIJA_URL,
      hakijaSvUrl: process.env.HAKIJA_SV_URL,
      virkailijaUrl: process.env.VIRKAILIJA_URL,
    })
  } finally {
    await synthetics.close()
  }
}
