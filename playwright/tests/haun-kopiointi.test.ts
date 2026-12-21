import { test, expect } from '@playwright/test'

import { defaultValues } from '../fixtures/defaultValues'
import { HakujenHallintaPage } from '../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { PaatosPage } from '../pages/virkailija/hakujen-hallinta/PaatosPage'
import { waitForSaveWithError } from '../pages/virkailija/hakujen-hallinta/CommonHakujenHallintaPage'

defaultValues('Copying haku', async ({ page }) => {
  const hakujenHallinta = new HakujenHallintaPage(page)
  const avustushakuID = await hakujenHallinta.copyEsimerkkihaku()

  const valiselvitysTitle = 'Muokattu väliselvityksen otsikko'
  const loppuselvitysTitle = 'Muokattu loppuselvityksen otsikko'

  await setValiselvitysTitleTo(hakujenHallinta, valiselvitysTitle)
  await setLoppuselvitysTitleTo(hakujenHallinta, loppuselvitysTitle)
  const paatosPage = PaatosPage(hakujenHallinta.page)
  await paatosPage.navigateTo(avustushakuID)
  await paatosPage.locators.yleisOhjeCheckbox.check()
  await waitForSaveWithError(page)

  await hakujenHallinta.navigate(avustushakuID)
  const copiedHakuID = await hakujenHallinta.copyCurrentHaku()

  await test.step('väliselvitys title is copied to the new avustushaku', async () => {
    await expectValiselvitysTitleToBe(hakujenHallinta, valiselvitysTitle)
  })

  await test.step('loppuselvitys title is copied to the new avustushaku', async () => {
    await expectLoppuselvitysTitleToBe(hakujenHallinta, loppuselvitysTitle)
  })
  await test.step('Yleisohje liite is not copied to the new avustushaku', async () => {
    const paatosPage = PaatosPage(hakujenHallinta.page)
    await paatosPage.navigateTo(copiedHakuID)
    await expect(paatosPage.locators.yleisOhjeCheckbox).not.toBeChecked()
  })

  await test.step('Oikaisuvaatimusosoitus 3a is selected automatically with its newest version', async () => {
    const paatosPage = PaatosPage(hakujenHallinta.page)
    await paatosPage.navigateTo(copiedHakuID)
    await expect(paatosPage.locators.oikaisuvaatimus3aCheckbox).toBeChecked()
    await expect(paatosPage.locators.oikaisuvaatimus3aVersion2026).toBeChecked()
  })

  await test.step('Vakioehdot matching the erityisavustus haku type are selected automatically', async () => {
    const paatosPage = PaatosPage(hakujenHallinta.page)
    await paatosPage.navigateTo(copiedHakuID)
    await expect(paatosPage.locators.hankeavustusVakioehdotCheckbox).toBeChecked()
    await expect(paatosPage.locators.yleisavustusVakioehdotCheckbox).not.toBeChecked()
    await expect(paatosPage.locators.vakioehdotHakuTypeWarning).toBeHidden()
  })

  await test.step('Vakioehdot matching the yleisavustus haku type are selected automatically', async () => {
    const haunTiedotPage = await hakujenHallinta.navigate(copiedHakuID)
    await expect(page.locator('#set-haku-type-yleisavustus')).toBeEnabled()
    await expect(haunTiedotPage.locators.vakioehdotHakuTypeWarning).toBeHidden()
    await page.locator('#set-haku-type').getByText('Yleisavustus', { exact: true }).click()
    await expect(page.locator('#set-haku-type-yleisavustus')).toBeChecked()
    await waitForSaveWithError(page)
    await expect(haunTiedotPage.locators.vakioehdotHakuTypeWarning).toHaveText(
      'Huom! Päätös-välilehdellä valitut vakioehdot eivät vastaa avustuslajia. Tarkista valinta.'
    )
    const yleisavustusCopyID = await hakujenHallinta.copyCurrentHaku()
    const paatosPage = PaatosPage(hakujenHallinta.page)
    await paatosPage.navigateTo(yleisavustusCopyID)
    await expect(paatosPage.locators.yleisavustusVakioehdotCheckbox).toBeChecked()
    await expect(paatosPage.locators.hankeavustusVakioehdotCheckbox).not.toBeChecked()
    await expect(paatosPage.locators.vakioehdotHakuTypeWarning).toBeHidden()
    await hakujenHallinta.navigate(copiedHakuID)
  })

  await test.step('Päätös tab warns while the selected vakioehdot do not match the haku type', async () => {
    const paatosPage = PaatosPage(hakujenHallinta.page)
    await paatosPage.navigateTo(copiedHakuID)
    await expect(paatosPage.locators.hankeavustusVakioehdotCheckbox).toBeChecked()
    await expect(paatosPage.locators.vakioehdotHakuTypeWarning).toHaveText(
      'Huom! Valitut vakioehdot eivät vastaa haun avustuslajia (yleisavustus). Tarkista valinta.'
    )
    await paatosPage.locators.yleisavustusVakioehdotCheckbox.check()
    await waitForSaveWithError(page)
    await expect(paatosPage.locators.vakioehdotHakuTypeWarning).toBeHidden()
    const haunTiedotPage = await hakujenHallinta.navigate(copiedHakuID)
    await expect(page.locator('#set-haku-type-yleisavustus')).toBeChecked()
    await expect(haunTiedotPage.locators.vakioehdotHakuTypeWarning).toBeHidden()
  })

  await test.step('changing väliselvitys and loppuselvitys on the copied avustushaku does not change the original selvitys values', async () => {
    await setValiselvitysTitleTo(hakujenHallinta, `Uudelleen ${valiselvitysTitle.toLowerCase()}`)
    await setLoppuselvitysTitleTo(hakujenHallinta, `Uudelleen ${loppuselvitysTitle.toLowerCase()}`)

    await hakujenHallinta.navigate(avustushakuID)

    await expectValiselvitysTitleToBe(hakujenHallinta, valiselvitysTitle)
    await expectLoppuselvitysTitleToBe(hakujenHallinta, loppuselvitysTitle)
  })
})

async function expectLoppuselvitysTitleToBe(page: HakujenHallintaPage, title: string) {
  const tab = await page.commonHakujenHallinta.switchToLoppuselvitysTab()
  await expect(tab.getSelvitysTitleFi()).toHaveText(title)
}

async function expectValiselvitysTitleToBe(page: HakujenHallintaPage, title: string) {
  const tab = await page.commonHakujenHallinta.switchToValiselvitysTab()
  await expect(tab.getSelvitysTitleFi()).toHaveText(title)
}

async function setValiselvitysTitleTo(page: HakujenHallintaPage, title: string) {
  const tab = await page.commonHakujenHallinta.switchToValiselvitysTab()
  await tab.setSelvitysTitleFi(title)
}

async function setLoppuselvitysTitleTo(page: HakujenHallintaPage, title: string) {
  const tab = await page.commonHakujenHallinta.switchToLoppuselvitysTab()
  await tab.setSelvitysTitleFi(title)
}
