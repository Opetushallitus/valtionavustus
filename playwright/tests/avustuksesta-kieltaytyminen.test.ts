import { expect } from '@playwright/test'
import { HakemustenArviointiPage } from '../pages/virkailija/hakemusten-arviointi/hakemustenArviointiPage'
import { RefusePage } from '../pages/hakija/refuse-page'
import {
  getAcceptedPäätösEmails,
  getAvustushakuRefusedEmails,
  getAvustushakuRefusedPresenterEmails,
  getLoppuselvitysEmailsForAvustus,
  getValiselvitysEmailsForAvustus,
  waitUntilMinEmails,
} from '../utils/emails'
import { HakujenHallintaPage } from '../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { twoAcceptedHakemusTest as test } from '../fixtures/twoHakemusTest'
import { expectIsFinnishOphEmail } from '../utils/email-signature'
import { defaultTrustedContact } from '../pages/hakija/hakijaAvustusHakuPage'
import { VIRKAILIJA_URL } from '../utils/constants'

test('Avustuksesta kieltäytyminen', async ({
  page,
  avustushakuID,
  avustushakuName,
  answers,
  secondAnswers,
  acceptedHakemukset: { hakemusID, secondHakemusID },
}, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 40_000)
  const hakujenHallintaPage = new HakujenHallintaPage(page)
  await test.step('send päätökset', async () => {
    const haunTiedotPage = await hakujenHallintaPage.navigate(avustushakuID)
    await haunTiedotPage.resolveAvustushaku()
    const paatosPage = await hakujenHallintaPage.commonHakujenHallinta.switchToPaatosTab()
    await paatosPage.sendPaatos(2)
  })

  await test.step('each hakemus gets exactly one päätös email', async () => {
    const recipients = [
      { id: hakemusID, contactEmail: answers.contactPersonEmail },
      { id: secondHakemusID, contactEmail: secondAnswers.contactPersonEmail },
    ]
    for (const { id, contactEmail } of recipients) {
      const emails = await waitUntilMinEmails(getAcceptedPäätösEmails, 1, id)
      expect(emails).toHaveLength(1)
      expect(emails[0]['to-address']).toContain(contactEmail)
    }
  })

  await test.step('refuse first hakemus', async () => {
    const refusePage = RefusePage(page)
    await refusePage.navigate(hakemusID)
    await refusePage.refuseGrant()
  })

  await test.step('Hakija receives email', async () => {
    const emails = await waitUntilMinEmails(getAvustushakuRefusedEmails, 1, hakemusID)
    expect(emails).toHaveLength(1)
    const email = emails[0]

    await test.step('with correct recipients', async () => {
      expect(email['to-address']).toEqual([
        answers.contactPersonEmail,
        defaultTrustedContact.email,
        'hakija-1424884@oph.fi',
      ])
    })
    await test.step('with correct body', async () => {
      expect(email.formatted).toContain(
        'Ilmoitus avustuksenne vastaanottamatta jättämisestä on lähetetty Opetushallitukseen.'
      )
      await expectIsFinnishOphEmail(email)
    })
    await test.step('with correct from-address', async () => {
      expect(email['from-address']).toBe('no-reply@valtionavustukset.oph.fi')
    })
  })

  await test.step('Valmistelija receives email', async () => {
    const emails = await waitUntilMinEmails(getAvustushakuRefusedPresenterEmails, 1, hakemusID)
    expect(emails).toHaveLength(1)
    expect(emails[0]['to-address']).toContain('santeri.horttanainen@reaktor.com')
    expect(emails[0].subject).toEqual('Automaattinen viesti: Avustuksen saajan ilmoitus')
    expect(emails[0].formatted).toContain(`Avustushaku: ${avustushakuName}`)
    expect(emails[0].formatted).toContain(
      `Hakemus: ${VIRKAILIJA_URL}/avustushaku/${avustushakuID}/hakemus/${hakemusID}/`
    )
  })

  await test.step('Hakemus list shows both refused and accepted application', async () => {
    const hakemustenArviointiPage = new HakemustenArviointiPage(page)
    await hakemustenArviointiPage.navigate(avustushakuID)

    const refusedHakemus = hakemustenArviointiPage.page
      .locator('tbody')
      .getByTestId(`hakemus-${hakemusID}`)
    const secondHakemus = hakemustenArviointiPage.page
      .locator('tbody')
      .getByTestId(`hakemus-${secondHakemusID}`)

    const hakemusStatusSelector = '.hakemus-status-cell'
    await expect(refusedHakemus.locator(hakemusStatusSelector)).toHaveText('Ei tarvetta')
    await expect(secondHakemus.locator(hakemusStatusSelector)).toHaveText('Hyväksytty')

    const muutoshakemusSelector = '[data-test-class=muutoshakemus-status-cell]'
    await expect(refusedHakemus.locator(muutoshakemusSelector)).toHaveText('-')
    await expect(secondHakemus.locator(muutoshakemusSelector)).toHaveText('-')

    await expect(hakemustenArviointiPage.getVäliselvitysStatus(hakemusID)).toHaveText('-')
    await expect(hakemustenArviointiPage.getVäliselvitysStatus(secondHakemusID)).toHaveText(
      'Puuttuu'
    )

    await expect(hakemustenArviointiPage.getLoppuselvitysStatus(hakemusID)).toHaveText('-')
    await expect(hakemustenArviointiPage.getLoppuselvitysStatus(secondHakemusID)).toHaveText(
      'Puuttuu'
    )
  })

  await test.step('sends only one väliselvityspyyntö', async () => {
    const hakujenHallintaPage = new HakujenHallintaPage(page)
    await hakujenHallintaPage.navigateFromHeader()
    const valiselvitysPage =
      await hakujenHallintaPage.commonHakujenHallinta.switchToValiselvitysTab()
    expect(await getValiselvitysEmailsForAvustus(avustushakuID)).toHaveLength(0)
    await valiselvitysPage.sendValiselvitys(1)
    expect(await getValiselvitysEmailsForAvustus(avustushakuID)).toHaveLength(1)
  })

  await test.step('sends only one loppuselvityspyyntö', async () => {
    const hakujenHallintaPage = new HakujenHallintaPage(page)
    await hakujenHallintaPage.navigateFromHeader()
    const loppuselvitysTab =
      await hakujenHallintaPage.commonHakujenHallinta.switchToLoppuselvitysTab()
    expect(await getLoppuselvitysEmailsForAvustus(avustushakuID)).toHaveLength(0)
    await loppuselvitysTab.sendSelvitysPyynnot(1)
    expect(await getLoppuselvitysEmailsForAvustus(avustushakuID)).toHaveLength(1)
  })
})
