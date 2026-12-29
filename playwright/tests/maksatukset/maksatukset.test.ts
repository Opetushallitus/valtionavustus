import { APIRequestContext, expect } from '@playwright/test'

import { muutoshakemusTest as test } from '../../fixtures/muutoshakemusTest'
import { KoodienhallintaPage } from '../../pages/virkailija/koodienHallintaPage'
import { Email, getHakemusTokenAndRegisterNumber, getPaymentsInfoEmails } from '../../utils/emails'
import { VIRKAILIJA_URL } from '../../utils/constants'
import { MaksatuksetPage } from '../../pages/virkailija/hakujen-hallinta/maksatuksetPage'
import {
  HakujenHallintaPage,
  Installment,
} from '../../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { NoProjectCodeProvided } from '../../utils/types'
import moment from 'moment'
import { randomString } from '../../utils/random'
import { expectToBeDefined } from '../../utils/util'
import { HakemustenArviointiPage } from '../../pages/virkailija/hakemusten-arviointi/hakemustenArviointiPage'
import { twoAcceptedHakemusTest } from '../../fixtures/twoHakemusTest'
import {
  getAllMaksatuksetFromMaksatuspalvelu,
  putMaksupalauteToMaksatuspalveluAndProcessIt,
} from './maksatuspalvelu'
import { ValiselvitysPage } from '../../pages/virkailija/hakujen-hallinta/ValiselvitysPage'
import { createDefaultErapaiva } from '../../../va-virkailija/web/va/hakujen-hallinta-page/haku-details/erapaiva'
import { PaymentBatchV2 } from '../../../va-virkailija/web/va/types'

const correctOVTTest = test.extend({
  codes: async ({ page }, use) => {
    const codes = {
      operationalUnit: '6600105300',
      project: [NoProjectCodeProvided.code, '523452346'],
    }
    const koodienHallintaPage = KoodienhallintaPage(page)
    await koodienHallintaPage.createCodeValues(codes)
    await use(codes)
  },
})

const showProjectCodeTest = test.extend({
  codes: async ({ page }, use) => {
    const codes = {
      operationalUnit: '6600105300',
      project: [
        NoProjectCodeProvided.code,
        randomString().substring(0, 13),
        randomString().substring(0, 13),
        randomString().substring(0, 13),
      ],
    }
    const koodienHallintaPage = KoodienhallintaPage(page)
    await koodienHallintaPage.createCodeValues(codes)
    await use(codes)
  },
  projektikoodi: async ({ codes }, use) => {
    await use(codes.project[2])
  },
})

test.setTimeout(400000)
correctOVTTest.setTimeout(400000)
showProjectCodeTest.setTimeout(400000)

export async function getSentInvoiceFromDB(
  request: APIRequestContext,
  pitkaviite: string
): Promise<string> {
  const res = await request.post(`${VIRKAILIJA_URL}/api/test/get-sent-invoice-from-db`, {
    data: { pitkaviite },
    failOnStatusCode: true,
  })
  return await res.text()
}

const multipleInstallmentTest = test.extend({
  hakuProps: async ({ hakuProps }, use) => {
    await use({ ...hakuProps, installment: Installment.MultipleInstallments })
  },
})

const withoutDots = (tatili: string) => tatili.replaceAll('.', '')

test.describe.configure({ mode: 'parallel' })

multipleInstallmentTest(
  'Hakemus voidaan maksaa monessa erässä',
  async ({
    page,
    avustushakuID,
    avustushakuName,
    acceptedHakemus: { hakemusID },
    talousarviotili,
  }) => {
    const valiselvitysPage = ValiselvitysPage(page)

    const SECOND_INSTALLMENT = '30000'
    await test.step(`lisää toinen maksatuserä (${SECOND_INSTALLMENT} e)`, async () => {
      const valiselvitysTab = await valiselvitysPage.navigateToValiselvitysTab(
        avustushakuID,
        hakemusID
      )

      await valiselvitysTab.acceptInstallment(`${SECOND_INSTALLMENT}`)
    })

    const THIRD_INSTALLMENT = '10000'
    await test.step(`lisää kolmas maksatuserä (${THIRD_INSTALLMENT} e)`, async () => {
      const loppuselvitysTab = await valiselvitysPage.navigateToLoppuselvitysTab(
        avustushakuID,
        hakemusID
      )
      await loppuselvitysTab.acceptInstallment('10000')
    })

    const maksatuksetPage = MaksatuksetPage(page)
    await maksatuksetPage.goto(avustushakuName)

    await test.step('täytä maksuerän tiedot ja lähetä maksatukset', async () => {
      await maksatuksetPage.fillMaksueranTiedotAndSendMaksatukset()
    })

    const presenter = 'essi.esittelija@example.com'
    const acceptor = 'hygge.hyvaksyja@example.com'

    await test.step('esittelijä ja hyväksyjä saavat sähköpostin jokaisesta maksuerästä', async () => {
      let emails: Email[] = []
      await expect
        .poll(async () => {
          emails = await getPaymentsInfoEmails(avustushakuName)
          return emails.length
        })
        .toEqual(3)

      for (const email of emails) {
        expect(email['to-address']).toEqual([presenter, acceptor])
        expect(email.subject).toEqual(
          `Automaattinen viesti - Valtionavustuserän '${avustushakuName}' maksatus suoritettu`
        )
        expect(email.formatted).toContain('Avustuksen saajia: 1')
      }
      const sums = emails.map((email) => email.formatted.match(/Euromäärä yhteensä: (\d+) €/)?.[1])
      expect(sums.sort()).toEqual(['10000', '30000', '59999'])
    })

    await test.step('tarkista maksuerien tiedot', async () => {
      const today = (): string => {
        return moment().format('D.M.YYYY')
      }

      const sentPayments = await maksatuksetPage.clickLahetetytMaksatuksetTab()

      const phase1 = sentPayments(1)
      await expect.soft(phase1.amountOfPayments).toHaveText('1')
      await expect.soft(phase1.allekirjoitettuYhteenveto).toHaveText('ID0123456789')

      const phase2 = sentPayments(2)
      await expect.soft(phase2.totalSum).toHaveText('30000')
      await expect
        .soft(phase2.eraPaivamaara)
        .toHaveText(moment(createDefaultErapaiva(moment())).format('D.M.YYYY'))
      await expect.soft(phase2.presenterEmail).toHaveText(presenter)

      const phase3 = sentPayments(3)
      await expect.soft(phase3.phaseTitle).toHaveText('3. erä')
      await expect.soft(phase3.totalSum).toHaveText('10000')
      await expect.soft(phase3.laskuPaivamaara).toHaveText(today())
      await expect.soft(phase3.tositePaiva).toHaveText(today())
      await expect.soft(phase3.acceptorEmail).toHaveText(acceptor)
    })

    await test.step('tarkista lähetetyt maksatukset', async () => {
      const { 'register-number': registerNumber } =
        await getHakemusTokenAndRegisterNumber(hakemusID)
      const sentPayments = await maksatuksetPage.clickLahetetytMaksatuksetTab()

      const phase1 = sentPayments(1)
      await expect.soft(phase1.pitkaviite).toHaveText(`${registerNumber}_1 Erkki Esimerkki`)
      await expect.soft(phase1.tiliointi).toHaveText('59999 €')
      await expect.soft(phase1.maksuun).toHaveText('59999 €')
      await expect.soft(phase1.iban).toHaveText('FI95 6682 9530 0087 65')
      await expect.soft(phase1.paymentStatus).toHaveText('Lähetetty')

      const phase2 = sentPayments(2)
      await expect.soft(phase2.pitkaviite).toHaveText(`${registerNumber}_2 Erkki Esimerkki`)
      await expect.soft(phase2.toimittaja).toHaveText('Akaan kaupunki')
      await expect.soft(phase2.maksuun).toHaveText('30000 €')
      await expect.soft(phase2.lkpTili).toHaveText('82010000')
      await expect.soft(phase2.tiliointi).toHaveText('30000 €')

      const phase3 = sentPayments(3)
      await expect.soft(phase3.pitkaviite).toHaveText(`${registerNumber}_3 Erkki Esimerkki`)
      await expect.soft(phase3.maksuun).toHaveText('10000 €')
      await expect.soft(phase3.takpTili).toHaveText(withoutDots(talousarviotili.code))
      await expect.soft(phase3.hanke).toHaveText('Rahassa kylpijät Ky Ay Oy')
      await expect.soft(phase3.hanke).toHaveText('Rahassa kylpijät Ky Ay Oy')
      await expect.soft(phase3.tiliointi).toHaveText('10000 €')
    })
  }
)

correctOVTTest(
  'uses correct OVT when the operational unit is Palvelukeskus',
  async ({
    page,
    avustushakuName,
    acceptedHakemus: { hakemusID },
    codes: codeValues,
    talousarviotili,
  }) => {
    const maksatuksetPage = MaksatuksetPage(page)
    await maksatuksetPage.goto(avustushakuName)
    const dueDate = await maksatuksetPage.fillMaksueranTiedotAndSendMaksatukset()
    await maksatuksetPage.reloadPaymentPage()

    const paymentBatches = await maksatuksetPage.clickLahetetytMaksatuksetTab()
    const { 'register-number': registerNumber } = await getHakemusTokenAndRegisterNumber(hakemusID)
    const pitkaviite = `${registerNumber}_1 Erkki Esimerkki`

    await expect(paymentBatches(1).pitkaviite).toHaveText(pitkaviite)
    await expect(paymentBatches(1).paymentStatus).toHaveText('Lähetetty')
    await expect(paymentBatches(1).toimittaja).toHaveText('Akaan kaupunki')
    await expect(paymentBatches(1).hanke).toHaveText('Rahassa kylpijät Ky Ay Oy')

    const maksuun = '99999 €'
    await expect(paymentBatches(1).maksuun).toHaveText(maksuun)
    await expect(paymentBatches(1).iban).toHaveText('FI95 6682 9530 0087 65')
    await expect(paymentBatches(1).lkpTili).toHaveText('82010000')
    const tatili = withoutDots(talousarviotili.code)
    await expect(paymentBatches(1).takpTili).toHaveText(tatili)
    await expect(paymentBatches(1).tiliointi).toHaveText(maksuun)

    await putMaksupalauteToMaksatuspalveluAndProcessIt(
      page.request,
      `
      <?xml version="1.0" encoding="UTF-8" standalone="no"?>
      <VA-invoice>
        <Header>
          <Pitkaviite>${pitkaviite}</Pitkaviite>
          <Maksupvm>2018-06-08</Maksupvm>
        </Header>
      </VA-invoice>
    `
    )

    await maksatuksetPage.reloadPaymentPage()
    await maksatuksetPage.clickLahetetytMaksatuksetTab()
    await expect(paymentBatches(1).paymentStatus).toHaveText('Maksettu')

    const maksatukset = await getAllMaksatuksetFromMaksatuspalvelu(page.request)

    expect(maksatukset).toContainEqual(
      maksatuksetPage.getExpectedPaymentXML({
        projekti: codeValues.project[1],
        toimintayksikko: codeValues.operationalUnit,
        pitkaviite,
        invoiceNumber: `${registerNumber}_1`,
        dueDate,
        ovt: '00372769790122',
        talousarviotili: tatili,
      })
    )
  }
)

twoAcceptedHakemusTest(
  'does not create maksatukset if should-pay is set to false',
  async ({
    page,
    avustushakuID,
    avustushakuName,
    acceptedHakemukset: { hakemusID },
    answers,
    secondAnswers,
  }) => {
    expectToBeDefined(hakemusID)
    const projectName = answers.projectName
    if (!projectName) {
      throw new Error('projectName must be set in order to select hakemus')
    }
    const hakemustenArviointiPage = new HakemustenArviointiPage(page)
    await hakemustenArviointiPage.navigate(avustushakuID)
    await test.step('set should pay to false for first hakemus', async () => {
      await hakemustenArviointiPage.selectHakemusFromList(projectName)
      await hakemustenArviointiPage.tabs().seuranta.click()
      const seuranta = hakemustenArviointiPage.seurantaTabLocators()
      await expect(seuranta.shouldPay.truthy).toBeChecked()
      await expect(seuranta.shouldPay.falsy).not.toBeChecked()
      await expect(seuranta.shouldPay.comment).toBeDisabled()
      await seuranta.shouldPay.falsy.click()
      await hakemustenArviointiPage.waitForSave()
      await expect(seuranta.shouldPay.comment).toBeEnabled()
      await seuranta.shouldPay.comment.fill('Pyörrän päätökseni')
    })
    await test.step('only second hakemus maksatukset are created as first was marked should not pay', async () => {
      const projectName = secondAnswers.projectName
      if (!projectName) {
        throw new Error('projectName must be set')
      }
      await hakemustenArviointiPage.waitForSave()
      const maksatuksetPage = MaksatuksetPage(page)
      await maksatuksetPage.goto(avustushakuName)
      const firstRowHanke = maksatuksetPage.maksatuksetTableRow(0).hanke
      await expect(firstRowHanke).toBeHidden()
      await Promise.all([
        page.waitForResponse(new RegExp('/api/v2/grants/\\d+/payments/')),
        maksatuksetPage.luoMaksatukset.click(),
      ])
      await expect(firstRowHanke).toHaveText(projectName)
      await expect(maksatuksetPage.maksatuksetTableRow(1).hanke).toBeHidden()
    })
  }
)

showProjectCodeTest(
  'sends correct project code to maksatukset when there are multiple project codes for avustushaku',
  async ({
    page,
    acceptedHakemus,
    avustushakuName,
    talousarviotili,
    codes: { operationalUnit },
    projektikoodi,
  }) => {
    expectToBeDefined(acceptedHakemus)
    const maksatusPage = MaksatuksetPage(page)
    const lahtevatMaksatukset = await maksatusPage.goto(avustushakuName)
    const projectCode = `Projekti ${projektikoodi}`
    await expect(lahtevatMaksatukset.projektikoodi).toHaveText(projectCode)
    const dueDate = await maksatusPage.fillMaksueranTiedotAndSendMaksatukset()
    await maksatusPage.reloadPaymentPage()
    const lahetetytMaksatukset = await maksatusPage.clickLahetetytMaksatuksetTab()
    await expect(lahetetytMaksatukset(1).projektikoodi).toHaveText(projectCode)

    const { 'register-number': registerNumber } = await getHakemusTokenAndRegisterNumber(
      acceptedHakemus.hakemusID
    )
    const pitkaviite = `${registerNumber}_1 Erkki Esimerkki`
    await putMaksupalauteToMaksatuspalveluAndProcessIt(
      page.request,
      `
      <?xml version="1.0" encoding="UTF-8" standalone="no"?>
      <VA-invoice>
        <Header>
          <Pitkaviite>${pitkaviite}</Pitkaviite>
          <Maksupvm>2018-06-08</Maksupvm>
        </Header>
      </VA-invoice>
    `
    )
    const maksatukset = await getAllMaksatuksetFromMaksatuspalvelu(page.request)
    const invoiceXML = await getSentInvoiceFromDB(page.request, pitkaviite)

    const expectedXML = maksatusPage.getExpectedPaymentXML({
      projekti: projektikoodi,
      toimintayksikko: operationalUnit,
      pitkaviite,
      invoiceNumber: `${registerNumber}_1`,
      dueDate,
      ovt: '00372769790122',
      talousarviotili: withoutDots(talousarviotili.code),
    })

    expect(maksatukset).toContainEqual(expectedXML)
    expect(invoiceXML).toBe(expectedXML)
  }
)

test('sending maksatukset disables changing code values for haku', async ({
  page,
  avustushakuID,
  avustushakuName,
  acceptedHakemus: { hakemusID },
}) => {
  const maksatuksetPage = MaksatuksetPage(page)

  await maksatuksetPage.goto(avustushakuName)
  await maksatuksetPage.fillMaksueranTiedotAndSendMaksatukset()
  await maksatuksetPage.reloadPaymentPage()

  const { 'register-number': registerNumber } = await getHakemusTokenAndRegisterNumber(hakemusID)
  const pitkaviite = `${registerNumber}_1 Erkki Esimerkki`
  await putMaksupalauteToMaksatuspalveluAndProcessIt(
    page.request,
    `
      <?xml version="1.0" encoding="UTF-8" standalone="no"?>
      <VA-invoice>
        <Header>
          <Pitkaviite>${pitkaviite}</Pitkaviite>
          <Maksupvm>2018-06-08</Maksupvm>
        </Header>
      </VA-invoice>
    `
  )

  const hakujenHallintaPage = new HakujenHallintaPage(page)
  await hakujenHallintaPage.navigate(avustushakuID)
  await expect(
    hakujenHallintaPage.page.locator('.code-value-dropdown-operational-unit-id--is-disabled')
  ).toBeVisible()

  const projects = await hakujenHallintaPage.page.locator(
    '.code-value-dropdown-project-id--is-disabled'
  )
  for (let i = 0; i < (await projects.count()); i++) {
    await expect(projects.nth(i)).toBeVisible()
  }
})

twoAcceptedHakemusTest(
  'maksatusten sending in progress status is persisted on page reload',
  async ({ page, avustushakuID, acceptedHakemukset: { hakemusID, secondHakemusID } }) => {
    // Fixtures are created lazily: acceptedHakemukset must be requested for maksatukset to exist.
    expectToBeDefined(hakemusID)
    expectToBeDefined(secondHakemusID)
    const maksatuksetPage = MaksatuksetPage(page)
    await maksatuksetPage.gotoID(avustushakuID)
    // Accepting a hakemus does not create maksatukset; they are created separately (cf. :241).
    await Promise.all([
      page.waitForResponse(new RegExp('/api/v2/grants/\\d+/payments/')),
      maksatuksetPage.luoMaksatukset.click(),
    ])
    await expect(maksatuksetPage.maksatuksetTableRow(0).hanke).toBeVisible()
    await maksatuksetPage.fillInMaksueranTiedot(
      'ID0123456789',
      'essi.esittelija@example.com',
      'hygge.hyvaksyja@example.com'
    )

    const sendBtn = page.locator('text=Lähetä maksatukset ja täsmäytysraportti')
    await sendBtn.click()
    await expect(sendBtn).toBeDisabled()

    const progress = page.getByTestId('maksatukset-progress')
    await expect(progress).toBeVisible()
    await expect(progress).toContainText(/Lähetetään maksatuksia \(\d+\/\d+\)/)

    // The send continues on the server; a reload must not lose the state or show an error.
    await page.reload()
    await expect(page.getByTestId('maksatukset-progress')).toBeVisible()
    await expect(
      page.locator('text=Maksatuksien ja täsmäytysraportin lähetys epäonnistui')
    ).toBeHidden()

    await expect(page.getByTestId('maksatukset-progress')).toBeHidden({ timeout: 60000 })
  }
)

twoAcceptedHakemusTest(
  'show failed state for some maksatukset',
  async ({ page, avustushakuID, acceptedHakemukset: { hakemusID, secondHakemusID } }) => {
    // Fixtures are created lazily: acceptedHakemukset must be requested for maksatukset to exist.
    expectToBeDefined(hakemusID)
    expectToBeDefined(secondHakemusID)
    const maksatuksetPage = MaksatuksetPage(page)
    await maksatuksetPage.gotoID(avustushakuID)
    // Accepting a hakemus does not create maksatukset; they are created separately (cf. :241).
    await Promise.all([
      page.waitForResponse(new RegExp('/api/v2/grants/\\d+/payments/')),
      maksatuksetPage.luoMaksatukset.click(),
    ])
    await expect(maksatuksetPage.maksatuksetTableRow(0).hanke).toBeVisible()

    const getBatches = async (): Promise<PaymentBatchV2[]> => {
      const res = await page.request.get(
        `${VIRKAILIJA_URL}/api/v2/grants/${avustushakuID}/batches/`,
        { failOnStatusCode: true }
      )
      return res.json()
    }

    // The maksuerä is created through the API rather than the UI form: this fixture's avustushaku
    // is missing fields the send form validates, which would leave the send button disabled.
    const today = moment()
    const created = await page.request.post(`${VIRKAILIJA_URL}/api/v2/payment-batches/`, {
      data: {
        currency: 'EUR',
        'invoice-date': today.format('YYYY-MM-DD'),
        'due-date': moment(createDefaultErapaiva(today)).format('YYYY-MM-DD'),
        'receipt-date': today.format('YYYY-MM-DD'),
        'grant-id': avustushakuID,
        partner: '',
      },
      failOnStatusCode: true,
    })
    const batch: PaymentBatchV2 = await created.json()

    await page.request.post(`${VIRKAILIJA_URL}/api/test/set-maksatus-batch-status`, {
      data: { 'batch-id': batch.id, 'send-status': 'failed' },
      failOnStatusCode: true,
    })

    await page.reload()
    const stopped = page.getByTestId('maksatukset-send-failed')
    await expect(stopped).toBeVisible()
    await expect(stopped).toContainText('Osa maksatuksista jäi lähettämättä')

    // Showing the failed state must not have created another maksuerä.
    expect((await getBatches()).map((b) => b.id)).toEqual([batch.id])

    await test.step('keskeytynyt lähetys näytetään epäonnistuneena', async () => {
      // Nothing is sending the maksuerä, as when the instance sending it has died.
      await page.request.post(`${VIRKAILIJA_URL}/api/test/set-maksatus-batch-status`, {
        data: { 'batch-id': batch.id, 'send-status': 'sending' },
        failOnStatusCode: true,
      })
      await page.reload()
      await expect(stopped).toBeVisible()
      await expect(page.getByTestId('maksatukset-progress')).toBeHidden()
    })
  }
)

twoAcceptedHakemusTest(
  'error is shown when sending fails',
  async ({ page, avustushakuID, acceptedHakemukset: { hakemusID, secondHakemusID } }) => {
    // Fixtures are created lazily: acceptedHakemukset must be requested for maksatukset to exist.
    expectToBeDefined(hakemusID)
    expectToBeDefined(secondHakemusID)
    const maksatuksetPage = MaksatuksetPage(page)
    await maksatuksetPage.gotoID(avustushakuID)
    // Accepting a hakemus does not create maksatukset; they are created separately (cf. :241).
    await Promise.all([
      page.waitForResponse(new RegExp('/api/v2/grants/\\d+/payments/')),
      maksatuksetPage.luoMaksatukset.click(),
    ])
    await expect(maksatuksetPage.maksatuksetTableRow(0).hanke).toBeVisible()

    // The maksuerä is created through the API rather than the UI form: this fixture's avustushaku
    // is missing fields the send form validates, which would leave the send button disabled.
    const today = moment()
    const created = await page.request.post(`${VIRKAILIJA_URL}/api/v2/payment-batches/`, {
      data: {
        currency: 'EUR',
        'invoice-date': today.format('YYYY-MM-DD'),
        'due-date': moment(createDefaultErapaiva(today)).format('YYYY-MM-DD'),
        'receipt-date': today.format('YYYY-MM-DD'),
        'grant-id': avustushakuID,
        partner: '',
      },
      failOnStatusCode: true,
    })
    const batch: PaymentBatchV2 = await created.json()

    await page.request.post(`${VIRKAILIJA_URL}/api/test/set-maksatus-batch-status`, {
      data: { 'batch-id': batch.id, 'send-status': 'sending' },
      failOnStatusCode: true,
    })
    await page.route('**/payments-batch/*/status', (route) => route.abort())

    await page.reload()

    // The bounded retry gives up after a handful of failures and says so.
    await expect(page.getByText('Maksatusten lähetyksen tilaa ei saatu haettua')).toBeVisible({
      timeout: 30000,
    })
    await expect(page.getByTestId('maksatukset-progress')).toBeHidden()
    await expect(page.locator('text=Lähetetään maksatuksia ja täsmäytysraporttia')).toBeHidden()
  }
)

twoAcceptedHakemusTest(
  'the send endpoint checks the avustushaku and refuses a second concurrent send',
  async ({ page, avustushakuID, acceptedHakemukset: { hakemusID, secondHakemusID } }) => {
    expectToBeDefined(hakemusID)
    expectToBeDefined(secondHakemusID)

    const batch = await test.step('luo maksatukset ja maksuerä', async () => {
      const maksatuksetPage = MaksatuksetPage(page)
      await maksatuksetPage.gotoID(avustushakuID)
      await Promise.all([
        page.waitForResponse(new RegExp('/api/v2/grants/\\d+/payments/')),
        maksatuksetPage.luoMaksatukset.click(),
      ])
      await expect(maksatuksetPage.maksatuksetTableRow(0).hanke).toBeVisible()

      const today = moment()
      const created = await page.request.post(`${VIRKAILIJA_URL}/api/v2/payment-batches/`, {
        data: {
          currency: 'EUR',
          'invoice-date': today.format('YYYY-MM-DD'),
          'due-date': moment(createDefaultErapaiva(today)).format('YYYY-MM-DD'),
          'receipt-date': today.format('YYYY-MM-DD'),
          'grant-id': avustushakuID,
          partner: '',
        },
        failOnStatusCode: true,
      })
      return (await created.json()) as PaymentBatchV2
    })

    const base = `${VIRKAILIJA_URL}/api/send-maksatukset-and-tasmaytysraportti`
    const sendUrl = (id: number) => `${base}/avustushaku/${id}/payments-batch/${batch.id}`
    const statusUrl = (id: number) => `${sendUrl(id)}/status`
    const foreignAvustushakuID = avustushakuID + 999999

    await test.step('maksuerää ei löydy toisen avustushaun kautta', async () => {
      const foreignStatus = await page.request.get(statusUrl(foreignAvustushakuID), {
        failOnStatusCode: false,
      })
      expect(foreignStatus.status()).toBe(404)

      const ownStatus = await page.request.get(statusUrl(avustushakuID), {
        failOnStatusCode: false,
      })
      expect(ownStatus.status()).toBe(200)

      const foreignSend = await page.request.post(sendUrl(foreignAvustushakuID), {
        failOnStatusCode: false,
      })
      expect(foreignSend.status()).toBe(404)
    })

    await test.step('hylätty lähetys ei käynnistä lähetystyötä', async () => {
      const status = await page.request.get(statusUrl(avustushakuID), { failOnStatusCode: false })
      expect((await status.json())['send-status']).not.toBe('sending')
    })

    await test.step('toinen samanaikainen lähetys hylätään', async () => {
      const firstResponse = await page.request.post(sendUrl(avustushakuID), {
        failOnStatusCode: false,
      })
      expect(firstResponse.status()).toBe(202)

      const secondResponse = await page.request.post(sendUrl(avustushakuID), {
        failOnStatusCode: false,
      })
      expect(secondResponse.status()).toBe(409)
    })

    await test.step('käynnissä oleva lähetys jatkuu tilakyselystä huolimatta', async () => {
      const running = await page.request.get(statusUrl(avustushakuID), { failOnStatusCode: true })
      expect(await running.json()).toMatchObject({ 'send-status': 'sending' })

      await expect
        .poll(
          async () => {
            const response = await page.request.get(statusUrl(avustushakuID), {
              failOnStatusCode: true,
            })
            return response.json()
          },
          { timeout: 60000 }
        )
        .toMatchObject({ 'send-status': 'completed', 'sent-count': 2, 'total-count': 2 })
    })
  }
)
