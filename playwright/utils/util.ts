import moment from 'moment'
import { expect, Page } from '@playwright/test'

import { VIRKAILIJA_URL } from './constants'
import { login, useCas } from '../fixtures/cas/session'
import type { Username } from '../fixtures/users'

export async function waitForNewTab(currentPage: Page): Promise<Page> {
  return new Promise((resolve) => currentPage.once('popup', (newPage) => resolve(newPage)))
}

export async function expectQueryParameter(page: Page, paramName: string): Promise<string> {
  const value = await page.evaluate(
    (param) => new URLSearchParams(window.location.search).get(param),
    paramName
  )
  if (!value)
    throw Error(`Expected page url '${page.url()}' to have query parameter '${paramName}'`)
  return value
}

export async function switchUserIdentityTo(page: Page, identity: Username): Promise<void> {
  if (useCas) {
    await page.context().clearCookies({ name: /^(va|TGC)$/ })
    await login(page.context(), identity)
  } else {
    await page.request.post(`${VIRKAILIJA_URL}/api/test/set-fake-identity/${identity}`, {
      failOnStatusCode: true,
    })
  }
  await page.reload()
}
export function expectToBeDefined<T>(val: T): asserts val is NonNullable<T> {
  expect(val).toBeDefined()
}

export function log(...args: any[]) {
  console.log(moment().format('YYYY-MM-DD HH:mm:ss.SSSS'), ...args)
}

export async function getExistingBudgetTableCells(page: Page, budgetRowSelector?: string) {
  const rowSelector = budgetRowSelector || '[data-test-id="meno-input-row"]'
  await expect(page.locator(rowSelector).nth(0)).toBeVisible()
  const rows = await page.locator(rowSelector).all()
  return Promise.all(
    rows.map(async (row) => ({
      description: (await row.locator('.meno-description').textContent()) ?? '',
      amount: (await row.locator('[data-test-id="current-value"]').textContent()) ?? '',
    }))
  )
}

export async function getChangedBudgetTableCells(page: Page, budgetRowSelector?: string) {
  const rowSelector = budgetRowSelector || '[data-test-id="meno-input-row"]'
  await expect(page.locator(rowSelector).nth(0)).toBeVisible()
  const rows = await page.locator(rowSelector).all()
  return Promise.all(
    rows.map(async (row) => ({
      description: (await row.locator('.meno-description').textContent()) ?? '',
      amount: (await row.locator('[data-test-id="muutoshakemus-value"]').textContent()) ?? '',
    }))
  )
}
