import {
  APIRequestContext,
  APIResponse,
  BrowserContext,
  expect,
  Page,
  Response,
  test,
} from '@playwright/test'
import { login, opintopolkuUrl } from '../fixtures/cas/session'
import { users } from '../fixtures/users'
import { VIRKAILIJA_URL } from '../utils/constants'

const username = 'valtionavustus'
const backends = ['va-1', 'va-2']
const virkailijaPages = [
  '/avustushaku/1/',
  '/admin/haku-editor/',
  '/yhteenveto/avustushaku/1/listaus/1/',
  '/haku/',
  '/admin-ui/va-code-values/',
]

// Chromium treats a page served by page.route as public and blocks its requests to the local test network
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

async function vaSessionHeaders(context: BrowserContext) {
  const cookies = await context.cookies(VIRKAILIJA_URL)
  const session = cookies.find(({ name }) => name === 'va')
  if (!session) throw new Error('CAS login did not create a VA session')
  return { Cookie: `va=${session.value}` }
}

function identifyRespondingBackend(response: Response | APIResponse) {
  const backend = response.headers()['x-va-backend']
  expect(backends).toContain(backend)
  return backend
}

async function loginAndIdentifyBackend(context: BrowserContext) {
  const [callback] = await Promise.all([
    context.waitForEvent('response', (response) =>
      response.url().startsWith(`${VIRKAILIJA_URL}/login/cas?`)
    ),
    login(context, username),
  ])
  return identifyRespondingBackend(callback)
}

// S3 serves the pages without a login, but the backend used in tests redirects a logged-out page load to CAS
async function servePagesWithoutLogin(page: Page) {
  for (const path of virkailijaPages) {
    const response = await page.request.get(`${VIRKAILIJA_URL}${path}`, { maxRedirects: 0 })
    expect(response.status(), `Status of ${path}`).toBe(200)
    const body = await response.text()
    await page.route(
      (url) => url.origin === VIRKAILIJA_URL && url.pathname === path,
      (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body })
    )
  }
}

async function expectSameVirkailijaWithoutRedirect(response: APIResponse) {
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ username, ...users[username] })
}

async function expectOtherBackendToAcceptOriginalSession(
  request: APIRequestContext,
  loginBackend: string,
  originalSessionHeaders: { Cookie: string }
) {
  async function getBackendThatAcceptedSession() {
    const response = await request.get(`${VIRKAILIJA_URL}/api/userinfo`, {
      headers: originalSessionHeaders,
      maxRedirects: 0,
      failOnStatusCode: true,
    })
    await expectSameVirkailijaWithoutRedirect(response)
    return identifyRespondingBackend(response)
  }

  await expect
    .poll(getBackendThatAcceptedSession, {
      message: `Expected a backend other than ${loginBackend} to accept the original session`,
    })
    .not.toBe(loginBackend)
}

test('the other backend accepts the original virkailija session through the load balancer without a new CAS login', async ({
  context,
  request,
}) => {
  const loginBackend = await loginAndIdentifyBackend(context)
  const originalSessionHeaders = await vaSessionHeaders(context)
  await expectOtherBackendToAcceptOriginalSession(request, loginBackend, originalSessionHeaders)
})

test('CAS single logout on one backend invalidates the virkailija session on both backends, and the next page goes through login', async ({
  page,
  request,
}) => {
  await login(page.context(), username)
  const headers = await vaSessionHeaders(page.context())

  async function sessionStatus(backend: string) {
    const response = await request.get(`http://${backend}:8081/login/sessions/`, {
      headers,
      maxRedirects: 0,
    })
    expect(response.headers()['x-va-backend']).toBe(backend)
    return response.status()
  }

  for (const backend of backends) {
    expect(await sessionStatus(backend)).toBe(200)
  }

  await servePagesWithoutLogin(page)

  // CAS sends one back-channel logout through the load balancer. Keep the VA cookie intact.
  await page.goto(`${opintopolkuUrl}/cas/logout`)
  for (const backend of backends) {
    await expect.poll(() => sessionStatus(backend), { message: `Logout on ${backend}` }).toBe(401)
  }

  await test.step('an API request is refused instead of redirected to login', async () => {
    const response = await request.get(`${VIRKAILIJA_URL}/api/userinfo`, {
      headers,
      maxRedirects: 0,
    })
    expect(response.status()).toBe(401)
  })

  await test.step('a logged-out page asks only who the user is before it opens the login', async () => {
    const apiPaths: string[] = []
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/api/')) {
        apiPaths.push(pathname)
      }
    })

    for (const path of virkailijaPages) {
      // Ends the requests of the previous page, so that only this page's are counted
      await page.goto('about:blank')
      apiPaths.length = 0
      await page.goto(`${VIRKAILIJA_URL}${path}`)
      await expect(page.locator('#username')).toBeVisible()
      expect(apiPaths, `API requests of ${path}`).toEqual(['/api/userinfo'])
    }
  })

  await test.step('login returns to the page it was started from', async () => {
    const haku = `${VIRKAILIJA_URL}/haku/?search=avustus`
    await page.goto(haku)
    await page.locator('#username').fill(username)
    await page.locator('#password').fill('test')
    await page.locator('#submitBtn').click()
    await expect(page).toHaveURL(haku)
  })
})
