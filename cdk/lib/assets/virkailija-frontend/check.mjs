const PAGES_BEHIND_LOGIN = [
  '/avustushaku/1/',
  '/admin/haku-editor/',
  '/yhteenveto/avustushaku/1/listaus/1/',
  '/haku/',
  '/admin-ui/va-code-values/',
]

export async function checkVirkailijaFrontend(page, baseUrl) {
  page.setDefaultTimeout(10_000)
  // A CAS outage must not fail this check
  await page.route('**/login/start?*', (route) => route.fulfill({ body: '' }))

  for (const path of PAGES_BEHIND_LOGIN) {
    await checkPage(path, async () => {
      await page.goto(`${baseUrl}${path}`, { waitUntil: 'commit' })
      await page.waitForURL((url) => {
        return url.pathname === '/login/start' && url.searchParams.get('return-to') === path
      })
    })
  }

  await checkPage('/login/logged-out', async () => {
    await page.goto(`${baseUrl}/login/logged-out`)
    await page.getByRole('link', { name: 'Kirjaudu sisään' }).waitFor()
  })
}

async function checkPage(path, check) {
  try {
    await check()
  } catch (error) {
    throw new Error(`Virkailija page ${path} does not work`, { cause: error })
  }
}
