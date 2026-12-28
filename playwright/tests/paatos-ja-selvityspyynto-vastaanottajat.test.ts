import { expect, Page, test } from '@playwright/test'
import { waitForPendingChangesSaved } from '../fixtures/selvitysTest'
import { muutoshakemusTest } from '../fixtures/muutoshakemusTest'
import { HakijaSelvitysPage } from '../pages/hakija/hakijaSelvitysPage'
import { HakemustenArviointiPage } from '../pages/virkailija/hakemusten-arviointi/hakemustenArviointiPage'
import { HakujenHallintaPage } from '../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { LoppuselvitysPage } from '../pages/virkailija/hakujen-hallinta/LoppuselvitysPage'
import { PaatosPage } from '../pages/virkailija/hakujen-hallinta/PaatosPage'
import { ValiselvitysPage } from '../pages/virkailija/hakujen-hallinta/ValiselvitysPage'
import {
  Email,
  getAcceptedPäätösEmails,
  getLoppuselvitysEmails,
  getRejectedPäätösEmails,
  getValiselvitysEmails,
  waitUntilMinEmails,
} from '../utils/emails'
import { navigate } from '../utils/navigate'
import { expectToBeDefined } from '../utils/util'

type ExpectedCount = [hakemusID: number, count: number]

async function expectEmailCounts(
  getEmails: (hakemusID: number) => Promise<Email[]>,
  expectedCounts: ExpectedCount[]
) {
  for (const [hakemusID, count] of expectedCounts) {
    await waitUntilMinEmails(getEmails, count, hakemusID)
  }
  for (const [hakemusID, count] of expectedCounts) {
    const emails = await getEmails(hakemusID)
    expect(emails, `Emails of hakemus ${hakemusID}`).toHaveLength(count)
  }
}

async function submitSelvitys(page: Page, formUrl: string | null, type: 'vali' | 'loppu') {
  expectToBeDefined(formUrl)
  await navigate(page, formUrl)
  const selvitysPage = HakijaSelvitysPage(page)
  if (type === 'vali') {
    await selvitysPage.fillCommonValiselvitysForm()
  } else {
    await selvitysPage.fillCommonLoppuselvitysForm()
  }
  await expect(selvitysPage.submitButton).toHaveText('Lähetä käsiteltäväksi')
  await waitForPendingChangesSaved(page)
  await selvitysPage.submitButton.click()
  await expect(selvitysPage.submitButton).toHaveText(
    type === 'vali' ? 'Väliselvitys lähetetty' : 'Loppuselvitys lähetetty'
  )
}

muutoshakemusTest(
  'päätökset and selvityspyynnöt are sent only to the hakemukset that should get them',
  async (
    {
      page,
      avustushakuID,
      submitMultipleHakemukset,
      answers,
      ukotettuValmistelija,
      projektikoodi,
      codes,
    },
    testInfo
  ) => {
    testInfo.setTimeout(testInfo.timeout + 180_000)
    expectToBeDefined(submitMultipleHakemukset)
    expectToBeDefined(answers.projectName)
    const acceptedName = answers.projectName
    const rejectedName = 'Säätö jatkuu...'
    const acceptedLaterName = 'Pieni säätö'

    const hakujenHallintaPage = new HakujenHallintaPage(page)
    const arviointiPage = new HakemustenArviointiPage(page)
    const paatosPage = PaatosPage(page)

    const addValmistelija = async (projectName: string) => {
      await arviointiPage.selectHakemusFromList(projectName)
      const hakemusID = await arviointiPage.getHakemusID()
      await arviointiPage.closeHakemusDetails()
      await arviointiPage.selectValmistelijaForHakemus(hakemusID, ukotettuValmistelija)
      return hakemusID
    }
    const accept = (projectName: string) => {
      return arviointiPage.acceptAvustushaku({ avustushakuID, projectName, projektikoodi, codes })
    }

    const haunTiedotPage = await hakujenHallintaPage.navigate(avustushakuID)
    await haunTiedotPage.closeAvustushakuByChangingEndDateToPast()

    await arviointiPage.navigate(avustushakuID)
    const accepted = await addValmistelija(acceptedName)
    const rejected = await addValmistelija(rejectedName)
    const acceptedLater = await addValmistelija(acceptedLaterName)

    await test.step('päätös is sent to accepted and rejected but not to unfinished', async () => {
      await accept(acceptedName)
      await arviointiPage.closeHakemusDetails()
      await arviointiPage.selectHakemusFromList(rejectedName)
      await arviointiPage.selectProject(projektikoodi, codes)
      await expect(arviointiPage.arviointiTabLocators().taTili.value).toContainText(
        'Ammatillinen koulutus'
      )
      await arviointiPage.rejectHakemus()
      await arviointiPage.waitForSave()

      await hakujenHallintaPage.navigate(avustushakuID)
      await haunTiedotPage.resolveAvustushaku()
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.sendPaatos(2)

      await expectEmailCounts(getAcceptedPäätösEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 0],
      ])
      await expectEmailCounts(getRejectedPäätösEmails, [
        [accepted, 0],
        [rejected, 1],
        [acceptedLater, 0],
      ])
    })

    await test.step('second round sends päätös only to the hakemus that has not got it', async () => {
      await hakujenHallintaPage.navigate(avustushakuID)
      await haunTiedotPage.publishAvustushaku()
      await arviointiPage.navigate(avustushakuID)
      await accept(acceptedLaterName)
      await hakujenHallintaPage.navigate(avustushakuID)
      await haunTiedotPage.resolveAvustushaku()
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.sendPaatos(1, { total: 3, expectedLahetykset: 2 })

      await expectEmailCounts(getAcceptedPäätösEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 1],
      ])
      await expectEmailCounts(getRejectedPäätösEmails, [
        [accepted, 0],
        [rejected, 1],
        [acceptedLater, 0],
      ])
    })

    await test.step('väliselvityspyyntö is sent to accepted hakemukset without väliselvitys', async () => {
      const valiselvitysPage = ValiselvitysPage(page)
      await hakujenHallintaPage.navigateToValiselvitys(avustushakuID)
      await valiselvitysPage.sendValiselvitys(2)
      await expectEmailCounts(getValiselvitysEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 1],
      ])

      await valiselvitysPage.navigateToValiselvitysTab(avustushakuID, accepted)
      const valiselvitysUrl = await valiselvitysPage.linkToHakemus.getAttribute('href')
      await submitSelvitys(page, valiselvitysUrl, 'vali')

      await hakujenHallintaPage.navigateToValiselvitys(avustushakuID)
      await valiselvitysPage.sendValiselvitys(1)
      await expectEmailCounts(getValiselvitysEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 2],
      ])
    })

    await test.step('loppuselvityspyyntö is sent to accepted hakemukset without loppuselvitys', async () => {
      const loppuselvitysPage = LoppuselvitysPage(page)
      await hakujenHallintaPage.navigateToLoppuselvitys(avustushakuID)
      await loppuselvitysPage.sendLoppuselvitys(2)
      await expectEmailCounts(getLoppuselvitysEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 1],
      ])

      await loppuselvitysPage.navigateToLoppuselvitysTab(avustushakuID, accepted)
      const loppuselvitysUrl = await loppuselvitysPage.getSelvitysFormUrl()
      await submitSelvitys(page, loppuselvitysUrl, 'loppu')

      await hakujenHallintaPage.navigateToLoppuselvitys(avustushakuID)
      await loppuselvitysPage.sendLoppuselvitys(1)
      await expectEmailCounts(getLoppuselvitysEmails, [
        [accepted, 1],
        [rejected, 0],
        [acceptedLater, 2],
      ])
    })
  }
)
