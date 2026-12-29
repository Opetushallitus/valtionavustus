import { expect, Page } from '@playwright/test'

import { navigateHakija } from '../../utils/navigate'
import { dummyExcelPath, HAKIJA_URL, TEST_Y_TUNNUS } from '../../utils/constants'
import { expectQueryParameter, expectToBeDefined } from '../../utils/util'
import { getHakemusUrlFromEmail, pollUntilNewHakemusEmailArrives } from '../../utils/emails'
import { Budget, fillBudget } from '../../utils/budget'
import { Answers, Signatory, TrustedContact } from '../../utils/types'
import { getNormalizedHakemus } from '../../utils/hakemus'
import { HakijaHakemusMuokkausPage } from './hakijaHakemusMuokkausPage'
import { prod2026HakulomakeJson } from '../../fixtures/hakulomakkeet'

export const defaultTrustedContact: TrustedContact = {
  name: 'Ville Varayhteyshenkilö',
  email: 'ville.vara@example.com',
  phone: '0405955959',
}

type LomakeField = {
  id: string
  fieldType: string
  required?: boolean
  children?: LomakeField[]
}

const prod2026Content: LomakeField[] = prod2026HakulomakeJson.content
const prod2026HankesuunnitelmaFieldIds = (
  prod2026Content.find(({ id }) => id === 'project-plan')?.children ?? []
)
  .filter(
    ({ id, fieldType, required }) =>
      fieldType === 'textArea' && required && id !== 'project-nutshell'
  )
  .map(({ id }) => id)

export function HakijaAvustusHakuPage(page: Page) {
  const locators = {
    sendHakemusButton: page.locator('#topbar #form-controls button#submit'),
    officerEditSubmitButton: page.locator('#virkailija-edit-submit'),
    previewContainer: page.locator('div.soresu-preview'),
    validationErrors: {
      haveErrorsButton: (amountOfErrors: number) =>
        page.getByRole('button', { name: `${amountOfErrors} vastauksessa puutteita` }),
      trustedContact: {
        name: page.getByTestId('trusted-contact-name'),
        email: page.getByTestId('trusted-contact-email'),
        phone: page.getByTestId('trusted-contact-phone'),
      },
    },
    form: {
      muutoshakuEnabledFields: {
        projectName: page.locator('#project-name'),
        applicantName: page.locator('#applicant-name'),
        primaryEmail: page.locator('#primary-email'),
        contactPhoneNumber: page.locator('#textField-0'),
      },
      trustedContact: {
        name: page.locator('#trusted-contact-name'),
        email: page.locator('#trusted-contact-email'),
        phone: page.locator('#trusted-contact-phone'),
      },
      bank: {
        iban: page.locator('#bank-iban'),
        bic: page.locator('#bank-bic'),
      },
    },
  }

  async function tryToFillProjectName(projectName: string) {
    try {
      await locators.form.muutoshakuEnabledFields.projectName.fill(projectName)
    } catch (error) {
      console.error('Error filling project name:', error)
    }
  }

  async function navigate(avustushakuID: number, lang: 'fi' | 'sv' | undefined) {
    await navigateHakija(page, `/avustushaku/${avustushakuID}/?lang=${lang ?? 'fi'}`)
  }

  async function navigateToExistingHakemusPage(avustushakuID: number, userKey: string) {
    await navigateHakija(page, `/avustushaku/${avustushakuID}/nayta?hakemus=${userKey}`)
  }

  async function navigateToEsikatseluPage(
    avustushakuID: number,
    userKey: string,
    lang: 'fi' | 'sv' = 'fi',
    additionalParams: Record<string, string> = {}
  ) {
    const params = new URLSearchParams({ lang, ...additionalParams })
    const path =
      lang === 'sv'
        ? `/statsunderstod/${avustushakuID}/forhandsvisning/${userKey}?${params.toString()}`
        : `/avustushaku/${avustushakuID}/esikatselu/${userKey}?${params.toString()}`
    await navigateHakija(page, path)
  }

  async function getHakemusID(avustushakuID: number, userKey: string): Promise<number> {
    const normalizedHakemus = await getNormalizedHakemus(page, avustushakuID, userKey)
    return normalizedHakemus['hakemus-id']
  }

  async function navigateToYhteyshenkilöChangePage(
    avustushakuId: number,
    userKey: string,
    token: string,
    lang: 'fi' | 'sv' = 'fi'
  ) {
    await navigateHakija(
      page,
      `/avustushaku/${avustushakuId}/nayta?avustushaku=${avustushakuId}&hakemus=${userKey}&lang=${lang}&preview=false&token=${token}&refuse-grant=false&modify-application=true`
    )
    return HakijaHakemusMuokkausPage(page, lang)
  }

  async function selectFromDropdown(fieldId: string, text: string) {
    await page.locator(`#${fieldId}_input`).getByRole('textbox').fill(text)
    await page.press('body', 'ArrowDown')
    await page.press('body', 'Enter')
  }

  async function selectMaakuntaFromDropdown(text: string) {
    await selectFromDropdown('koodistoField-1', text)
  }

  async function selectKotikuntaFromDropdown(text: string, fieldId = 'koodistoField-0') {
    await selectFromDropdown(fieldId, text)
  }

  async function waitForEditSaved() {
    return page.waitForFunction(() => {
      const text = document.querySelector('div.save-message')?.textContent
      return text?.includes('Tallennettu') || text?.includes('Sparat')
    })
  }

  async function waitForPreview() {
    return locators.previewContainer.waitFor()
  }

  async function submitOfficerEdit() {
    await locators.officerEditSubmitButton.click()
    await waitForPreview()
  }

  async function submitChangeRequestResponse() {
    await page.click('#change-request-response')
    await waitForPreview()
  }

  async function submitApplication() {
    await locators.sendHakemusButton.click()
    const button = page
      .getByRole('button', { name: 'Hakemus lähetetty' })
      .or(page.getByRole('button', { name: 'Ansökan sänd' }))
    await expect(button).toBeVisible()
    return { userKey: await getUserKey() }
  }

  async function startApplication(avustushakuID: number, contactPersonEmail: string) {
    await expect(page.locator('#haku-not-open')).toBeHidden()
    const { primaryEmail } = locators.form.muutoshakuEnabledFields
    await primaryEmail.fill(contactPersonEmail)
    const [response] = await Promise.all([
      page.waitForResponse(`${HAKIJA_URL}/api/avustushaku/${avustushakuID}/hakemus`),
      primaryEmail.press('Enter'),
    ])
    expect(response.status()).toBe(200)

    const receivedEmail = await pollUntilNewHakemusEmailArrives(avustushakuID, contactPersonEmail)
    const hakemusUrl = getHakemusUrlFromEmail(receivedEmail[0])
    expectToBeDefined(hakemusUrl)
    return hakemusUrl
  }

  async function fillInBusinessId(businessId: string, lang: 'fi' | 'sv' = 'fi') {
    await page.locator('#finnish-business-id').fill(businessId)
    await page.locator('input.get-business-id').click()
    const orgSelection = page.locator(`[data-test-id="organisation-selection-${lang}"]`)
    await expect(orgSelection).toBeVisible({ timeout: 5000 })
    await orgSelection.click()
    const confirmButton = page.locator('[data-test-id="confirm-selection"]')
    await expect(confirmButton).toBeEnabled({ timeout: 10000 })
    await confirmButton.click()
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 5000 })
  }

  const fillSignatories = async (signatories: Signatory[]) => {
    for (const [index, signatory] of signatories.entries()) {
      const nameSelector = `[id='signatories-fieldset-${index + 1}.name']`
      const emailSelector = `[id='signatories-fieldset-${index + 1}.email']`

      await page.fill(nameSelector, signatory.name)
      await page.fill(emailSelector, signatory.email)
    }
  }

  const fillTrustedContact = async (trustedContact: TrustedContact) => {
    await locators.form.trustedContact.name.fill(trustedContact.name)
    await locators.form.trustedContact.email.fill(trustedContact.email)
    await locators.form.trustedContact.phone.fill(trustedContact.phone)
  }

  async function ensureLanguageSelected(lang: string) {
    const languageRadio = page.locator(`#language\\.radio\\.${lang === 'sv' ? 1 : 0}`)
    if (!(await languageRadio.isChecked())) {
      await page.locator(`label[for='language.radio.${lang === 'sv' ? 1 : 0}']`).click()
    }
  }

  async function ensureChecked(inputId: string) {
    if (!(await page.locator(`[id='${inputId}']`).isChecked())) {
      await page.click(`[for='${inputId}']`)
    }
  }

  const getSignatoriesOrDefault = (answers: Answers) => {
    if (!answers.signatories || answers.signatories.length < 1) {
      return [
        {
          name: 'Erkki Esimerkki',
          email: answers.contactPersonEmail,
        },
      ]
    }

    return answers.signatories
  }

  async function selectKuntaOwnerType(lang: 'fi' | 'sv') {
    const kuntaRadio = page.locator('#radioButton-0\\.radio\\.0')
    if (!(await kuntaRadio.isChecked())) {
      await page
        .getByText(
          lang === 'fi'
            ? 'Kunta/kuntayhtymä, kunnan omistamat yhtiöt, kirkko'
            : 'Kommun/samkommun, kommunalt ägda bolag, kyrkan'
        )
        .click()
    }
  }

  async function fillProd2026Fields(answers: Answers) {
    const lang = answers.lang || 'fi'

    await ensureChecked('applicant-instructions-confirmation.radio.0')
    await fillSignatories(getSignatoriesOrDefault(answers))
    await fillTrustedContact(answers.trustedContact ?? defaultTrustedContact)
    await page.fill('#official-address', 'Hakaniemenranta 6')
    await page.fill('#official-postcode', '00530')
    await page.fill('#official-district', 'Helsinki')
    await selectKuntaOwnerType(lang)
    await page.click("[id='koodistoField-1_input']")
    await selectMaakuntaFromDropdown(lang === 'fi' ? 'Kainuu' : 'Åland')
    await selectKotikuntaFromDropdown(
      lang === 'fi' ? 'Sotkamo' : 'Mariehamn',
      'avustushakemusAlueKunnat'
    )
    await locators.form.bank.iban.fill('FI95 6682 9530 0087 65')
    await locators.form.bank.bic.fill('OKOYFIHH')
    await ensureChecked('declaration-signatories.radio.0')
    await ensureChecked('declaration-sanctions.radio.0')
    if (answers.projectName) {
      await tryToFillProjectName(answers.projectName)
    }
    await ensureLanguageSelected(lang)
    await ensureChecked('combined-effort.radio.1')
    await ensureChecked('focus-areas.checkbox.0')
    await page.fill(
      "[id='project-description.project-description-1.goal']",
      'Tarvitsemme kuutio tonneittain rahaa jotta voimme kylpeä siinä.'
    )
    await page.fill(
      "[id='project-description.project-description-1.activity']",
      'Kylvemme rahassa ja rahoitamme rahapuita.'
    )
    await page.fill(
      "[id='project-description.project-description-1.result']",
      'Koko budjetti käytetään ja lisää aiotaan hakea.'
    )
    for (const fieldId of prod2026HankesuunnitelmaFieldIds) {
      await page.fill(`#${fieldId}`, 'Hanke vaikuttaa ylempään ja keskikorkeaan johtoportaaseen.')
    }
    await page.fill('#project-nutshell', 'Projekti pähkinänkuoressa')
    await ensureChecked('vat-included.radio.0')
    await page.fill("[id='personnel-costs-row.description']", 'Pieninä seteleinä kiitos.')
    await page.fill("[id='personnel-costs-row.amount']", '6942066')
    await page.fill("[id='self-financing-amount']", '1')
  }

  async function fillProd2020Fields(answers: Answers) {
    const lang = answers.lang || 'fi'

    await fillSignatories(getSignatoriesOrDefault(answers))

    if (answers.trustedContact) {
      await fillTrustedContact(answers.trustedContact)
    }

    await selectKuntaOwnerType(lang)

    await page.click("[id='koodistoField-1_input']")
    await selectMaakuntaFromDropdown(lang === 'fi' ? 'Kainuu' : 'Åland')
    await selectKotikuntaFromDropdown(lang === 'fi' ? 'Sotkamo' : 'Mariehamn')
    await locators.form.bank.iban.fill('FI95 6682 9530 0087 65')
    await locators.form.bank.bic.fill('OKOYFIHH')
    await page.fill('#textField-2', '2')
    await page.fill('#textField-1', '20')
    await page.fill('#project-nutshell', 'Projekti pähkinänkuoressa')
    if (answers.projectName) {
      await tryToFillProjectName(answers.projectName)
    }

    await ensureLanguageSelected(lang)

    await page.click("[for='checkboxButton-0.checkbox.0']")
    await page
      .getByText(lang === 'fi' ? 'Opetuksen lisääminen' : 'Ordnande av extra undervisning')
      .click()
    await page.fill(
      "[id='project-description.project-description-1.goal']",
      'Tarvitsemme kuutio tonneittain rahaa jotta voimme kylpeä siinä.'
    )
    await page.fill(
      "[id='project-description.project-description-1.activity']",
      'Kylvemme rahassa ja rahoitamme rahapuita.'
    )
    await page.fill(
      "[id='project-description.project-description-1.result']",
      'Koko budjetti käytetään ja lisää aiotaan hakea.'
    )
    await page.fill(
      "[id='project-effectiveness']",
      'Hanke vaikuttaa ylempään ja keskikorkeaan johtoportaaseen.'
    )
    await page.fill("[id='project-begin']", '13.03.1992')
    await page.fill("[id='project-end']", '13.03.2032')
    await page.click("[for='vat-included.radio.0']")
    await page.fill("[id='personnel-costs-row.description']", 'Pieninä seteleinä kiitos.')
    await page.fill("[id='personnel-costs-row.amount']", '6942066')
    await page.fill("[id='self-financing-amount']", '1')
  }

  async function fillMuutoshakemusEnabledHakemus(answers: Answers, beforeSubmitFn?: () => void) {
    await page.locator("[id='signatories-fieldset-1.name']").waitFor()
    const isProd2026Lomake =
      (await page.locator("[id='applicant-instructions-confirmation.radio.0']").count()) > 0
    if (isProd2026Lomake) {
      await fillProd2026Fields(answers)
    } else {
      await fillProd2020Fields(answers)
    }

    if (answers.hakemusFields?.length) {
      await Promise.all(
        answers.hakemusFields.map(async ({ fieldId, answer, isFileAttachment }) => {
          if (isFileAttachment) {
            await page.setInputFiles(`#${fieldId} [type="file"]`, answer)
          } else {
            await page.fill(`#${fieldId}`, answer)
          }
        })
      )
    }

    if (beforeSubmitFn) {
      await beforeSubmitFn()
    }

    const saved = page.locator('#pending-changes').filter({ hasText: /^false$/ })
    const versionConflict = page.locator('#server-error').filter({
      hasText: /Hakemus on muuttunut\.|Ansökan har ändrats\./,
      visible: true,
    })
    await saved.or(versionConflict).first().waitFor({ state: 'attached' })
    if (await versionConflict.isVisible()) {
      await page.reload()
      await saved.waitFor({ state: 'attached' })
    }

    const submit = page.locator('#submit')
    await expect(submit).toBeVisible()
    await expect(submit).toBeEnabled()
  }

  async function fillApplication(answers: Answers, businessId: string | null) {
    if (businessId) {
      await fillInBusinessId(businessId)
    }

    const { applicantName, contactPhoneNumber, projectName } = locators.form.muutoshakuEnabledFields

    if (answers.projectName) {
      try {
        await projectName.fill(answers.projectName)
      } catch (error) {
        console.error('Error filling project name:', error)
      }
    }

    await applicantName.fill(answers.contactPersonName)
    await contactPhoneNumber.fill(answers.contactPersonPhoneNumber)
  }

  async function startAndFillApplication(
    answers: Answers,
    avustushakuID: number,
    businessId: string = TEST_Y_TUNNUS
  ) {
    const hakemusUrl = await startApplication(avustushakuID, answers.contactPersonEmail)
    await page.goto(hakemusUrl)
    await fillApplication(answers, businessId)
  }

  async function fillAndSendHakemus(avustushakuID: number, answers: Answers) {
    await startAndFillApplication(answers, avustushakuID)

    if (answers.projectName) {
      const { projectName } = locators.form.muutoshakuEnabledFields
      await projectName.fill(answers.projectName)
    }
  }

  /** @deprecated Use fillAndSendHakemus with corresponding answers */
  async function fillAndSendMuutoshakemusEnabledHakemus(
    avustushakuID: number,
    answers: Answers,
    beforeSubmitFn?: () => void
  ) {
    await startAndFillApplication(answers, avustushakuID)
    await fillMuutoshakemusEnabledHakemus(answers, beforeSubmitFn)
    const { userKey } = await submitApplication()
    return { userKey }
  }

  async function getUserKey(): Promise<string> {
    return await expectQueryParameter(page, 'hakemus')
  }

  /** @deprecated Use fillAndSendHakemus with corresponding answers */
  async function fillKoulutusosioHakemus(
    avustushakuID: number,
    answers: Answers,
    osioType: 'koulutuspäivä' | 'opintopiste'
  ) {
    await startAndFillApplication(answers, avustushakuID)

    await page.fill('#textField-2', 'Hakaniemenranta 6')
    await page.fill('#textField-3', '00531')
    await page.fill('#textField-4', 'Helsinki')
    const kuntaRadioKoulutusosio = page.locator('#radioButton-0\\.radio\\.0')
    if (!(await kuntaRadioKoulutusosio.isChecked())) {
      await page
        .locator(`label:has-text("Kunta/kuntayhtymä, kunnan omistamat yhtiöt, kirkko")`)
        .click()
    }
    await page.click("[id='koodistoField-1_input']")
    await selectMaakuntaFromDropdown('Kainuu')
    await page.fill("[id='signatories-fieldset-1.name']", 'Erkki Esimerkki')
    await page.fill("[id='signatories-fieldset-1.email']", 'erkki.esimerkki@example.com')
    await locators.form.bank.iban.fill('FI95 6682 9530 0087 65')
    await locators.form.bank.bic.fill('OKOYFIHH')
    await page.fill('#textField-5', 'Kirkko')
    if (answers.projectName) {
      await tryToFillProjectName(answers.projectName)
    }
    await ensureLanguageSelected('fi')
    await page.click(`[for='combined-effort.radio.0']`)
    await page.locator(`label:has-text("Yhteistyökumppanin nimi")`).first().fill('Esmo Esimerkki')
    await page.locator(`label:has-text("Yhteyshenkilön nimi")`).first().fill('Esmo Esimerkki')
    await page
      .locator(`label:has-text("Yhteyshenkilön sähköposti")`)
      .first()
      .fill('esmo.esimerkki@example.com')
    await page
      .locator(
        `label:has-text("Oppilaan ja opiskelijan arviointiin liittyvän osaamisen vahvistaminen")`
      )
      .click()
    await page
      .locator(
        `label:has-text("Hakijayhteisön osaaminen ja kokemus opetustoimen henkilöstökoulutuksesta (kuvaile lyhyesti)")`
      )
      .fill('Kuvailu')
    await page
      .locator(
        `label:has-text("Koulutushankkeen kouluttajat, heidän osaamisensa ja kokemuksensa opetustoimen henkilöstökoulutuksesta")`
      )
      .fill('Ei kokemusta')
    await page.locator(`[for="checkboxButton-1.checkbox.7"]`).click()
    await page.locator(`[for="radioButton-2.radio.6"]`).click()
    await page.getByLabel('Hanke pähkinänkuoressa').fill('{Hanke}')
    await page
      .getByLabel(
        'Kirjoita seuraavaan kenttään kolme koulutuksen sisältöä kuvaavaa asiasanaa tai sanaparia.'
      )
      .fill('testi1 testi2 testi3')
    await page
      .getByLabel('Miksi hanke tarvitaan? Miten koulutustarve on kartoitettu?')
      .fill('testaamaan koulutusosio toiminnallisuutta')
    await page
      .getByLabel('Hankkeen tavoitteet, toteutustapa ja tulokset')
      .fill('koulutusosiot toimii')
    await page
      .getByLabel('Hankkeen osapuolet ja työnjako')
      .fill('testikirjasto tekee kaiken paitsi testin kirjoittamisen')
    await page.getByLabel('Toteuttamispaikkakunnat').fill('muu')
    await page.getByLabel('Miten osallistujat rekrytoidaan koulutukseen?').fill('inspiroidaan')
    await page.getByLabel('Miten hankkeen tavoitteiden toteutumista seurataan?').fill('testaamalla')
    await page
      .getByLabel('Hankkeessa syntyvät tuotokset ja materiaalit sekä niiden levittämissuunnitelma')
      .fill('en tiedä vielä')
    await page.getByLabel('Koulutusosion nimi').first().fill('Osio 1')
    await page.fill('[id="koulutusosiot.koulutusosio-1.keskeiset-sisallot"]', 'Keskeinen sisältö')
    await page.getByLabel('Kohderyhmät').first().fill('Kaikki')
    if (osioType === 'koulutuspäivä') {
      await page
        .locator(`[for="koulutusosiot.koulutusosio-1.koulutettavapaivat.scope-type.radio.1"]`)
        .click()
    }
    await page.locator(`[id="koulutusosiot.koulutusosio-1.koulutettavapaivat.scope"]`).fill('99')
    await page
      .locator(`[id="koulutusosiot.koulutusosio-1.koulutettavapaivat.person-count"]`)
      .fill('10')
    const koulutusTd = page.locator(`table[id="koulutusosiot.koulutusosio-1.saametable"] td input`)
    await koulutusTd.nth(0).fill('33')
    await koulutusTd.nth(1).fill('33')
    await koulutusTd.nth(2).fill('33')
    // Uploads advance the hakemus version, so wait for saves and the subsequent refresh.
    await page.waitForFunction(
      () => document.getElementById('pending-changes')?.textContent === 'false'
    )
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/api/avustushaku/${avustushakuID}/hakemus/`) &&
          /\/hakemus\/[^/]+$/.test(response.url()) &&
          response.request().method() === 'GET' &&
          response.ok()
      ),
      page.waitForResponse(
        (response) =>
          response.url().endsWith('/attachments/namedAttachment-0') &&
          response.request().method() === 'PUT' &&
          response.ok()
      ),
      page.locator("[name='namedAttachment-0']").setInputFiles(dummyExcelPath),
    ])
    await page.locator(`label[for='vat-included.radio.1']`).click()
    await page.locator(`[id="personnel-costs-row.amount"]`).fill('1000')
    await page.locator(`[id="own-income-row.description"]`).fill('Oma osuus')
    await page.locator(`[id="own-income-row.amount"]`).fill('500')
  }

  /** @deprecated Use fillAndSendHakemus with corresponding answers */
  async function fillBudjettimuutoshakemusEnabledHakemus(
    avustushakuID: number,
    businessId: string,
    answers: Answers,
    budget: Budget
  ) {
    const lang = answers.lang || 'fi'
    await startAndFillApplication(answers, avustushakuID, businessId)
    await page.fill("[id='signatories-fieldset-1.name']", 'Erkki Esimerkki')
    await page.fill("[id='signatories-fieldset-1.email']", 'erkki.esimerkki@example.com')
    const kuntaRadioBudjetti = page.locator('#radioButton-0\\.radio\\.0')
    if (!(await kuntaRadioBudjetti.isChecked())) {
      await page
        .getByText(
          lang === 'fi'
            ? 'Kunta/kuntayhtymä, kunnan omistamat yhtiöt, kirkko'
            : 'Kommun/samkommun, kommunalt ägda bolag, kyrkan'
        )
        .click()
    }
    await page.click("[id='koodistoField-1_input']")
    await selectMaakuntaFromDropdown(lang === 'fi' ? 'Kainuu' : 'Åland')
    await locators.form.bank.iban.fill('FI95 6682 9530 0087 65')
    await locators.form.bank.bic.fill('OKOYFIHH')
    await page.fill('#textField-2', '2')
    await page.fill('#textField-1', '20')
    if (answers.projectName) {
      await tryToFillProjectName(answers.projectName)
    }

    await ensureLanguageSelected(lang)

    await page.click("[for='checkboxButton-0.checkbox.0']")
    await page
      .getByText(lang === 'fi' ? 'Opetuksen lisääminen' : 'Ordnande av extra undervisning')
      .click()
    await page.fill(
      "[id='project-description.project-description-1.goal']",
      'Jonain päivänä teemme maailman suurimman aallon.'
    )
    await page.fill(
      "[id='project-description.project-description-1.activity']",
      'Teemme aaltoja joka dailyssa aina kun joku on saanut tehtyä edes jotain.'
    )
    await page.fill(
      "[id='project-description.project-description-1.result']",
      'Hankkeeseen osallistuneiden hartiat vetreytyvät suunnattomasti.'
    )
    await page.fill(
      "[id='project-effectiveness']",
      'Käsienheiluttelu kasvaa suhteessa muuhun tekemiseen huomattavasti'
    )
    await page.fill("[id='project-begin']", '13.03.1992')
    await page.fill("[id='project-end']", '13.03.2032')
    await page.click('[for="vat-included.radio.0"]')

    await fillBudget(page, budget, 'hakija')
  }

  return {
    page,
    ...locators,
    fillApplication,
    fillAndSendHakemus,
    fillAndSendMuutoshakemusEnabledHakemus,
    fillBudjettimuutoshakemusEnabledHakemus,
    fillInBusinessId,
    fillKoulutusosioHakemus,
    fillMuutoshakemusEnabledHakemus,
    fillSignatories,
    getUserKey,
    getHakemusID,
    navigate,
    navigateToEsikatseluPage,
    navigateToExistingHakemusPage,
    navigateToYhteyshenkilöChangePage,
    selectMaakuntaFromDropdown,
    startAndFillApplication,
    startApplication,
    submitApplication,
    submitChangeRequestResponse,
    submitOfficerEdit,
    waitForEditSaved,
    waitForPreview,
  }
}
