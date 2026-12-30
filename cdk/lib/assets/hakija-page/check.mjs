export async function checkHakijaPage(page, url) {
  const failures = new Set()
  page.on('response', (response) => {
    if (response.status() >= 400) {
      failures.add(`${new URL(response.url()).pathname} HTTP ${response.status()}`)
    }
  })
  page.on('requestfailed', (request) => {
    failures.add(`${new URL(request.url()).pathname} failed to load`)
  })

  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Hakija did not finish loading within 10 seconds')),
      10_000
    )
  })
  try {
    await Promise.race([render(page, url), deadline])
    if (failures.size) throw new Error('Hakija resources failed to load')
  } finally {
    clearTimeout(timer)
    for (const failure of failures) console.error(failure)
  }
}

async function render(page, url) {
  const response = await page.goto(url, { waitUntil: 'load' })
  if (response?.status() !== 200 || page.url() !== url) {
    throw new Error(`Unexpected hakija page or HTTP status ${response?.status()}`)
  }

  await page.locator('#primary-email').waitFor()
  await page.locator('#submit').waitFor()
  await page.locator('#logo').waitFor()
  await page.waitForLoadState('networkidle')

  await page.evaluate(async () => {
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      if (!link.sheet) throw new Error(`Could not load stylesheet ${new URL(link.href).pathname}`)
    }
    await document.fonts.ready
    for (const font of document.fonts) {
      if (font.status === 'error') throw new Error(`Could not load font ${font.family}`)
    }
    for (const image of document.images) {
      await image.decode().catch(() => {
        throw new Error(`Could not decode ${new URL(image.src).pathname}`)
      })
    }
  })
}
