import type { APIRequestContext } from '@playwright/test'
import { test, expect } from '../fixtures/authenticatedTest'
import * as yup from 'yup'
import { FAKESMTP_URL, VIRKAILIJA_URL } from '../utils/constants'
import { emailsSchema } from '../utils/emails'

const DAY_IN_MINUTES = 24 * 60
const emailIdsSchema = yup.array().of(yup.number().required()).defined()
const arrivedEmailsSchema = yup.object({
  messages: yup
    .array()
    .of(yup.object({ Subject: yup.string().required() }).required())
    .defined(),
})

test.describe('Email sending retry mechanism', () => {
  test('sends every saved email that has not been sent, and sends each of them once', async ({
    request,
  }) => {
    await deleteEmailsAndEmailEvents(request)
    const failedIds = await generateEmails(request, {
      count: 10,
      attempt: 'failed',
      minutesOld: 3,
    })
    const neverAttemptedIds = await generateEmails(request, {
      count: 3,
      attempt: 'none',
      minutesOld: 3,
    })
    const justSavedIds = await generateEmails(request, { count: 2, attempt: 'none', minutesOld: 0 })
    const alreadySentIds = await generateEmails(request, {
      count: 5,
      attempt: 'succeeded',
      minutesOld: 3,
    })
    const waitedLongEnoughIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 60,
      attemptMinutesOld: 35,
    })
    const stillWaitingIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 60,
      attemptMinutesOld: 25,
    })
    const waitedAnHourOnFirstDayIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 10 * 60,
      attemptMinutesOld: 65,
    })
    const waitedUnderAnHourOnFirstDayIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 10 * 60,
      attemptMinutesOld: 55,
    })
    const waitedAnHourAfterFirstDayIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 2 * DAY_IN_MINUTES,
      attemptMinutesOld: 65,
    })
    const almostTwoWeeksOldIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 14 * DAY_IN_MINUTES - 60,
    })
    const overTwoWeeksOldIds = await generateEmails(request, {
      count: 1,
      attempt: 'failed',
      minutesOld: 14 * DAY_IN_MINUTES + 60,
    })
    const failedOnceThenSent = failedIds.map(() => 2)
    const sentOnce = alreadySentIds.map(() => 1)
    const neverAttemptedThenSent = neverAttemptedIds.map(() => 1)
    const notSent = justSavedIds.map(() => 0)

    await test.step('before the retry only the failed emails have a failed attempt', async () => {
      expect(failedIds).toHaveLength(10)
      expect(neverAttemptedIds).toHaveLength(3)
      expect(justSavedIds).toHaveLength(2)
      expect(alreadySentIds).toHaveLength(5)
      const waitingIds = await getEmailIds(request, 'sent/failed')
      expect(waitingIds).toEqual(expect.arrayContaining(failedIds))
      expect(waitingIds.filter((id) => alreadySentIds.includes(id))).toEqual([])
    })

    await test.step('retry sends the 10 failed and 3 never attempted emails, and skips the 5 already sent and 2 just saved', async () => {
      await retryToSendEmail(request)

      const failedAttempts = await getSendAttempts(request, failedIds)
      const neverAttemptedAttempts = await getSendAttempts(request, neverAttemptedIds)
      const justSavedAttempts = await getSendAttempts(request, justSavedIds)
      const alreadySentAttempts = await getSendAttempts(request, alreadySentIds)
      const succeededIds = await getEmailIds(request, 'sent/succeeded')
      expect(failedAttempts).toEqual(failedOnceThenSent)
      expect(neverAttemptedAttempts).toEqual(neverAttemptedThenSent)
      expect(justSavedAttempts).toEqual(notSent)
      expect(alreadySentAttempts).toEqual(sentOnce)
      expect(succeededIds).toEqual(
        expect.arrayContaining([...failedIds, ...neverAttemptedIds, ...alreadySentIds])
      )
    })

    await test.step('retry waits longer after each failed attempt, at most an hour on the first day, and gives up after two weeks', async () => {
      const backoffIds = [
        ...waitedLongEnoughIds,
        ...stillWaitingIds,
        ...waitedAnHourOnFirstDayIds,
        ...waitedUnderAnHourOnFirstDayIds,
        ...waitedAnHourAfterFirstDayIds,
        ...almostTwoWeeksOldIds,
        ...overTwoWeeksOldIds,
      ]
      const attempts = await getSendAttempts(request, backoffIds)
      expect(attempts).toEqual([2, 1, 2, 1, 1, 2, 1])
    })

    const arrivedOnceIds = [
      ...failedIds,
      ...neverAttemptedIds,
      ...waitedLongEnoughIds,
      ...waitedAnHourOnFirstDayIds,
      ...almostTwoWeeksOldIds,
    ]
    const notArrivedIds = [
      ...justSavedIds,
      ...alreadySentIds,
      ...stillWaitingIds,
      ...waitedUnderAnHourOnFirstDayIds,
      ...waitedAnHourAfterFirstDayIds,
      ...overTwoWeeksOldIds,
    ]
    const expectedArrivals = {
      arrivedOnce: arrivedOnceIds.map(() => 1),
      notArrived: notArrivedIds.map(() => 0),
    }
    const getArrivals = async () => {
      const arrivedOnce = await getArrivedCounts(request, arrivedOnceIds)
      const notArrived = await getArrivedCounts(request, notArrivedIds)
      return { arrivedOnce, notArrived }
    }

    await test.step('exactly the emails that the retry sent arrive at the mail server', async () => {
      await expect.poll(getArrivals).toEqual(expectedArrivals)
    })

    await test.step('a second retry sends nothing again', async () => {
      await retryToSendEmail(request)

      const failedAttempts = await getSendAttempts(request, failedIds)
      const neverAttemptedAttempts = await getSendAttempts(request, neverAttemptedIds)
      const justSavedAttempts = await getSendAttempts(request, justSavedIds)
      const alreadySentAttempts = await getSendAttempts(request, alreadySentIds)
      expect(failedAttempts).toEqual(failedOnceThenSent)
      expect(neverAttemptedAttempts).toEqual(neverAttemptedThenSent)
      expect(justSavedAttempts).toEqual(notSent)
      expect(alreadySentAttempts).toEqual(sentOnce)
      const arrivals = await getArrivals()
      expect(arrivals).toEqual(expectedArrivals)
    })
  })
})

async function deleteEmailsAndEmailEvents(request: APIRequestContext) {
  await request.post(`${VIRKAILIJA_URL}/api/test/email/delete-generated-emails-and-events`, {
    failOnStatusCode: true,
  })
}

interface GeneratedEmails {
  count: number
  attempt: 'succeeded' | 'failed' | 'none'
  minutesOld: number
  attemptMinutesOld?: number
}

async function generateEmails(
  request: APIRequestContext,
  { count, attempt, minutesOld, attemptMinutesOld = minutesOld }: GeneratedEmails
) {
  const res = await request.post(`${VIRKAILIJA_URL}/api/test/email/generate-emails`, {
    data: {
      count,
      attempt,
      'minutes-old': minutesOld,
      'attempt-minutes-old': attemptMinutesOld,
    },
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

async function getArrivedCounts(request: APIRequestContext, ids: number[]) {
  const res = await request.get(`${FAKESMTP_URL}/api/v1/search`, {
    params: { query: 'to:t@domain subject:"Generated email"', limit: 500 },
    failOnStatusCode: true,
  })
  const body = await res.json()
  const { messages } = await arrivedEmailsSchema.validate(body)
  const subjects = messages.map(({ Subject }) => Subject)
  return ids.map((id) => subjects.filter((subject) => subject === `Generated email ${id}`).length)
}

async function retryToSendEmail(request: APIRequestContext) {
  await request.post(`${VIRKAILIJA_URL}/api/test/email/retry-to-send-email`, {
    failOnStatusCode: true,
  })
}
