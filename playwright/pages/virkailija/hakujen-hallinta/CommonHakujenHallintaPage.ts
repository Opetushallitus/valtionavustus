import { expect, Locator, Page } from '@playwright/test'
import { MaksatuksetPage } from './maksatuksetPage'
import { HakulomakePage } from './HakulomakePage'
import { PaatosPage } from './PaatosPage'
import { ValiselvitysPage } from './ValiselvitysPage'
import { LoppuselvitysPage } from './LoppuselvitysPage'
import { HaunTiedotPage } from './HaunTiedotPage'

export const saveStatusTestId = 'save-status'

export async function waitForSave(page: Page) {
  await expect(
    page.getByTestId(saveStatusTestId).getByText('Kaikki tiedot tallennettu')
  ).toBeVisible({ timeout: 10000 })
}
export async function waitForAvustushakuReady(page: Page) {
  const saveStatus = page.getByTestId(saveStatusTestId)
  await expect(saveStatus.getByText('Ladataan tietoja')).toBeHidden({ timeout: 10000 })
  await expect(saveStatus.getByText('Tallennetaan')).toBeHidden({ timeout: 10000 })
}
export async function waitForSaveWithError(page: Page) {
  await expect(
    page.getByTestId(saveStatusTestId).getByText('Jossain kentässä puutteita. Tarkasta arvot.')
  ).toBeVisible({ timeout: 10000 })
}

export const CommonHakujenHallintaPage = (page: Page) => {
  const hakuListingTableLocators = () => {
    const hakuList = page.locator('#haku-listing')
    const hakuListHeader = hakuList.locator('thead')
    const hakuRows = hakuList.locator('tbody tr')
    const baseTableLocators = (columnTestId: string) => ({
      cellValue: (trTestId: string) => hakuList.getByTestId(trTestId).getByTestId(columnTestId),
      cellValues: () => hakuRows.getByTestId(columnTestId).allInnerTexts(),
      sort: page.getByTestId(`sort-button-${columnTestId}`),
    })
    return {
      hakuList,
      hakuRows,
      avustushaku: {
        ...baseTableLocators('avustushaku'),
        input: page.locator('[placeholder="Avustushaku"]'),
      },
      tila: {
        ...baseTableLocators('status'),
        toggle: hakuListHeader.getByRole('button', { name: 'Tila', exact: true }),
        uusiCheckbox: hakuListHeader.getByRole('checkbox', { name: /Uusi/ }),
      },
      vaihe: {
        ...baseTableLocators('phase'),
        toggle: hakuListHeader.getByRole('button', { name: 'Vaihe', exact: true }),
        kiinniCheckbox: hakuListHeader.getByRole('checkbox', { name: /Kiinni/ }),
      },
      hakuaika: {
        ...baseTableLocators('hakuaika'),
        toggle: hakuListHeader.getByRole('button', { name: 'Hakuaika', exact: true }),
        clear: page.locator('[aria-label="Tyhjennä hakuaika rajaukset"]'),
        hakuaikaStart: page.locator(
          '[aria-label="Rajaa avustushaut niihin joiden hakuaika alkaa päivämääränä tai sen jälkeen"] input'
        ),
        hakuaikaEnd: page.locator(
          '[aria-label="Rajaa avustushaut niihin joiden hakuaika päättyy päivämääränä tai sitä ennen"] input'
        ),
      },
      paatos: baseTableLocators('paatos'),
      valiselvitykset: baseTableLocators('valiselvitykset'),
      loppuselvitykset: baseTableLocators('loppuselvitykset'),
      vastuuvalmistelija: baseTableLocators('valmistelija'),
      muutoshakukelpoinen: baseTableLocators('muutoshakukelpoinen'),
      maksatukset: baseTableLocators('maksatukset'),
      kayttoaikaAlkaa: baseTableLocators('kayttoaikaAlkaa'),
      kayttoaikaPaattyy: baseTableLocators('kayttoaikaPaattyy'),
      jaossaOllutSumma: baseTableLocators('jaossaOllutSumma'),
      maksettuSumma: baseTableLocators('maksettuSumma'),
      budjetti: baseTableLocators('budjetti'),
    }
  }
  const tabLocators = {
    haunTiedot: page.getByTestId('haun-tiedot-välilehti'),
    hakulomake: page.getByTestId('hakulomake-välilehti'),
    paatos: page.getByTestId('päätös-välilehti'),
    valiselvitys: page.getByTestId('väliselvitys-välilehti'),
    loppuselvitys: page.getByTestId('loppuselvitys-välilehti'),
    maksatukset: page.locator('#editor-subtab-selector').getByRole('link', { name: 'Maksatukset' }),
  }
  const locators = {
    hakuListingTable: hakuListingTableLocators(),
    tabs: tabLocators,
    loadingAvustushaku: page.getByTestId(saveStatusTestId).locator('text=Ladataan tietoja'),
    savingToast: page.getByTestId(saveStatusTestId),
  }
  async function openEditorTab(tab: Locator) {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page', { timeout: 10000 })
  }
  async function switchToMaksatuksetTab() {
    await openEditorTab(tabLocators.maksatukset)
    return MaksatuksetPage(page)
  }
  async function switchToHaunTiedotTab() {
    await openEditorTab(tabLocators.haunTiedot)
    const haunTiedotPage = HaunTiedotPage(page)
    await expect(haunTiedotPage.locators.registerNumber).toBeVisible()
    return haunTiedotPage
  }
  async function switchToHakulomakeTab() {
    await openEditorTab(tabLocators.hakulomake)
    const hakulomakePage = HakulomakePage(page)
    await hakulomakePage.waitFormToBeLoaded()
    return hakulomakePage
  }
  async function switchToPaatosTab() {
    await openEditorTab(tabLocators.paatos)
    return PaatosPage(page)
  }
  async function switchToValiselvitysTab() {
    await openEditorTab(tabLocators.valiselvitys)
    await expect(page.getByRole('heading', { name: 'Väliselvityslomake' })).toBeVisible()
    return ValiselvitysPage(page)
  }
  async function switchToLoppuselvitysTab() {
    await openEditorTab(tabLocators.loppuselvitys)
    await expect(page.getByRole('heading', { name: 'Loppuselvityslomake' })).toBeVisible()
    return LoppuselvitysPage(page)
  }
  async function waitForSave() {
    await expect(
      page.getByTestId(saveStatusTestId).locator('text="Kaikki tiedot tallennettu"')
    ).toBeVisible({ timeout: 10000 })
  }
  async function waitUntilAvustushakuReady() {
    await waitForAvustushakuReady(page)
  }
  return {
    locators,
    switchToHaunTiedotTab,
    switchToMaksatuksetTab,
    switchToHakulomakeTab,
    switchToPaatosTab,
    switchToValiselvitysTab,
    switchToLoppuselvitysTab,
    waitForAvustushakuReady: waitUntilAvustushakuReady,
    waitForSave,
  }
}
