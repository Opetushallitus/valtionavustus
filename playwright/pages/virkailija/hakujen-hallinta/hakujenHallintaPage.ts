import { expect, Locator, Page, test } from '@playwright/test'
import moment from 'moment'
import fs from 'fs/promises'
import path from 'path'

import { navigate } from '../../../utils/navigate'
import { expectQueryParameter } from '../../../utils/util'
import { VaCodeValues, Field } from '../../../utils/types'
import { addFieldsToHakemusJson } from '../../../utils/hakemus-json'
import { VIRKAILIJA_URL } from '../../../utils/constants'
import { Talousarviotili } from '../../../../va-virkailija/web/va/koodienhallinta-page/types'
import { HakulomakePage } from './HakulomakePage'
import {
  CommonHakujenHallintaPage,
  saveStatusTestId,
  waitForAvustushakuReady,
  waitForSave,
} from './CommonHakujenHallintaPage'
import { ValiselvitysPage } from './ValiselvitysPage'
import { LoppuselvitysPage } from './LoppuselvitysPage'
import { HaunTiedotPage } from './HaunTiedotPage'

interface Raportointivelvoite {
  raportointilaji: string
  maaraaika: string
  ashaTunnus: string
  lisatiedot?: string
}

export interface HakuProps {
  avustushakuName: string
  randomName: string
  registerNumber: string
  hallinoiavustuksiaRegisterNumber?: string
  vaCodes: VaCodeValues
  hakuaikaStart: Date
  hakuaikaEnd: Date
  arvioituMaksupaiva?: Date
  lainsaadanto: string[]
  hankkeenAlkamispaiva: string
  hankkeenPaattymispaiva: string
  selectionCriteria: string[]
  raportointivelvoitteet: Raportointivelvoite[]
  hakemusFields: Field[]
  jaossaOlevaSumma?: number
  installment?: Installment
  talousarviotili: Omit<Talousarviotili, 'id' | 'migrated-from-not-normalized-ta-tili' | 'deleted'>
  valiselvitysDeadline?: string
  loppuselvitysDeadline?: string
  decisionDate?: string
  muutoshakuKelpoinen?: boolean
}

export enum Installment {
  OneInstallment,
  MultipleInstallments,
}

const dateFormat = 'D.M.YYYY H.mm'
const formatDate = (date: Date | moment.Moment) => moment(date).format(dateFormat)
const formatDateOnly = (date: Date | moment.Moment) => moment(date).format('D.M.YYYY')
export const parseDate = (input: string) => moment(input, dateFormat).toDate()

export const hakuPath = (avustushakuID: number) =>
  `/admin/haku-editor/?avustushaku=${avustushakuID}`

export class HakujenHallintaPage {
  readonly page: Page
  readonly valiselvitysUpdatedAt: Locator
  readonly loppuselvitysUpdatedAt: Locator
  readonly loadingAvustushaku: Locator
  readonly commonHakujenHallinta: ReturnType<typeof CommonHakujenHallintaPage>
  readonly locators: {
    otantatarkastus: {
      enableRadio: Locator
      disableRadio: Locator
      backfillConfirmModal: Locator
      backfillConfirmButton: Locator
      backfillCancelButton: Locator
    }
  }

  constructor(page: Page) {
    this.page = page
    this.valiselvitysUpdatedAt = this.page.locator('#valiselvitysUpdatedAt')
    this.loppuselvitysUpdatedAt = this.page.locator('#loppuselvitysUpdatedAt')
    this.loadingAvustushaku = this.page
      .getByTestId(saveStatusTestId)
      .locator('text=Ladataan tietoja')
    this.commonHakujenHallinta = CommonHakujenHallintaPage(this.page)
    this.locators = {
      otantatarkastus: {
        enableRadio: page.getByText('Otantatarkastus', { exact: true }),
        disableRadio: page.getByText('2-vaiheinen tarkastus', { exact: true }),
        backfillConfirmModal: page.getByTestId('backfill-confirm-modal'),
        backfillConfirmButton: page.getByTestId('backfill-confirm-button'),
        backfillCancelButton: page.getByTestId('backfill-cancel-button'),
      },
    }
  }

  async navigateFromHeader() {
    await this.page.locator(`text="Hakujen hallinta"`).click()
    await this.page.waitForURL(/\/admin\/haku-editor\//)
  }

  async navigateTo(path: string) {
    await navigate(this.page, path)
  }

  async navigate(avustushakuID: number) {
    await this.navigateTo(hakuPath(avustushakuID))
    return HaunTiedotPage(this.page)
  }

  async navigateToDefaultAvustushaku() {
    await this.navigateTo(hakuPath(1))
    return HaunTiedotPage(this.page)
  }

  async navigateToValiselvitys(avustushakuID: number) {
    await this.navigateTo(`/admin/valiselvitys/?avustushaku=${avustushakuID}`)
    return ValiselvitysPage(this.page)
  }

  async navigateToLoppuselvitys(avustushakuID: number) {
    await this.navigateTo(`/admin/loppuselvitys/?avustushaku=${avustushakuID}`)
    return LoppuselvitysPage(this.page)
  }

  async navigateToFormEditor(avustushakuID: number) {
    await this.navigateTo(`/admin/form-editor/?avustushaku=${avustushakuID}`)
    const formEditorPage = HakulomakePage(this.page)
    await formEditorPage.waitFormToBeLoaded()
    return formEditorPage
  }

  async switchToValiselvitysTab() {
    await this.page.getByTestId('väliselvitys-välilehti').click()
    return ValiselvitysPage(this.page)
  }

  async switchToLoppuselvitysTab() {
    await this.page.getByTestId('loppuselvitys-välilehti').click()
    await expect(this.page.getByRole('heading', { name: 'Loppuselvityslomake' })).toBeVisible()
    return LoppuselvitysPage(this.page)
  }

  async switchToHakulomakeTab() {
    await this.page.getByTestId('hakulomake-välilehti').click()
    return HakulomakePage(this.page)
  }

  async waitForSave() {
    await waitForSave(this.page)
  }

  async copyCurrentHaku(): Promise<number> {
    return await test.step('Copy current avustushaku', async () => {
      const haunTiedotPage = HaunTiedotPage(this.page)
      const hakuNameFi = haunTiedotPage.locators.hakuName.fi
      const currentHakuTitle = await hakuNameFi.textContent()
      await this.page.locator('a', { hasText: 'Kopioi uuden pohjaksi' }).click()
      await expect(hakuNameFi).toHaveText(`${currentHakuTitle} (kopio)`)
      await expect(hakuNameFi).toBeEnabled()
      const avustushakuID = parseInt(await expectQueryParameter(this.page, 'avustushaku'))
      console.log(`Avustushaku ID: ${avustushakuID}`)
      return avustushakuID
    })
  }

  async copyEsimerkkihaku(): Promise<number> {
    await this.navigate(2)
    return await this.copyCurrentHaku()
  }

  raportointilajiSelector(index: number) {
    return `[id="raportointilaji-dropdown-${index}"]`
  }

  async toggleRaportointilajiSelector(index: number): Promise<string> {
    const selector = `${this.raportointilajiSelector(index)} > div`
    await this.page.click(selector)
    return selector
  }

  async selectRaportointilaji(index: number, raportointilaji: string): Promise<void> {
    await this.toggleRaportointilajiSelector(index)
    await this.page.getByTestId(raportointilaji).click()
  }

  async selectTositelaji(value: 'XE' | 'XB'): Promise<void> {
    await this.page.selectOption('select#document-type', value)
  }

  async fillAvustushaku(hakuProps: HakuProps) {
    const haunTiedotPage = HaunTiedotPage(this.page)
    await waitForAvustushakuReady(this.page)
    await expect(haunTiedotPage.locators.registerNumber).toBeVisible()
    await this.fillAvustushakuWithoutWaitingForSave(hakuProps)
    await haunTiedotPage.common.waitForSave()
  }

  async fillAvustushakuWithoutWaitingForSave({
    avustushakuName,
    registerNumber,
    hallinoiavustuksiaRegisterNumber,
    hakuaikaStart,
    hakuaikaEnd,
    hankkeenAlkamispaiva,
    hankkeenPaattymispaiva,
    selectionCriteria,
    arvioituMaksupaiva,
    lainsaadanto,
    jaossaOlevaSumma,
    raportointivelvoitteet,
    installment,
    talousarviotili,
    vaCodes,
    valiselvitysDeadline,
    loppuselvitysDeadline,
    decisionDate,
    muutoshakuKelpoinen,
  }: HakuProps) {
    await test.step('Fill in avustushaku details', async () => {
      const haunTiedotPage = HaunTiedotPage(this.page)
      const firstTaTili = haunTiedotPage.locators.taTili.tili(0)
      const firstKoulutusaste = firstTaTili.koulutusaste(0)

      if (muutoshakuKelpoinen === true || muutoshakuKelpoinen === false) {
        const radioId = muutoshakuKelpoinen
          ? 'muutoshakukelpoinen_true'
          : 'muutoshakukelpoinen_false'
        await this.page.click(`label[for="${radioId}"]`)
      }

      if (!(await firstTaTili.value.filter({ hasText: talousarviotili.code }).isVisible())) {
        await firstTaTili.input.click()
        await firstTaTili.input.fill(talousarviotili.code)
        const taTiliOption = firstTaTili.option.filter({ hasText: talousarviotili.code }).first()
        await expect(taTiliOption).toBeVisible()
        await expect(taTiliOption).toBeEnabled()
        await this.page.keyboard.press('Tab')
        await this.page.keyboard.press('Enter')
        await expect(firstTaTili.value).toContainText(talousarviotili.code)
        await haunTiedotPage.common.waitForSave()
      }
      if (
        !(await firstKoulutusaste.value.filter({ hasText: 'Ammatillinen koulutus' }).isVisible())
      ) {
        await firstKoulutusaste.input.click()
        await firstKoulutusaste.input.fill('Ammatillinen koulutus')
        const koulutusasteOption = firstKoulutusaste.option
          .filter({ hasText: 'Ammatillinen koulutus' })
          .first()
        await expect(koulutusasteOption).toBeVisible()
        await expect(koulutusasteOption).toBeEnabled()
        await this.page.keyboard.press('Tab')
        await this.page.keyboard.press('Enter')
        await expect(firstKoulutusaste.value).toHaveText('Ammatillinen koulutus')
        await haunTiedotPage.common.waitForSave()
      }

      await haunTiedotPage.locators.status.draft.click()
      await haunTiedotPage.locators.registerNumber.fill(registerNumber)
      if (hallinoiavustuksiaRegisterNumber) {
        await haunTiedotPage.locators.hallinoiavustuksiaRegisterNumber.fill(
          hallinoiavustuksiaRegisterNumber
        )
      }
      await haunTiedotPage.locators.hakuName.fi.fill(avustushakuName)
      await haunTiedotPage.locators.hakuName.sv.fill(avustushakuName + ' på svenska')

      await haunTiedotPage.selectVaCodes(vaCodes)

      if (installment === Installment.MultipleInstallments) {
        await this.page.locator('text=Useampi maksuerä').click()
        await this.page.locator('text=Kaikille avustuksen saajille').click()
        await this.page.locator('select#transaction-account').selectOption('5000')
      }

      await this.selectTositelaji('XE')
      for (let i = 0; i < selectionCriteria.length; i++) {
        await this.page.getByTestId('add-selection-criteria').click()
        await this.page.fill(`#selection-criteria-${i}-fi`, selectionCriteria[i])
        await this.page.fill(`#selection-criteria-${i}-sv`, selectionCriteria[i])
      }

      await this.fillRaportointiVelvoitteet(raportointivelvoitteet)

      for (const saadanto of lainsaadanto) {
        await this.page.locator(`label:has-text("${saadanto}")`).click()
      }

      if (arvioituMaksupaiva) {
        await this.page.fill('[name="arvioitu_maksupaiva"]', formatDateOnly(arvioituMaksupaiva))
      }

      if (jaossaOlevaSumma !== undefined) {
        await this.page.fill('#total-grant-size', String(jaossaOlevaSumma))
      }

      await this.page.fill('[name="hakuaika-start"]', formatDate(hakuaikaStart))
      await this.page.fill('[name="hakuaika-end"]', formatDateOnly(hakuaikaEnd))
      await haunTiedotPage.addValmistelija('Viivi Virkailija', false)
      await haunTiedotPage.addArvioija('Päivi Pääkäyttäjä', false)

      const paatosTab = await this.commonHakujenHallinta.switchToPaatosTab()
      await paatosTab.locators.hankkeenAlkamisPaiva.fill(hankkeenAlkamispaiva)
      await paatosTab.locators.hankkeenPaattymisPaiva.fill(hankkeenPaattymispaiva)
      await paatosTab.locators.taustaa.fill('taustaa')
      if (valiselvitysDeadline) {
        await paatosTab.locators.valiselvitysDate.fill(valiselvitysDeadline)
      }
      if (loppuselvitysDeadline) {
        await paatosTab.locators.loppuselvitysDate.fill(loppuselvitysDeadline)
      }
      if (decisionDate) {
        await paatosTab.locators.decisionDate.fill(decisionDate)
      }

      await this.commonHakujenHallinta.switchToHaunTiedotTab()
    })
  }

  async fillRaportointivelvoite(velvoite: Raportointivelvoite, raporttiIndex: number) {
    await this.selectRaportointilaji(raporttiIndex, velvoite.raportointilaji)
    await this.page.fill(`[name="maaraaika-${raporttiIndex}"]`, velvoite.maaraaika)
    if (velvoite.lisatiedot) {
      await this.page.getByTestId(`lisatiedot-${raporttiIndex}`).fill(velvoite.lisatiedot)
    }
    // Fill ASHA last so autosave includes lisätiedot. The next row appears after the list refreshes.
    await this.page.getByTestId(`asha-tunnus-${raporttiIndex}`).fill(velvoite.ashaTunnus)
    await expect(this.page.getByTestId(`asha-tunnus-${raporttiIndex + 1}`)).toBeVisible()
  }

  async fillRaportointiVelvoitteet(raportointivelvoitteet: Raportointivelvoite[]) {
    for (let i = 0; i < raportointivelvoitteet.length; i++) {
      await this.fillRaportointivelvoite(raportointivelvoitteet[i], i)
    }
  }

  async createHakuWithLomakeJson(
    lomakeJson: string,
    hakuProps: HakuProps
  ): Promise<{ avustushakuID: number }> {
    const avustushakuID = await this.createHakuAndSaveLomake(lomakeJson, hakuProps)
    await this.navigateToFormEditor(avustushakuID)
    return { avustushakuID }
  }

  private async createHakuAndSaveLomake(lomakeJson: string, hakuProps: HakuProps) {
    const formJson = hakuProps.hakemusFields.length
      ? addFieldsToHakemusJson(lomakeJson, hakuProps.hakemusFields)
      : lomakeJson
    const avustushakuID = await this.copyEsimerkkihaku()
    await this.fillAvustushaku(hakuProps)
    if (formJson.includes('vaFocusAreas')) {
      await HaunTiedotPage(this.page).addPainopistealue({
        fi: 'Oppimisen tuki',
        sv: 'Stöd för lärande',
      })
    }

    // Seed through the API: filling large JSON fixtures also renders the entire visual editor.
    await this.page.request.post(`${VIRKAILIJA_URL}/api/avustushaku/${avustushakuID}/form`, {
      data: JSON.parse(formJson),
      failOnStatusCode: true,
    })
    return avustushakuID
  }

  async createPublishedAvustushaku(
    hakuProps: HakuProps,
    hakulomake: string,
    enableOtantatarkastus?: boolean
  ) {
    return await test.step('Create avustushaku', async () => {
      const avustushakuID = await this.createHakuAndSaveLomake(hakulomake, hakuProps)
      const haunTiedotPage = await this.navigate(avustushakuID)
      await expect(haunTiedotPage.locators.registerNumber).toBeVisible()
      await waitForAvustushakuReady(this.page)

      if (enableOtantatarkastus) {
        await this.toggleOtantatarkastus(true)
      }
      await haunTiedotPage.publishAvustushaku()
      return avustushakuID
    })
  }

  async createMuutoshakemusEnabledHaku(hakuProps: HakuProps, hakulomake: string) {
    const avustushakuID = await this.createUnpublishedMuutoshakemusEnabledHaku(
      hakuProps,
      hakulomake
    )
    const haunTiedotPage = await this.commonHakujenHallinta.switchToHaunTiedotTab()
    await haunTiedotPage.publishAvustushaku()
    return avustushakuID
  }
  async toggleMuutoshakukelpoisuus(value: boolean) {
    const radioId = value ? 'muutoshakukelpoinen_true' : 'muutoshakukelpoinen_false'
    await this.page.click(`label[for="${radioId}"]`)
    await this.waitForSave()
  }
  async toggleOtantatarkastus(value: boolean) {
    const radioId = value
      ? 'loppuselvitys_otantatarkastus_enabled_true'
      : 'loppuselvitys_otantatarkastus_enabled_false'
    await this.page.click(`label[for="${radioId}"]`)
    await this.waitForSave()
  }
  async createUnpublishedMuutoshakemusEnabledHaku(hakuProps: HakuProps, hakulomake: string) {
    const { avustushakuID } = await this.createHakuWithLomakeJson(hakulomake, hakuProps)
    await this.commonHakujenHallinta.switchToHaunTiedotTab()
    return avustushakuID
  }

  async createMuutoshakemusDisabledHaku(hakuProps: HakuProps) {
    const avustushakuID = await this.createUnpublishedMuutoshakemusDisabledHaku(hakuProps)
    const haunTiedotPage = await this.commonHakujenHallinta.switchToHaunTiedotTab()
    await this.toggleMuutoshakukelpoisuus(false)
    await haunTiedotPage.publishAvustushaku()
    return avustushakuID
  }
  async createUnpublishedMuutoshakemusDisabledHaku(hakuProps: HakuProps) {
    const muutoshakemusEnabledHakuLomakeJson = await fs.readFile(
      path.join(
        __dirname,
        '../../../fixtures/muutoshakukelvoton-project-name-missing.hakulomake.json'
      ),
      'utf8'
    )
    const { avustushakuID } = await this.createHakuWithLomakeJson(
      muutoshakemusEnabledHakuLomakeJson,
      hakuProps
    )
    return avustushakuID
  }

  async createBudjettimuutosEnabledHaku(hakuProps: HakuProps) {
    const muutoshakemusEnabledHakuLomakeJson = await fs.readFile(
      path.join(__dirname, '../../../fixtures/budjettimuutos.hakulomake.json'),
      'utf8'
    )
    const { avustushakuID } = await this.createHakuWithLomakeJson(
      muutoshakemusEnabledHakuLomakeJson,
      hakuProps
    )
    const hauntiedotPage = await this.commonHakujenHallinta.switchToHaunTiedotTab()
    await hauntiedotPage.publishAvustushaku()
    return avustushakuID
  }

  async createKoulutusasteHaku(hakuProps: HakuProps) {
    const lomakeJson = await fs.readFile(
      path.join(__dirname, '../../../fixtures/koulutusosio.hakulomake.json'),
      'utf8'
    )
    const { avustushakuID } = await this.createHakuWithLomakeJson(lomakeJson, hakuProps)
    await this.navigate(avustushakuID)
    const haunTiedotPage = await this.commonHakujenHallinta.switchToHaunTiedotTab()
    await haunTiedotPage.publishAvustushaku()
    return avustushakuID
  }
}
