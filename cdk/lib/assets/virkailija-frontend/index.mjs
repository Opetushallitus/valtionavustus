import { synthetics } from '@aws/synthetics-playwright'
import { checkVirkailijaFrontend } from './check.mjs'

export async function handler() {
  try {
    const browser = await synthetics.launch()
    const context = await browser.newContext({ serviceWorkers: 'block' })
    const page = await synthetics.newPage(context)
    await checkVirkailijaFrontend(page, process.env.BASE_URL)
  } finally {
    await synthetics.close()
  }
}
