import { APIRequestContext, test as base, TestInfo } from '@playwright/test'
import { login } from './cas/session'

// Helpers called outside fixture callbacks use the current test's browser cookies.
const requests = new WeakMap<TestInfo, APIRequestContext>()

export function testRequest() {
  const request = requests.get(base.info())
  if (!request) throw new Error('This helper requires the authenticated Playwright fixture')
  return request
}

export const test = base.extend({
  context: async ({ context }, use, testInfo) => {
    await login(context, 'valtionavustus')
    requests.set(testInfo, context.request)
    try {
      await use(context)
    } finally {
      requests.delete(testInfo)
    }
  },
  // API-only tests share the browser's authenticated session.
  request: async ({ context }, use) => {
    await use(context.request)
  },
})

export { expect } from '@playwright/test'
