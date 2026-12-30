import { synthetics } from '@aws/synthetics-playwright'
import { checkHakijaPage } from './check.mjs'

export async function handler() {
  try {
    const browser = await synthetics.launch()
    const context = await browser.newContext({ serviceWorkers: 'block' })
    const page = await synthetics.newPage(context)
    await checkHakijaPage(page, process.env.PAGE_URL)
  } finally {
    await synthetics.close()
  }
}
