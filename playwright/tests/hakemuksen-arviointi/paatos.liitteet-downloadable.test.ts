import { test, expect } from '../../fixtures/authenticatedTest'
import { HAKIJA_URL, VIRKAILIJA_URL } from '../../utils/constants'
import type { Liite } from 'soresu-form/web/va/types'

const PERMANENT_LIITE_VERSIONS = [
  '3a_oikaisuvaatimusosoitus_valtionavustuslaki',
  '3a_oikaisuvaatimusosoitus_valtionavustuslaki_2026',
  '3b_oikaisuvaatimusosoitus_laki_vapaasta_sivistystyosta',
  '3c_oikaisuvaatimusosoitus_laki_opetus_ja_kulttuuritoimen_rahoituksesta',
  'hankeavustus_vakioehdot_2027-01',
  'yleisavustus_vakioehdot_2027-01',
  'va_yleisohje',
  'va_yleisohje_2018-03',
  'va_yleisohje_2020-12',
  'va_yleisohje_2021-05',
  'va_yleisohje_2022-09',
  'va_yleisohje_2023-05',
  'va_yleisohje_2026-08',
  'jotpa_vakioehdot_2024-03-01',
]

test('every päätös liite version stays in the catalogue and is downloadable in both languages', async ({
  request,
}) => {
  const res = await request.get(`${VIRKAILIJA_URL}/api/paatos/liitteet`)
  expect(res.ok()).toBe(true)
  const liitteet: Liite[] = await res.json()

  const catalogueVersions = liitteet.flatMap((group) =>
    group.attachments.flatMap((attachment) =>
      attachment.versions.map((version) => `${attachment.id}${version.id}`)
    )
  )
  expect(catalogueVersions).toEqual(expect.arrayContaining(PERMANENT_LIITE_VERSIONS))

  for (const fileName of catalogueVersions.flatMap((v) => [`${v}_fi.pdf`, `${v}_sv.pdf`])) {
    const pdf = await request.get(`${HAKIJA_URL}/liitteet/${fileName}`)
    expect.soft(pdf.status(), fileName).toBe(200)
    expect.soft(pdf.headers()['content-type'], fileName).toContain('application/pdf')
  }
})
