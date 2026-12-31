const HAKIJA_PAGES = [
  ['/avustushaku/1/', 'VaLogin'],
  ['/avustushaku/1/esikatselu', 'VaApp'],
  ['/avustushaku/1/loppuselvitys/esikatselu', 'SelvitysApp'],
  ['/avustushaku/1/hakemus/1/yhteystiedot', 'YhteystiedotApp'],
]
const HAKIJA_SV_PAGES = [
  ['/statsunderstod/1/', 'VaLogin'],
  ['/statsunderstod/1/visa', 'VaApp'],
]
const VIRKAILIJA_PAGES_BEHIND_LOGIN = [
  ['/avustushaku/1/', 'HakemustenArviointiApp'],
  ['/admin/haku-editor/', 'HakujenHallintaApp'],
  ['/yhteenveto/avustushaku/1/listaus/1/', 'YhteenvetoApp'],
  ['/haku/', 'SearchApp'],
  ['/admin-ui/va-code-values/', 'KoodienhallintaApp'],
]

export async function checkFrontend(
  context,
  openPage,
  { hakijaUrl, hakijaSvUrl, virkailijaUrl }
) {
  context.setDefaultTimeout(10_000)
  // A CAS outage must not fail this check
  await context.route('**/login/start?*', (route) => route.fulfill({ body: '' }))
  // The muutoshakemus page crashes without an application, so its requests are left waiting
  await context.route('**/api/avustushaku/0/**', () => {})

  for (const [path, bundle] of HAKIJA_PAGES) {
    await checkPage(openPage, `${hakijaUrl}${path}`, bundle, waitForIdleNetwork)
  }
  await checkPage(openPage, `${hakijaUrl}/muutoshakemus`, 'MuutoshakemusApp', (page) => {
    return page.locator('#app > *').waitFor()
  })
  for (const [path, bundle] of HAKIJA_SV_PAGES) {
    await checkPage(openPage, `${hakijaSvUrl}${path}`, bundle, waitForIdleNetwork)
  }
  for (const [path, bundle] of VIRKAILIJA_PAGES_BEHIND_LOGIN) {
    await checkPage(openPage, `${virkailijaUrl}${path}`, bundle, (page) => {
      return waitForLogin(page, path)
    })
  }
  await checkPage(openPage, `${virkailijaUrl}/login/logged-out`, 'Login', (page) => {
    return page.getByRole('link', { name: 'Kirjaudu sisään' }).waitFor()
  })
}

async function checkPage(openPage, url, bundle, waitUntilReady) {
  const page = await openPage()
  const errors = []
  page.on('pageerror', (error) => {
    // Without a login or an application the API answers with an error, which doesn't mean that the page crashed
    if (!error.message.includes('Request failed with status')) {
      errors.push(error.message)
    }
  })
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script' && !response.ok()) {
      errors.push(`${response.url()} answered ${response.status()}`)
    }
  })

  try {
    await Promise.all([
      page.waitForResponse((response) => response.url().includes(`/js/${bundle}.`)),
      page.goto(url, { waitUntil: 'commit' }),
    ])
    await waitUntilReady(page)
  } catch (error) {
    errors.push(error.message)
  }

  if (errors.length > 0) {
    throw new Error(`${url} does not work with ${bundle}: ${errors.join('\n')}`)
  }
  await page.close()
}

function waitForIdleNetwork(page) {
  return page.waitForLoadState('networkidle')
}

function waitForLogin(page, path) {
  return page.waitForURL((url) => {
    return url.pathname === '/login/start' && url.searchParams.get('return-to') === path
  })
}
