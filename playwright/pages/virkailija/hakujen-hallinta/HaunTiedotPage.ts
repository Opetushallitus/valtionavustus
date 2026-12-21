import { expect, Page } from '@playwright/test'
import { createReactSelectLocators } from '../../../utils/react-select'
import { CommonHakujenHallintaPage } from './CommonHakujenHallintaPage'
import moment from 'moment/moment'
import { NoProjectCodeProvided, VaCodeValues } from '../../../utils/types'

const dateFormat = 'D.M.YYYY H.mm'
const formatDate = (date: Date | moment.Moment) => moment(date).format(dateFormat)

export const HaunTiedotPage = (page: Page) => {
  const common = CommonHakujenHallintaPage(page)
  const painopistealueet = page.locator('table#focus-areas')
  const locators = {
    vakioehdotHakuTypeWarning: page.getByTestId('haku-type-vakioehdot-warning'),
    hakuName: {
      fi: page.locator('#haku-name-fi'),
      sv: page.locator('#haku-name-sv'),
    },
    addProject: page.locator('.lisaa-projekti'),
    removeProject: (code: string) =>
      page.getByTestId(`projekti-valitsin-${code}`).locator('.poista-projekti'),
    selectProject: page.locator('.projekti-valitsin input'),
    selectProjectWithCode: (code: string) =>
      page.getByTestId(`projekti-valitsin-${code}`).locator('input'),
    dropdownForCode: (codeType: 'operational-unit' | 'project' | 'operation') =>
      page.getByTestId(`code-value-dropdown__${codeType}`),
    hakuAika: {
      start: page.locator('[name="hakuaika-start"]'),
      end: page.locator('[name="hakuaika-end"]'),
    },
    puutteita: page.locator('text=Jossain kentässä puutteita. Tarkasta arvot.'),
    status: {
      draft: page.locator("label[for='set-status-draft']"),
      published: page.locator("label[for='set-status-published']"),
      resolved: page.locator("label[for='set-status-resolved']"),
    },
    statusInput: (status: 'draft' | 'published' | 'resolved') =>
      page.locator(`#set-status-${status}`),
    julkaisuvirhe: {
      warning: page.getByTestId('validation-warning'),
      detailsButton: page.getByTestId('validation-warning-button'),
      fieldId: page.getByTestId('validation-dropdown-item-id'),
    },
    painopistealueet: {
      table: painopistealueet,
      inputs: painopistealueet.getByRole('textbox'),
      input: (index: number, lang: 'fi' | 'sv') =>
        painopistealueet.locator(`#focus-area-${index}-${lang}`),
      addButton: painopistealueet.getByRole('button', { name: 'Lisää uusi painopistealue' }),
      removeButton: painopistealueet.getByRole('button', { name: 'Poista', exact: true }),
    },
    muutoshakukelpoinen: {
      yes: page.locator('#muutoshakukelpoinen_true'),
      no: page.locator('#muutoshakukelpoinen_false'),
    },
    loppuselvitystenTarkastus: {
      otantatarkastus: page.locator('#loppuselvitys_otantatarkastus_enabled_true'),
      kaksivaiheinen: page.locator('#loppuselvitys_otantatarkastus_enabled_false'),
    },
    registerNumber: page.locator('#register-number'),
    hallinoiavustuksiaRegisterNumber: page.getByPlaceholder('Esim. va-oph-2023-6'),
    hakuRole: {
      vastuuvalmistelija: {
        name: page.getByTestId('vastuuvalmistelija-name'),
        email: page.getByTestId('vastuuvalmistelija-email'),
      },
      roleRow: (name: string) => {
        const testId = 'role-' + name.toLowerCase().replace(' ', '-')
        const row = page.getByTestId(testId)
        return {
          row,
          removeButton: row.locator('button'),
          select: row.locator('select[name=role]'),
          nameInput: row.locator('input[name=name]'),
          emailInput: row.locator('input[name=email]'),
        }
      },
      searchInput: page.locator('#va-user-search-input'),
      clearSearch: page.getByTestId('clear-role-search'),
    },
    taTili: {
      tili: (index: number) => {
        const tiliLocator = page.locator(`#ta-tili-select-${index}`)
        const container = page.locator(`#ta-tili-container-${index}`)
        return {
          ...createReactSelectLocators(tiliLocator, 'taTiliSelection'),
          koulutusaste: (index: number) => {
            const selectLocator = container.locator(`#koulutusaste-select-${index}`)
            return {
              ...createReactSelectLocators(selectLocator, 'koulutusasteSelection'),
              select: selectLocator,
              addKoulutusasteBtn: container.locator(
                'button[title="Lisää uusi koulutusastevalinta"]'
              ),
              removeKoulutusasteBtn: (aste: string) =>
                container.locator(`button[title="Poista koulutusaste ${aste} talousarviotililtä"]`),
            }
          },
          addTiliBtn: container.locator('button[title="Lisää talousarviotili"]'),
          removeTiliBtn: container.locator('button[title="Poista talousarviotili"]'),
        }
      },
    },
  }

  // "Kaikki tiedot tallennettu" is already visible before the coalesced save starts,
  // so wait for the save request carrying the new status instead
  async function changeStatus(status: 'published' | 'draft' | 'resolved') {
    await Promise.all([
      page.waitForResponse(
        (resp) =>
          /\/api\/avustushaku\/\d+$/.test(resp.url()) &&
          resp.request().method() === 'POST' &&
          resp.request().postDataJSON()?.status === status &&
          resp.ok()
      ),
      locators.status[status].click(),
    ])
    await common.waitForSave()
  }

  async function addPainopistealue(nimi: { fi: string; sv: string }) {
    await expect(locators.painopistealueet.addButton).toBeVisible()
    const index = await locators.painopistealueet.table.locator('textarea[id$="-fi"]').count()
    const waitForSavedPainopistealue = (expected: { fi: string; sv: string }) =>
      page.waitForResponse((resp) => {
        if (!/\/api\/avustushaku\/\d+$/.test(resp.url())) return false
        if (resp.request().method() !== 'POST' || !resp.ok()) return false
        const saved = resp.request().postDataJSON()?.content?.['focus-areas']?.items?.[index]
        return saved?.fi === expected.fi && saved?.sv === expected.sv
      })
    await Promise.all([
      waitForSavedPainopistealue({ fi: '', sv: '' }),
      locators.painopistealueet.addButton.click(),
    ])
    await common.waitForSave()
    await Promise.all([
      waitForSavedPainopistealue(nimi),
      (async () => {
        await locators.painopistealueet.input(index, 'fi').fill(nimi.fi)
        await locators.painopistealueet.input(index, 'sv').fill(nimi.sv)
      })(),
    ])
    await common.waitForSave()
  }

  async function publishAvustushaku() {
    await changeStatus('published')
  }

  async function setAvustushakuInDraftState() {
    await changeStatus('draft')
  }

  async function resolveAvustushaku() {
    await changeStatus('resolved')
  }

  async function allowExternalApi(allow: boolean) {
    await expect(page.getByRole('heading', { name: 'Salli tietojen automaattinen' })).toBeVisible()
    await page.click(`label[for="allow_visibility_in_external_system_${allow}"]`)
    await common.waitForSave()
  }

  async function setStartDate(time: moment.Moment) {
    await locators.hakuAika.start.fill(formatDate(time))
    await page.keyboard.press('Tab')
    await common.waitForSave()
  }

  async function setEndDate(endTime: string) {
    const dateOnly = moment(endTime, dateFormat).format('D.M.YYYY')
    await locators.hakuAika.end.fill(dateOnly)
    await page.keyboard.press('Tab')
    await common.waitForSave()
  }

  async function closeAvustushakuByChangingEndDateToPast() {
    const previousYear = new Date().getFullYear() - 1
    await setEndDate(`1.1.${previousYear} 0.00`)
  }

  async function selectCode(codeType: 'operational-unit' | 'project', code: string): Promise<void> {
    const selectLocators = createReactSelectLocators(
      locators.dropdownForCode(codeType),
      `code-value-dropdown-${codeType}-id`
    )
    await selectLocators.input.click()
    await page.getByTestId(code).click()
  }

  async function fillCode(codeType: 'operational-unit' | 'project' | 'operation', code: string) {
    const selectLocators = createReactSelectLocators(
      locators.dropdownForCode(codeType),
      `code-value-dropdown-${codeType}-id`
    )
    await selectLocators.input.fill(code)
  }

  async function selectProject(code: string) {
    await locators.selectProject.click()
    await locators.selectProject.pressSequentially(code)
    await page.getByTestId(code).click()
  }

  async function overrideProject(code: string, codeToOverride: string) {
    await locators.selectProjectWithCode(codeToOverride).click()
    await page.getByTestId(code).click()
  }

  async function selectVaCodes(codes: VaCodeValues | undefined) {
    if (!codes) throw new Error('No VaCodeValues provided, cannot continue')

    await selectCode('operational-unit', codes.operationalUnit)

    for (const projectCode of codes.project) {
      if (projectCode !== NoProjectCodeProvided.code) {
        await locators.addProject.last().click()
        await locators.selectProjectWithCode(NoProjectCodeProvided.code).click()
        const projectsSaved = page.waitForResponse(
          (resp) =>
            resp.url().includes('/projects') && resp.request().method() === 'POST' && resp.ok()
        )
        await page.getByTestId(projectCode).click()
        await projectsSaved
      }
    }
  }

  async function addValmistelija(name: string, waitForSave = true) {
    await expect(locators.hakuRole.searchInput).toBeEnabled({ timeout: 10000 })
    const searchResults = page.locator('#va-user-search-results')
    await locators.hakuRole.searchInput.click()
    await locators.hakuRole.searchInput.fill(name)
    await expect(searchResults.locator('a').getByText(name)).toBeVisible({ timeout: 10000 })
    await searchResults.locator('a').getByText(name).click()
    if (waitForSave) {
      await common.waitForSave()
    }
  }

  async function setUserRole(
    name: string,
    role: 'presenting_officer' | 'evaluator' | 'vastuuvalmistelija'
  ) {
    const testId = 'role-' + name.toLowerCase().replace(' ', '-')
    await page.selectOption(`[data-test-id="${testId}"] select[name=role]`, role)
    // tab out of the field to trigger save
    await page.keyboard.press('Tab')
  }

  async function addArvioija(name: string, waitForSave = true) {
    await expect(locators.hakuRole.searchInput).toBeEnabled({ timeout: 10000 })
    const searchResults = page.locator('#va-user-search-results')
    await locators.hakuRole.searchInput.click()
    await locators.hakuRole.searchInput.fill(name)
    await expect(searchResults.locator('a').getByText(name)).toBeVisible({ timeout: 10000 })
    await searchResults.locator('a').getByText(name).click()
    await setUserRole(name, 'evaluator')
    if (waitForSave) {
      await common.waitForSave()
    }
  }

  async function addVastuuvalmistelija(name: string) {
    await expect(locators.hakuRole.searchInput).toBeEnabled({ timeout: 10000 })
    const searchResults = page.locator('#va-user-search-results')
    await locators.hakuRole.searchInput.click()
    await locators.hakuRole.searchInput.fill(name)
    await expect(searchResults.locator('a').getByText(name)).toBeVisible({ timeout: 10000 })
    await searchResults.locator('a').getByText(name).click()
    await common.waitForSave()
    await setUserRole(name, 'vastuuvalmistelija')
    await common.waitForSave()
  }

  async function getInputPlaceholderCodeStyles(
    codeType: 'operational-unit' | 'project'
  ): Promise<CSSStyleDeclaration> {
    const locator = page.getByTestId(`singlevalue-${codeType}`)
    await expect(locator).toBeVisible()
    return locator.evaluate((e) => getComputedStyle(e))
  }

  async function getInputOptionCodeStyles(code: string): Promise<CSSStyleDeclaration> {
    const codeLocator = page.getByTestId(code)
    await expect(codeLocator).toBeVisible()
    return await codeLocator.evaluate((e) => getComputedStyle(e))
  }

  return {
    common,
    locators,
    addPainopistealue,
    publishAvustushaku,
    setAvustushakuInDraftState,
    resolveAvustushaku,
    allowExternalApi,
    setStartDate,
    setEndDate,
    closeAvustushakuByChangingEndDateToPast,
    selectVaCodes,
    fillCode,
    selectCode,
    selectProject,
    overrideProject,
    addValmistelija,
    addVastuuvalmistelija,
    addArvioija,
    getInputOptionCodeStyles,
    getInputPlaceholderCodeStyles,
  }
}
