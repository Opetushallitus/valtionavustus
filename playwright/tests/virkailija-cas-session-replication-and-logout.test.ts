import {
  APIRequestContext,
  APIResponse,
  BrowserContext,
  expect,
  Response,
  test,
} from '@playwright/test'
import { login, opintopolkuUrl, useCas } from '../fixtures/cas/session'
import { users } from '../fixtures/users'
import { VIRKAILIJA_URL } from '../utils/constants'

test.skip(!useCas, 'Requires Dockerized CAS and two virkailija backends behind the load balancer')

const username = 'valtionavustus'
const backends = ['va-1', 'va-2']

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

test('CAS single logout on one backend invalidates the virkailija session on both backends', async ({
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

  // CAS sends one back-channel logout through the load balancer. Keep the VA cookie intact.
  await page.goto(`${opintopolkuUrl}/cas/logout`)
  for (const backend of backends) {
    await expect.poll(() => sessionStatus(backend), { message: `Logout on ${backend}` }).toBe(401)
  }
})
