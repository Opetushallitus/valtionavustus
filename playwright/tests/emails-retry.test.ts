import { APIRequestContext, test, expect } from '@playwright/test'
import * as yup from 'yup'
import { VIRKAILIJA_URL } from '../utils/constants'
import { emailsSchema } from '../utils/emails'

const emailIdsSchema = yup.array().of(yup.number().required()).defined()

test.describe('Email sending retry mechanism', () => {
  test('retries only the emails that failed to be sent, and sends each of them once', async ({
    request,
  }) => {
    await deleteEmailsAndEmailEvents(request)
    const failedIds = await generateEmails(request, { count: 10, success: false })
    const alreadySentIds = await generateEmails(request, { count: 5, success: true })
    const failedOnceThenSent = failedIds.map(() => 2)
    const sentOnce = alreadySentIds.map(() => 1)

    await test.step('before the retry only the failed emails are waiting', async () => {
      expect(failedIds).toHaveLength(10)
      expect(alreadySentIds).toHaveLength(5)
      const waitingIds = await getEmailIds(request, 'sent/failed')
      expect(waitingIds).toEqual(expect.arrayContaining(failedIds))
      expect(waitingIds.filter((id) => alreadySentIds.includes(id))).toEqual([])
    })

    await test.step('retry sends the 10 failed emails and skips the 5 already sent', async () => {
      await retryToSendEmail(request)

      const failedAttempts = await getSendAttempts(request, failedIds)
      const alreadySentAttempts = await getSendAttempts(request, alreadySentIds)
      const succeededIds = await getEmailIds(request, 'sent/succeeded')
      expect(failedAttempts).toEqual(failedOnceThenSent)
      expect(alreadySentAttempts).toEqual(sentOnce)
      expect(succeededIds).toEqual(expect.arrayContaining([...failedIds, ...alreadySentIds]))
    })

    await test.step('a second retry sends nothing again', async () => {
      await retryToSendEmail(request)

      const failedAttempts = await getSendAttempts(request, failedIds)
      const alreadySentAttempts = await getSendAttempts(request, alreadySentIds)
      expect(failedAttempts).toEqual(failedOnceThenSent)
      expect(alreadySentAttempts).toEqual(sentOnce)
    })
  })
})

async function deleteEmailsAndEmailEvents(request: APIRequestContext) {
  await request.post(`${VIRKAILIJA_URL}/api/test/email/delete-generated-emails-and-events`, {
    failOnStatusCode: true,
  })
}

async function generateEmails(
  request: APIRequestContext,
  data: { count: number; success: boolean }
) {
  const res = await request.post(`${VIRKAILIJA_URL}/api/test/email/generate-emails`, {
    data,
    failOnStatusCode: true,
  })
  const ids = await res.json()
  return emailIdsSchema.validate(ids)
}

async function getEmailIds(request: APIRequestContext, path: string) {
  const res = await request.get(`${VIRKAILIJA_URL}/api/test/email/${path}`, {
    failOnStatusCode: true,
  })
  const body = await res.json()
  const emails = await emailsSchema.validate(body)
  return emails.map((email) => email.id)
}

async function getSendAttempts(request: APIRequestContext, ids: number[]) {
  const res = await request.get(`${VIRKAILIJA_URL}/api/test/email/sent/attempts`, {
    failOnStatusCode: true,
  })
  const body = await res.json()
  const attemptedIds = await emailIdsSchema.validate(body)
  return ids.map((id) => attemptedIds.filter((attemptedId) => attemptedId === id).length)
}

async function retryToSendEmail(request: APIRequestContext) {
  await request.post(`${VIRKAILIJA_URL}/api/test/email/retry-to-send-email`, {
    failOnStatusCode: true,
  })
}
