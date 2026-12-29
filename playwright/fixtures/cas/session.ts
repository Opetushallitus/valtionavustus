import { BrowserContext, expect } from '@playwright/test'
import { VIRKAILIJA_URL } from '../../utils/constants'
import type { Username } from '../users'

export const useCas = process.env.PLAYWRIGHT_CAS === 'true'
export const opintopolkuUrl = 'http://api-mock:8080'

export async function login(context: BrowserContext, username: Username) {
  // A separate tab preserves the current URL when a test switches users.
  const page = await context.newPage()
  try {
    const userInfo = `${VIRKAILIJA_URL}/api/userinfo`
    await page.goto(userInfo)
    await page.locator('#username').fill(username)
    await page.locator('#password').fill('test')
    const [response] = await Promise.all([
      page.waitForResponse(userInfo),
      page.locator('#submitBtn').click(),
    ])
    expect(response.status()).toBe(200)
    expect(await response.json()).toMatchObject({ username })
  } finally {
    await page.close()
  }
}
