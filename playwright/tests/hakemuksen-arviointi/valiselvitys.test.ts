import { expect, test } from '@playwright/test'
import { expectToBeDefined, waitForNewTab } from '../../utils/util'
import { HakemustenArviointiPage } from '../../pages/virkailija/hakemusten-arviointi/hakemustenArviointiPage'

import {
  getHakemusTokenAndRegisterNumber,
  getSelvitysEmailsWithValiselvitysSubject,
  getValiselvitysEmailsForAvustus,
  getValiselvitysSubmittedNotificationEmails,
  getValiselvitysTarkastamattaEmails,
  lastOrFail,
  moveEmailsToYesterday,
  waitUntilMinEmails,
} from '../../utils/emails'
import { HAKIJA_URL, VIRKAILIJA_URL } from '../../utils/constants'
import { HakijaSelvitysPage } from '../../pages/hakija/hakijaSelvitysPage'
import { defaultTrustedContact } from '../../pages/hakija/hakijaAvustusHakuPage'
import { selvitysTest } from '../../fixtures/selvitysTest'
import { HakujenHallintaPage } from '../../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { ValiselvitysPage } from '../../pages/virkailija/hakujen-hallinta/ValiselvitysPage'
import { expectIsFinnishOphEmail } from '../../utils/email-signature'
import valiselvitysWithEmail from './selvitysForms/valiselvitys-with-email.json'

const emailFieldTest = selvitysTest.extend({
  valiselvitysForm: JSON.stringify(valiselvitysWithEmail),
  valiselvitysYhteyshenkilo: { name: 'VLyhteyshenkilo', email: 'VSyhteyshenkilo@example.com' },
})

emailFieldTest(
  'Väliselvityksen email kenttä autotäydennetään hyväksymis sähköpostiin',
  async ({ page, avustushakuID, väliselvitysSubmitted, acceptedHakemus }) => {
    expectToBeDefined(väliselvitysSubmitted)
    const valiselvitysPage = ValiselvitysPage(page)
    await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, acceptedHakemus.hakemusID)
    await valiselvitysPage.acceptSelvitys()

    const valiselvitysSubmittedEmails = await waitUntilMinEmails(
      getValiselvitysSubmittedNotificationEmails,
      1,
      acceptedHakemus.hakemusID
    )
    const valiselvitysSubmittedEmail = valiselvitysSubmittedEmails[0]
    expect(valiselvitysSubmittedEmail['to-address']).toEqual(
      expect.arrayContaining([
        'erkki.esimerkki@example.com',
        'hakija-1424884@oph.fi',
        'VSyhteyshenkilo@example.com',
      ])
    )

    const emails = await waitUntilMinEmails(
      getSelvitysEmailsWithValiselvitysSubject,
      1,
      avustushakuID
    )
    const email = emails[0]
    expect(email['to-address']).toEqual(
      expect.arrayContaining([
        'erkki.esimerkki@example.com',
        'hakija-1424884@oph.fi',
        'VSyhteyshenkilo@example.com',
      ])
    )
  }
)

selvitysTest.describe('Väliselvitys', () => {
  selvitysTest(
    'väliselvityksen esikatelu näyttää miltä väliselvitys näyttää hakijalle',
    async ({ page, avustushakuID }) => {
      const hakujenHallintaPage = new HakujenHallintaPage(page)
      const valiselvitysPage = await hakujenHallintaPage.navigateToValiselvitys(avustushakuID)
      const previewPage = await valiselvitysPage.goToPreview()

      expect(previewPage.url()).toContain('esikatselu')

      await previewPage.isVisible('input#organization')
    }
  )
  selvitysTest(
    'väliselvitys submitted notification is sent',
    async ({
      page,
      avustushakuID,
      acceptedHakemus: { hakemusID },
      väliselvitysSubmitted: { userKey },
    }) => {
      const emails = await waitUntilMinEmails(
        getValiselvitysSubmittedNotificationEmails,
        1,
        hakemusID
      )
      const email = lastOrFail(emails)
      expect(email['to-address']).toEqual([
        'erkki.esimerkki@example.com',
        defaultTrustedContact.email,
        'hakija-1424884@oph.fi',
      ])
      expect(email['from-address']).toEqual('no-reply@valtionavustukset.oph.fi')
      expect(email.subject).toEqual('Väliselvityksenne on vastaanotettu')
      await expectIsFinnishOphEmail(email)
      const { 'register-number': registerNumber } =
        await getHakemusTokenAndRegisterNumber(hakemusID)
      expect(email.formatted).toContain(`Hyvä vastaanottaja,

olemme vastaanottaneet väliselvityksenne.

Rahassa kylpijät Ky Ay Oy
${registerNumber}
`)
      expect(email.formatted).toContain(`
Voitte muokata jo lähetettyä selvitystä alkuperäisessä selvityspyynnössä olevan lomakelinkin kautta selvityksen määräaikaan saakka. Tällöin selvitystä ei kuitenkaan enää lähetetä uudelleen käsiteltäväksi, vaan muokkausten tallentuminen varmistetaan lomakkeen yläreunan lokitietokentästä.

Lisätietoja saatte tarvittaessa avustuspäätöksessä mainitulta lisätietojen antajalta. Teknisissä ongelmissa auttaa: valtionavustukset@oph.fi

Kun selvitys on käsitelty, ilmoitetaan siitä sähköpostitse avustuksen saajan viralliseen sähköpostiosoitteeseen sekä yhteyshenkilölle.`)

      const esikatseluUrl = `${HAKIJA_URL}/avustushaku/${avustushakuID}/valiselvitys/esikatselu/${userKey}?lang=fi`
      expect(email.formatted).toContain(esikatseluUrl)

      await page.goto(esikatseluUrl)
      await expect(page.locator('div.soresu-preview > h1')).toContainText(
        'väliselvitys submitted notification is sent'
      )
      await expect(page.locator('#organization > div')).toContainText('Avustuksen saajan nimi')
      await expect(page.locator('#submit')).toBeHidden()

      await test.step('preview=false does not enable edit mode', async () => {
        await page.goto(`${esikatseluUrl}&preview=false`)
        await expect(page.locator('div.soresu-preview')).toBeVisible()
        await expect(page.locator('#submit')).toBeHidden()
      })
    }
  )

  selvitysTest(
    'väliselvitys can be accepted',
    async ({
      context,
      page,
      avustushakuID,
      acceptedHakemus,
      väliselvitysSubmitted: { userKey },
    }) => {
      const arviointi = new HakemustenArviointiPage(page)

      await test.step('Väliselvitys on täytettävissä sähköposti on lähetetty vastaanottajille', async () => {
        const emails = await waitUntilMinEmails(getValiselvitysEmailsForAvustus, 1, avustushakuID)
        const email = emails[0]
        expect(email['to-address']).toEqual(
          expect.arrayContaining(['erkki.esimerkki@example.com', 'hakija-1424884@oph.fi'])
        )
        expect(email.subject).toMatch(/.*Väliselvitys täytettävissä haulle*/)
        expect(email.formatted).toMatch(/.*Väliselvityslomake löytyy osoitteesta.*/)
        await expectIsFinnishOphEmail(email)
      })

      await test.step('väliselvitys is tarkastamatta', async () => {
        await arviointi.navigate(avustushakuID)
        await expect(arviointi.getVäliselvitysStatus(acceptedHakemus.hakemusID)).toHaveText(
          'Tarkastamatta'
        )
      })

      const sendTarkastamattaNotifications = () => {
        return page.request.post(
          `${VIRKAILIJA_URL}/api/test/send-valiselvitys-tarkastamatta-notifications`,
          { failOnStatusCode: true }
        )
      }

      await test.step('valmistelija gets a reminder about tarkastamaton väliselvitys', async () => {
        await moveEmailsToYesterday(page.request, 'valiselvitys-tarkastamatta')
        await sendTarkastamattaNotifications()
        const emails = await waitUntilMinEmails(
          getValiselvitysTarkastamattaEmails,
          1,
          avustushakuID
        )
        expect(emails[0]['to-address']).toEqual(['santeri.horttanainen@reaktor.com'])
        expect(emails[0].subject).toEqual('Tarkastamattomia väliselvityksiä')
        expect(emails[0].formatted).toContain(
          `- Väliselvityksiä 1 kpl: ${VIRKAILIJA_URL}/avustushaku/${avustushakuID}/`
        )
      })

      const valiselvitysPage = ValiselvitysPage(page)
      await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, acceptedHakemus.hakemusID)
      await test.step('hakija could still edit väliselvitys', async () => {
        const [newPage] = await Promise.all([
          context.waitForEvent('page'),
          valiselvitysPage.linkToHakemus.click(),
        ])
        const hakijaSelvitysPage = HakijaSelvitysPage(newPage)
        await expect(hakijaSelvitysPage.submitButton).toBeDisabled()
        await expect(hakijaSelvitysPage.submitButton).toHaveText('Väliselvitys lähetetty')
        await expect(hakijaSelvitysPage.valiselvitysWarning).toBeHidden()
        await hakijaSelvitysPage.page.close()
      })

      await test.step('tarkasta väliselvitys', async () => {
        await expect(page.getByTestId('selvitys-email')).toBeVisible()
        await valiselvitysPage.acceptSelvitys()
      })

      await test.step('Väliselvitys on käsitelty sähköposti saapuu vastaanottajalle', async () => {
        const emails = await waitUntilMinEmails(
          getSelvitysEmailsWithValiselvitysSubject,
          1,
          avustushakuID
        )
        const email = emails[0]
        expect(email['to-address']).toEqual(
          expect.arrayContaining(['erkki.esimerkki@example.com', 'hakija-1424884@oph.fi'])
        )
        expect(email.subject).toMatch(/.*Väliselvitys.*käsitelty*/)
        expect(email.formatted).toMatch(/.*Hankkeen.*väliselvitys on käsitelty.*/)
        await expectIsFinnishOphEmail(email)
      })

      await test.step('väliselvitys no longer editable', async () => {
        const [newPage] = await Promise.all([
          context.waitForEvent('page'),
          valiselvitysPage.linkToHakemus.click(),
        ])
        const hakijaSelvitysPage = HakijaSelvitysPage(newPage)
        await expect(hakijaSelvitysPage.valiselvitysWarning).toBeVisible()
        await expect(hakijaSelvitysPage.submitButton).toBeHidden()
        await hakijaSelvitysPage.page.close()
      })

      await test.step('väliselvitys is hyväksytty', async () => {
        await arviointi.navigate(avustushakuID)
        await expect(arviointi.getVäliselvitysStatus(acceptedHakemus.hakemusID)).toHaveText(
          'Hyväksytty'
        )
      })

      await test.step('valmistelija gets no reminder about hyväksytty väliselvitys', async () => {
        await moveEmailsToYesterday(page.request, 'valiselvitys-tarkastamatta')
        await sendTarkastamattaNotifications()
        const emails = await getValiselvitysTarkastamattaEmails(avustushakuID)
        expect(emails).toHaveLength(1)
      })

      await test.step(`väliselvitys can't be updated using the API`, async () => {
        const getSelvitys = await page.request.get(
          `${HAKIJA_URL}/api/avustushaku/${avustushakuID}/selvitys/valiselvitys/${userKey}`
        )
        const selvitys = await getSelvitys.json()
        const postSelvitysContent = await page.request.post(
          `${HAKIJA_URL}/api/avustushaku/${avustushakuID}/selvitys/valiselvitys/${userKey}/${selvitys.version}`,
          {
            data: { value: [] },
          }
        )
        expect(postSelvitysContent.status()).toEqual(403)
      })
    }
  )
  selvitysTest(
    'väliselvitys cannot be edited after it has been accepted',
    async ({ context, page, avustushakuID, acceptedHakemus, väliselvitysSubmitted }) => {
      expectToBeDefined(väliselvitysSubmitted)
      const valiselvitysPage = ValiselvitysPage(page)
      await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, acceptedHakemus.hakemusID)
      await valiselvitysPage.acceptSelvitys()
      const valiselvitysFormUrl = await valiselvitysPage.linkToHakemus.getAttribute('href')
      if (!valiselvitysFormUrl) throw Error('väliselvitys form url not found')
      const [newPage] = await Promise.all([
        context.waitForEvent('page'),
        valiselvitysPage.linkToHakemus.click(),
      ])
      const hakijaSelvitysPage = HakijaSelvitysPage(newPage)
      await expect(hakijaSelvitysPage.valiselvitysWarning).toBeVisible()
      await expect(newPage.getByTestId('form-preview')).toBeVisible()
    }
  )
})

selvitysTest(
  'Valiselvitys tab in hakemuksen arviointi should have link to hakemus form',
  async ({ page, avustushakuID, acceptedHakemus: { hakemusID } }) => {
    const valiselvitysPage = ValiselvitysPage(page)
    await test.step('warning is shown before sending loppuselvitykset', async () => {
      await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, hakemusID)
      await expect(valiselvitysPage.warning).toBeVisible()
    })
    await test.step('send väliselvitykset', async () => {
      const hakujenHallintaPage = new HakujenHallintaPage(page)
      const valiselvitysPage = await hakujenHallintaPage.navigateToValiselvitys(avustushakuID)
      await valiselvitysPage.sendValiselvitys()
    })
    await test.step('warning is hidden, link and lomake work', async () => {
      await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, hakemusID)
      await expect(valiselvitysPage.warning).toBeHidden()
      const [valiselvitysFormPage] = await Promise.all([
        waitForNewTab(page),
        valiselvitysPage.linkToHakemus.click(),
      ])
      await valiselvitysFormPage.waitForNavigation()
      await expect(valiselvitysFormPage.locator('h1').locator('text="Väliselvitys"')).toBeVisible()
      await expect(
        valiselvitysFormPage.locator('button', {
          hasText: 'Lähetä käsiteltäväksi',
        })
      ).toBeVisible()
    })
  }
)
