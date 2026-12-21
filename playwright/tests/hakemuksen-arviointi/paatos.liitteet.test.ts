import { blob as blobConsumer } from 'node:stream/consumers'
import { expect, Locator } from '@playwright/test'
import { muutoshakemusTest as test } from '../../fixtures/muutoshakemusTest'
import { HakemustenArviointiPage } from '../../pages/virkailija/hakemusten-arviointi/hakemustenArviointiPage'
import { getPdfFirstPageTextContent } from '../../utils/pdfUtil'
import { PaatosPage } from '../../pages/virkailija/hakujen-hallinta/PaatosPage'
import { HakujenHallintaPage } from '../../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { waitForSave } from '../../pages/virkailija/hakujen-hallinta/CommonHakujenHallintaPage'
import type { Blob } from 'node:buffer'
import { createJotpaCodes } from '../../fixtures/JotpaTest'
import { VIRKAILIJA_URL } from '../../utils/constants'
import { HakijaPaatosPage } from '../../pages/hakija/HakijaPaatosPage'
import { setPaatosTemplateVersion } from '../../utils/hakemus'
import { prod2020Hakulomake } from '../../fixtures/hakulomakkeet'

test.use({ hakulomake: prod2020Hakulomake })

async function downloadPdfFromLocator(locator: Locator): Promise<Blob> {
  const downloadPromise = locator.page().waitForEvent('download')
  await locator.click()
  const download = await downloadPromise
  return await blobConsumer(await download.createReadStream())
}

test.extend({
  avustushakuName: async ({}, use) => await use('paatos liitteet test'),
  hakuProps: async ({ hakuProps }, use) => {
    await use({
      ...hakuProps,
      registerNumber: '4/20',
    })
  },
})(
  'paatos liitteet',
  async ({
    page,
    closedAvustushaku: { id: avustushakuID },
    answers,
    ukotettuValmistelija,
    projektikoodi,
  }) => {
    const projectName = answers.projectName
    if (!projectName) {
      throw new Error('projectName must be set in order to accept avustushaku')
    }
    const hakemustenArviointiPage = new HakemustenArviointiPage(page)
    await hakemustenArviointiPage.navigate(avustushakuID)
    const hakemusID = await hakemustenArviointiPage.acceptAvustushaku({
      avustushakuID,
      projectName,
      projektikoodi,
      paatoksenPerustelut: 'Timanttinen hakemus, ei voi muuta sanoa kun hattua nostaa!',
    })
    await hakemustenArviointiPage.navigate(avustushakuID)
    await hakemustenArviointiPage.selectValmistelijaForHakemus(hakemusID, ukotettuValmistelija)

    const paatosPage = PaatosPage(page)
    await paatosPage.navigateTo(avustushakuID)

    const { yleisOhjeCheckbox, yleisOhjeLiite, pakoteOhjeCheckbox, jotpaOhjeCheckbox } =
      paatosPage.locators
    await test.step('only the newest yleisohje version is shown, with a note', async () => {
      await expect(yleisOhjeLiite).toHaveCount(1)
      await expect(yleisOhjeLiite).toHaveValue('_2026-08')
      await expect(yleisOhjeLiite).toBeDisabled()
      await expect(yleisOhjeLiite).not.toBeChecked()
      await expect(
        page.getByText('(Ei käytössä 1.1.2027 alkaen avautuvissa hauissa)')
      ).toBeVisible()
    })
    await test.step('vakioehdot heading is shown', async () => {
      await expect(
        page.getByRole('heading', { name: 'Valtionavustusten vakioehdot' })
      ).toBeVisible()
    })
    await test.step('add yleisohje to paatos', async () => {
      await expect(yleisOhjeCheckbox).not.toBeChecked()
      await yleisOhjeCheckbox.click()
      await expect(yleisOhjeCheckbox).toBeChecked()
      await hakemustenArviointiPage.waitForSave()
      await expect(yleisOhjeLiite).toBeEnabled()
      await expect(yleisOhjeLiite).toBeChecked()
    })
    await test.step('pakote ohje is enabled by default', async () => {
      await expect(pakoteOhjeCheckbox).toBeChecked()
    })
    await test.step('JOTPA ohje is not enabled by default', async () => {
      await expect(jotpaOhjeCheckbox).not.toBeChecked()
    })

    await test.step('ratkaisija and esittelijä fields show prefixes outside the editable text', async () => {
      const {
        ratkaisija,
        ratkaisijaLabel,
        ratkaisijaSv,
        esittelija,
        esittelijaSv,
        ratkaisijaPrefix,
        ratkaisijaSvPrefix,
        esittelijaPrefix,
        esittelijaSvPrefix,
      } = paatosPage.locators
      await expect(ratkaisijaLabel).toHaveText(/^Ratkaisija/)
      await expect(ratkaisijaPrefix).toHaveText('Ratkaisija:')
      await expect(ratkaisijaSvPrefix).toHaveText('Beslutsfattare:')
      await expect(esittelijaPrefix).toHaveText('Esittelijä:')
      await expect(esittelijaSvPrefix).toHaveText('Föredragande:')
      await expect(ratkaisijaSv).toHaveValue('')
      await expect(esittelijaSv).toHaveValue('')
      await expect(ratkaisija).toHaveAttribute('placeholder', 'titteli etunimi sukunimi')
      await expect(esittelijaSv).toHaveAttribute('placeholder', 'titteli etunimi sukunimi')

      await ratkaisija.pressSequentially('Riikka')
      await expect(ratkaisija).toHaveValue('Riikka')
      await ratkaisija.press('ControlOrMeta+a')
      await ratkaisija.press('Backspace')
      await expect(ratkaisija).toHaveValue('')
      await expect(ratkaisijaPrefix).toBeVisible()

      await expect(esittelija).toHaveValue('')
    })

    await test.step('add ratkaisija ja esittelijä to paatos', async () => {
      await paatosPage.locators.ratkaisija.fill('opetusneuvos Jussi Joutsen, yksikön päällikkö')
      await paatosPage.locators.esittelija.fill('opetusneuvos Esko Euroopanmajava')
      await waitForSave(page)
    })

    await test.step('make sure link to yleisohje is in paatos', async () => {
      const haunTiedotPage = await paatosPage.common.switchToHaunTiedotTab()
      await haunTiedotPage.resolveAvustushaku()
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.sendPaatos()
      await paatosPage.navigateToLatestHakijaPaatos(hakemusID)

      const yleisohjeLink = page.locator('a').locator('text=Valtionavustusten yleisohje')
      const href = '/liitteet/va_yleisohje_2026-08_fi.pdf'
      expect(await yleisohjeLink.getAttribute('href')).toBe(href)

      await test.step('Make sure user can download yleisohje PDF', async () => {
        const blob = await downloadPdfFromLocator(yleisohjeLink)
        const pdfText = await getPdfFirstPageTextContent(blob)
        expect(pdfText).toContain('3.8.2026')
        expect(pdfText).toContain('YLEISOHJE')
      })
    })

    await test.step('ratkaisija ja esittelijä are in paatos', async () => {
      const hakijaPaatosPage = HakijaPaatosPage(page)
      await expect(hakijaPaatosPage.ratkaisijaJaEsittelijaTitle).toHaveText(
        'Ratkaisija ja esittelijä'
      )
      await expect(hakijaPaatosPage.ratkaisijaJaEsittelijaNimet).toHaveText([
        'Ratkaisija: opetusneuvos Jussi Joutsen, yksikön päällikkö',
        'Esittelijä: opetusneuvos Esko Euroopanmajava',
      ])
    })

    await test.step('make sure JOTPA yleisohje is not visible', async () => {
      const yleisohjeLink = page.locator('a').locator('text=JOTPA: Valtionavustusten vakioehdot')
      await expect(yleisohjeLink).not.toBeVisible()
    })

    await test.step('make sure pakoteohje is in paatos', async () => {
      const pakoteohjeLink = page
        .locator('a')
        .locator('text=Pakotteiden huomioon ottaminen valtionavustustoiminnassa')
      const blob = await downloadPdfFromLocator(pakoteohjeLink)
      const pdfText = await getPdfFirstPageTextContent(blob)
      expect(pdfText).toContain('Pakotteiden huomioon ottaminen valtionavustustoiminnassa')
    })

    await test.step('paatos page matches snapshot', async () => {
      await expect(page).toHaveScreenshot({
        fullPage: true,
        maxDiffPixelRatio: 0.05,
      })
    })

    await test.step('uncheck pakoteohje', async () => {
      await paatosPage.editPaatos(avustushakuID, async () => {
        await expect(yleisOhjeCheckbox).toBeChecked()
        await expect(pakoteOhjeCheckbox).toBeChecked()
        await pakoteOhjeCheckbox.click()
        await expect(pakoteOhjeCheckbox).not.toBeChecked()
      })
    })
    await setPaatosTemplateVersion(page.request, hakemusID, 1)
    await test.step('pakoteohje gets removed after recreating and sending paatokset', async () => {
      await paatosPage.recreatePaatokset()
      await paatosPage.resendPaatokset()
      await paatosPage.navigateToLatestHakijaPaatos(hakemusID)

      const yleisohjeLink = page.locator('a').locator('text=Valtionavustusten yleisohje')
      await expect(yleisohjeLink).toBeVisible()
      const pakoteohjeLink = page
        .locator('a')
        .locator('text=Pakotteiden huomioon ottaminen valtionavustustoiminnassa')
      await expect(pakoteohjeLink).toBeHidden()
    })
    await test.step('recreated paatos keeps its template version', async () => {
      const hakijaPaatosPage = HakijaPaatosPage(page)
      await expect(hakijaPaatosPage.lisatietojaTitle).toHaveText('Lisätietoja')
      await expect(hakijaPaatosPage.lisatietojaNimet).toHaveText([
        'Ratkaisija: opetusneuvos Jussi Joutsen, yksikön päällikkö',
        'Esittelijä: opetusneuvos Esko Euroopanmajava',
      ])
      await expect(hakijaPaatosPage.ratkaisijaJaEsittelijaTitle).toBeHidden()

      await page.goto(`${VIRKAILIJA_URL}/paatos/avustushaku/${avustushakuID}/hakemus/${hakemusID}`)
      await expect(hakijaPaatosPage.lisatietojaTitle).toHaveText('Lisätietoja')
      await expect(hakijaPaatosPage.ratkaisijaJaEsittelijaTitle).toBeHidden()
    })
    await test.step('editor does not add prefixes when haku has a v1 paatos', async () => {
      const { ratkaisija, ratkaisijaLabel, esittelija, ratkaisijaPrefix, esittelijaPrefix } =
        paatosPage.locators
      await paatosPage.editPaatos(avustushakuID, async () => {
        await expect(ratkaisijaLabel).toHaveText(/^Johtaja/)
        await expect(ratkaisijaPrefix).toBeHidden()
        await expect(esittelijaPrefix).toBeHidden()
        await ratkaisija.fill('opetusneuvos Jussi Joutsen')
        await esittelija.fill('')
        await expect(ratkaisija).toHaveValue('opetusneuvos Jussi Joutsen')
        await expect(esittelija).toHaveValue('')
      })
      await page.goto(`${VIRKAILIJA_URL}/paatos/avustushaku/${avustushakuID}/hakemus/${hakemusID}`)
      await expect(HakijaPaatosPage(page).lisatietojaNimet).toHaveText([
        'opetusneuvos Jussi Joutsen',
        '',
      ])
    })
  }
)

test.extend({
  avustushakuName: async ({}, use) => await use('Jotpa paatos liitteet test'),
  codes: async ({ page }, use) => {
    const codes = await createJotpaCodes(page)
    await use(codes)
  },
  hakuProps: async ({ hakuProps }, use) => {
    await use({
      ...hakuProps,
      registerNumber: '4/20',
    })
  },
})(
  'Jotpa paatos liitteet',
  async ({
    page,
    closedAvustushaku: { id: avustushakuID },
    answers,
    ukotettuValmistelija,
    projektikoodi,
  }) => {
    const projectName = answers.projectName
    if (!projectName) {
      throw new Error('projectName must be set in order to accept avustushaku')
    }
    const hakemustenArviointiPage = new HakemustenArviointiPage(page)
    await hakemustenArviointiPage.navigate(avustushakuID)
    const hakemusID = await hakemustenArviointiPage.acceptAvustushaku({
      avustushakuID,
      projectName,
      projektikoodi,
      paatoksenPerustelut: 'Timanttinen hakemus, ei voi muuta sanoa kun hattua nostaa!',
    })
    const kayttotarkoitus = 'Tarkoitus olisi olla käyttämättä koko summaa Alkoon'
    await hakemustenArviointiPage.navigate(avustushakuID)
    await hakemustenArviointiPage.selectValmistelijaForHakemus(hakemusID, ukotettuValmistelija)

    const paatosPage = PaatosPage(page)
    await paatosPage.navigateTo(avustushakuID)

    await test.step('When JOTPA vakioehdot is added and päätös is created', async () => {
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.locators.kayttotarkoitus.fill(kayttotarkoitus)
      await Promise.all([paatosPage.locators.jotpaOhjeCheckbox.click(), waitForSave(page)])
      const haunTiedotPage = await paatosPage.common.switchToHaunTiedotTab()
      await haunTiedotPage.resolveAvustushaku()
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.sendPaatos()

      await test.step('And user navigates to päätös page', async () => {
        await paatosPage.navigateToLatestHakijaPaatos(hakemusID)

        await test.step('JOTPA yleisohje is visible', async () => {
          const yleisohjeLink = page
            .locator('a')
            .locator('text=JOTPA: Valtionavustusten vakioehdot')
          await expect(yleisohjeLink).toBeVisible()
        })
        await test.step('VA yleisohje is not visible', async () => {
          const yleisohjeLink = page.locator('a').locator('text=Valtionavustusten yleisohje')
          await expect(yleisohjeLink).not.toBeVisible()
        })
        await test.step('Käyttötarkoitus is not visible', async () => {
          await expect(page.getByText(kayttotarkoitus)).toHaveCount(0)
        })
        await test.step('PDF contains Jotpa yleisohje', async () => {
          const pdfLink = page.getByText('JOTPA: Valtionavustusten vakioehdot')
          const blob = await downloadPdfFromLocator(pdfLink)
          const pdfText = await getPdfFirstPageTextContent(blob)
          expect(pdfText).toContain('1.3.2024')
          expect(pdfText).toContain('Jatkuvan oppimisen ja työllisyyden palvelukeskus')
        })
        await test.step('JOTPA paatos matches snapshot', async () => {
          await expect(page).toHaveScreenshot({
            fullPage: true,
            maxDiffPixelRatio: 0.05,
          })
        })
      })
    })

    await test.step('Copying a JOTPA haku preselects JOTPA vakioehdot', async () => {
      const hakujenHallintaPage = new HakujenHallintaPage(page)
      await hakujenHallintaPage.navigate(avustushakuID)
      const copiedHakuID = await hakujenHallintaPage.copyCurrentHaku()
      await paatosPage.navigateTo(copiedHakuID)
      await expect(paatosPage.locators.jotpaOhjeCheckbox).toBeChecked()
      await expect(paatosPage.locators.hankeavustusVakioehdotCheckbox).not.toBeChecked()
    })
  }
)

test.extend({
  avustushakuName: async ({}, use) => await use('old yleisohje version test'),
  hakuProps: async ({ hakuProps }, use) => {
    await use({
      ...hakuProps,
      registerNumber: '4/20',
    })
  },
})(
  'grant with old yleisohje version stored in database shows newest version',
  async ({
    page,
    closedAvustushaku: { id: avustushakuID },
    answers,
    ukotettuValmistelija,
    projektikoodi,
  }) => {
    const projectName = answers.projectName
    if (!projectName) {
      throw new Error('projectName must be set in order to accept avustushaku')
    }
    const hakemustenArviointiPage = new HakemustenArviointiPage(page)
    await hakemustenArviointiPage.navigate(avustushakuID)
    const hakemusID = await hakemustenArviointiPage.acceptAvustushaku({
      avustushakuID,
      projectName,
      projektikoodi,
      paatoksenPerustelut: 'Timanttinen hakemus, ei voi muuta sanoa kun hattua nostaa!',
    })
    await hakemustenArviointiPage.navigate(avustushakuID)
    await hakemustenArviointiPage.selectValmistelijaForHakemus(hakemusID, ukotettuValmistelija)

    const paatosPage = PaatosPage(page)
    await paatosPage.navigateTo(avustushakuID)

    const { yleisOhjeCheckbox } = paatosPage.locators
    const newestVersionRadio = page.locator('[data-liite=va_yleisohje][value="_2026-08"]')

    await test.step('select yleisohje to save it to database', async () => {
      await yleisOhjeCheckbox.click()
      await expect(yleisOhjeCheckbox).toBeChecked()
      await hakemustenArviointiPage.waitForSave()
      await expect(newestVersionRadio).toBeChecked()
    })

    await test.step('inject old yleisohje version via API to simulate legacy data', async () => {
      const hakuDataResponse = await page.request.get(
        `${VIRKAILIJA_URL}/api/avustushaku/${avustushakuID}`
      )
      const hakuData = await hakuDataResponse.json()
      const avustushaku = hakuData.avustushaku

      const modifiedDecision = {
        ...avustushaku.decision,
        liitteet: avustushaku.decision.liitteet.map(
          (liite: { group: string; id: string; version: string }) => {
            if (liite.id === 'va_yleisohje') {
              return { ...liite, version: '_2021-05' }
            }
            return liite
          }
        ),
      }

      await page.request.post(`${VIRKAILIJA_URL}/api/avustushaku/${avustushakuID}`, {
        data: { ...avustushaku, decision: modifiedDecision },
      })
    })

    await test.step('reload page and verify old version is shown but newest is enabled', async () => {
      await paatosPage.navigateTo(avustushakuID)
      await expect(yleisOhjeCheckbox).toBeChecked()

      const oldVersionRadio = page.locator('[data-liite=va_yleisohje][value="_2021-05"]')
      await expect(oldVersionRadio).toBeChecked()
      await expect(newestVersionRadio).not.toBeChecked()
      await expect(newestVersionRadio).toBeEnabled()
    })

    await test.step('only the selected old version and the newest are shown, old one disabled', async () => {
      const shownVersions = page.locator('[data-liite=va_yleisohje]')
      await expect(shownVersions).toHaveCount(2)
      await expect(page.locator('[data-liite=va_yleisohje][value="_2021-05"]')).toBeDisabled()
    })

    await test.step('user can switch to newest version and decision PDF uses it', async () => {
      await newestVersionRadio.click()
      await hakemustenArviointiPage.waitForSave()
      await expect(newestVersionRadio).toBeChecked()

      const haunTiedotPage = await paatosPage.common.switchToHaunTiedotTab()
      await haunTiedotPage.resolveAvustushaku()
      await paatosPage.navigateTo(avustushakuID)
      await paatosPage.sendPaatos()
      await paatosPage.navigateToLatestHakijaPaatos(hakemusID)

      const yleisohjeLink = page.locator('a').locator('text=Valtionavustusten yleisohje')
      const href = '/liitteet/va_yleisohje_2026-08_fi.pdf'
      expect(await yleisohjeLink.getAttribute('href')).toBe(href)
    })
  }
)
