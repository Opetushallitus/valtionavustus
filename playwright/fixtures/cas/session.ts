import { BrowserContext, expect } from '@playwright/test'
import { API_MOCK_URL, VIRKAILIJA_URL } from '../../utils/constants'
import type { Username } from '../users'

export const useCas = process.env.PLAYWRIGHT_CAS !== 'false'
export const opintopolkuUrl = API_MOCK_URL

export async function switchCasUser(context: BrowserContext, username: Username) {
  // Keep the CAS return URL isolated from requests on the active page.
  const loginContext = await context.browser()!.newContext()
  try {
    await login(loginContext, username)
    const cookies = await loginContext.cookies()
    await context.addCookies(cookies.filter(({ name }) => name === 'va' || name === 'TGC'))
  } finally {
    await loginContext.close()
  }
}

export async function login(context: BrowserContext, username: Username) {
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
