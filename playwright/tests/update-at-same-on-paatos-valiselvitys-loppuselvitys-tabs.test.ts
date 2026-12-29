import { expect, Locator } from '@playwright/test'
import moment from 'moment-timezone'
import { muutoshakemusTest as test } from '../fixtures/muutoshakemusTest'
import { PaatosPage } from '../pages/virkailija/hakujen-hallinta/PaatosPage'
import { HakujenHallintaPage } from '../pages/virkailija/hakujen-hallinta/hakujenHallintaPage'
import { VIRKAILIJA_URL } from '../utils/constants'

async function expectUpdatedAt(tabTimestamp: Locator, updatedAt: string) {
  expect(updatedAt).toBeTruthy()
  const localTime = moment(updatedAt).tz('Europe/Helsinki').format('D.M.YYYY [klo] H.mm')
  await expect(tabTimestamp.locator('.date')).toHaveText(`Päivitetty: ${localTime}`)
}

test('Päätös, Väliselvitys and Loppuselvitys each show their own last update time', async ({
  page,
  avustushakuID,
}) => {
  const hakujenHallintaPage = new HakujenHallintaPage(page)
  const paatosPage = PaatosPage(page)
  const api = `${VIRKAILIJA_URL}/api/avustushaku`
  const [listing, valiselvitys, loppuselvitys] = await Promise.all([
    page.waitForResponse(`${api}/listing`),
    page.waitForResponse(`${api}/${avustushakuID}/init-selvitysform/valiselvitys`),
    page.waitForResponse(`${api}/${avustushakuID}/init-selvitysform/loppuselvitys`),
    paatosPage.navigateTo(avustushakuID),
  ])

  const haku = (await listing.json()).find(({ id }: { id: number }) => id === avustushakuID)
  await expectUpdatedAt(paatosPage.locators.paatosUpdatedAt, haku.decision.updatedAt)

  const valiselvitysPage = await hakujenHallintaPage.commonHakujenHallinta.switchToValiselvitysTab()
  await expectUpdatedAt(valiselvitysPage.locators.updatedAt, (await valiselvitys.json()).updated_at)

  await hakujenHallintaPage.switchToLoppuselvitysTab()
  await expectUpdatedAt(
    hakujenHallintaPage.loppuselvitysUpdatedAt,
    (await loppuselvitys.json()).updated_at
  )
})
