import { VIRKAILIJA_URL } from './constants'
import { testRequest } from '../fixtures/authenticatedTest'
import { opintopolkuUrl, useCas } from '../fixtures/cas/session'

type ExternalAvustushaku = {
  id: number
  'hankkeen-alkamispaiva': string
  'hankkeen-paattymispaiva': string
}

type ExternalHakemus = {
  id: number
}

async function fetchExternal(path: string) {
  const url = new URL(`${VIRKAILIJA_URL}/api/v2/external/${path}`)
  if (useCas) {
    // The external API validates a single-use ticket on every request.
    const login = await testRequest().get(`${opintopolkuUrl}/cas/login`, {
      params: { service: `${VIRKAILIJA_URL}/api/v2/external/hankkeet/` },
      maxRedirects: 0,
      failOnStatusCode: true,
    })
    const location = login.headers().location
    const ticket = location && new URL(location).searchParams.get('ticket')
    if (!ticket) throw new Error('CAS did not issue an external API ticket')
    url.searchParams.set('ticket', ticket)
  }
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`Request failed with status ${res.status}`)
  }
  return res
}

export const getAvustushautForYear = async (year: number) => {
  const res = await fetchExternal(`avustushaut/?year=${year}`)
  return (await res.json()) as ExternalAvustushaku[]
}

export const getHakemuksetForAvustushaku = async (id: number) => {
  const res = await fetchExternal(`avustushaku/${id}/hakemukset`)
  return (await res.json()) as ExternalHakemus[]
}
