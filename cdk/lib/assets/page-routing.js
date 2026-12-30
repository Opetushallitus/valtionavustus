import cf from 'cloudfront'

const hakijaPages = [
  [/^\/avustushaku\/[^/]+\/$/, 'login'],
  [/^\/avustushaku\/[^/]+\/(nayta|esikatselu(\/[^/]+)?)$/, 'index'],
  [/^\/avustushaku\/[^/]+\/(loppuselvitys|valiselvitys)(\/esikatselu(\/[^/]+)?)?$/, 'selvitys'],
  [/^\/avustushaku\/[^/]+\/hakemus\/[^/]+\/yhteystiedot$/, 'yhteystiedot'],
  [/^\/statsunderstod\/[^/]+\/$/, 'login'],
  [/^\/statsunderstod\/[^/]+\/(visa|forhandsvisning\/[^/]+)$/, 'index'],
  [/^\/muutoshakemus(\/paatos)?$/, 'muutoshakemus'],
]

const virkailijaPages = [
  [/^\/avustushaku\//, 'index'],
  [/^\/admin\//, 'admin'],
  [/^\/yhteenveto\//, 'summary'],
  [/^\/haku\//, 'search'],
  [/^\/admin-ui\/va-code-values/, 'codevalues'],
  [/^\/login\/logged-out$/, 'login'],
]

function handler(event) {
  const request = event.request
  // The same masking as in log-masked-path.js, because an address pattern can have only one viewer request function
  cf.logCustomData(request.uri.replace(/([0-9a-f]{6})[0-9a-f]{54}([0-9a-f]{4})/g, '$1***$2'))

  const isVirkailija = request.headers.host.value.includes('virkailija.')
  const pages = isVirkailija ? virkailijaPages : hakijaPages
  const page = pages.find((candidate) => candidate[0].test(request.uri))

  if (!page) {
    return {
      statusCode: 404,
      statusDescription: 'Not Found',
      headers: { 'content-type': { value: 'text/html; charset=utf-8' } },
      body: '<p>Page not found.</p>',
    }
  }

  request.uri = `/${isVirkailija ? 'virkailija' : 'hakija'}/${page[1]}.html`
  return request
}
