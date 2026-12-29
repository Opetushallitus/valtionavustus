import { APIRequestContext, expect } from '@playwright/test'

import { VIRKAILIJA_URL } from '../../utils/constants'

import {
  Email,
  getLoppuselvitysTaloustarkastamattaEmails,
  moveEmailsToYesterday,
} from '../../utils/emails'
import { LoppuselvitysPage } from '../../pages/virkailija/hakujen-hallinta/LoppuselvitysPage'
import { selvitysTest as test } from '../../fixtures/selvitysTest'

const sendLoppuselvitysTaloustarkastamattaNotifications = (request: APIRequestContext) => {
  return request.post(
    `${VIRKAILIJA_URL}/api/test/send-loppuselvitys-taloustarkastamatta-notifications`,
    { failOnStatusCode: true }
  )
}

test('loppuselvitys-taloustarkastamatta notification is sent', async ({
  page,
  avustushakuID,
  acceptedHakemus: { hakemusID },
  loppuselvitysSubmitted: { loppuselvitysFormFilled },
  asiatarkastus: { asiatarkastettu },
  request,
}) => {
  expect(asiatarkastettu === true)
  expect(loppuselvitysFormFilled)
  const oldEmailCount = (await getLoppuselvitysTaloustarkastamattaEmails(avustushakuID)).length
  expect(oldEmailCount).toEqual(0)
  await moveEmailsToYesterday(request, 'loppuselvitys-taloustarkastamatta')
  await sendLoppuselvitysTaloustarkastamattaNotifications(request)

  let emails: Email[] = []
  await expect
    .poll(async () => {
      emails = await getLoppuselvitysTaloustarkastamattaEmails(avustushakuID)
      return emails.length
    })
    .toEqual(1)

  const loppuselvitysAsiatarkastamattaNotification = emails.at(0)
  expect(loppuselvitysAsiatarkastamattaNotification).toBeDefined()
  expect(loppuselvitysAsiatarkastamattaNotification?.subject).toEqual(
    'Taloustarkastamattomia loppuselvityksiä'
  )
  expect(loppuselvitysAsiatarkastamattaNotification?.['to-address']).toEqual([
    'talouspalvelut@localhost',
  ])

  await test.step('notification is not sent again on the same day', async () => {
    await sendLoppuselvitysTaloustarkastamattaNotifications(request)
    const emails = await getLoppuselvitysTaloustarkastamattaEmails(avustushakuID)
    expect(emails).toHaveLength(1)
  })

  await test.step('taloustarkastettu loppuselvitys is not in the next notification', async () => {
    const loppuselvitysPage = LoppuselvitysPage(page)
    await loppuselvitysPage.navigateToLoppuselvitysTab(avustushakuID, hakemusID)
    await loppuselvitysPage.taloustarkastaLoppuselvitys()
    await moveEmailsToYesterday(request, 'loppuselvitys-taloustarkastamatta')
    await sendLoppuselvitysTaloustarkastamattaNotifications(request)
    const emails = await getLoppuselvitysTaloustarkastamattaEmails(avustushakuID)
    expect(emails).toHaveLength(1)
  })
})
