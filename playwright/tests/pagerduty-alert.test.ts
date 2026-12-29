import { randomUUID } from 'crypto'
import type { APIRequestContext } from '@playwright/test'
import { expect, test } from '../fixtures/authenticatedTest'
import * as yup from 'yup'
import { API_MOCK_URL, VIRKAILIJA_URL } from '../utils/constants'

const receivedRequestsSchema = yup.object({
  requests: yup
    .array()
    .of(yup.object({ body: yup.string().required() }).required())
    .defined(),
})

test('a backend error creates a PagerDuty alert', async ({ request }) => {
  const unknownEmailType = `unknown-${randomUUID()}`
  const path = `/api/test/email/${unknownEmailType}`

  const response = await request.get(`${VIRKAILIJA_URL}${path}`)
  expect(response.status()).toBe(500)

  await expect
    .poll(() => getPagerDutyAlerts(request, unknownEmailType))
    .toEqual([
      expect.objectContaining({
        event_action: 'trigger',
        dedup_key: expect.stringContaining(`500 Internal Server Error GET ${path}`),
        payload: expect.objectContaining({
          severity: 'error',
          summary: expect.stringContaining(`500 Internal Server Error GET ${path}`),
        }),
      }),
    ])
})

async function getPagerDutyAlerts(request: APIRequestContext, text: string) {
  const res = await request.post(`${API_MOCK_URL}/__admin/requests/find`, {
    data: { method: 'POST', urlPath: '/v2/enqueue', bodyPatterns: [{ contains: text }] },
    failOnStatusCode: true,
  })
  const response = await res.json()
  const { requests } = await receivedRequestsSchema.validate(response)
  return requests.map(({ body }) => JSON.parse(body))
}
