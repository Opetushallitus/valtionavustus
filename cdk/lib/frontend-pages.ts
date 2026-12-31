import * as fs from 'node:fs'
import * as path from 'node:path'

interface FrontendPage {
  cloudFrontPath: string
  address: RegExp
  page: string
}

export const HAKIJA_PAGES: FrontendPage[] = [
  {
    cloudFrontPath: '/avustushaku/*',
    address: /^\/avustushaku\/[^/]+\/$/,
    page: 'login',
  },
  {
    cloudFrontPath: '/avustushaku/*',
    address: /^\/avustushaku\/[^/]+\/(nayta|esikatselu(\/[^/]+)?)$/,
    page: 'index',
  },
  {
    cloudFrontPath: '/avustushaku/*',
    address: /^\/avustushaku\/[^/]+\/(loppuselvitys|valiselvitys)(\/esikatselu(\/[^/]+)?)?$/,
    page: 'selvitys',
  },
  {
    cloudFrontPath: '/avustushaku/*',
    address: /^\/avustushaku\/[^/]+\/hakemus\/[^/]+\/yhteystiedot$/,
    page: 'yhteystiedot',
  },
  {
    cloudFrontPath: '/statsunderstod/*',
    address: /^\/statsunderstod\/[^/]+\/$/,
    page: 'login',
  },
  {
    cloudFrontPath: '/statsunderstod/*',
    address: /^\/statsunderstod\/[^/]+\/(visa|forhandsvisning\/[^/]+)$/,
    page: 'index',
  },
  {
    cloudFrontPath: '/muutoshakemus',
    address: /^\/muutoshakemus$/,
    page: 'muutoshakemus',
  },
  {
    cloudFrontPath: '/muutoshakemus/paatos',
    address: /^\/muutoshakemus\/paatos$/,
    page: 'muutoshakemus',
  },
]

export const VIRKAILIJA_PAGES: FrontendPage[] = [
  { cloudFrontPath: '/avustushaku/*', address: /^\/avustushaku\//, page: 'index' },
  { cloudFrontPath: '/admin/*', address: /^\/admin\//, page: 'admin' },
  { cloudFrontPath: '/yhteenveto/*', address: /^\/yhteenveto\//, page: 'summary' },
  { cloudFrontPath: '/haku/*', address: /^\/haku\//, page: 'search' },
  {
    cloudFrontPath: '/admin-ui/va-code-values*',
    address: /^\/admin-ui\/va-code-values/,
    page: 'codevalues',
  },
  { cloudFrontPath: '/login/logged-out', address: /^\/login\/logged-out$/, page: 'login' },
]

export const PAGE_CLOUDFRONT_PATHS = [
  ...new Set([...HAKIJA_PAGES, ...VIRKAILIJA_PAGES].map(({ cloudFrontPath }) => cloudFrontPath)),
]

export function pageRoutingCode(): string {
  const handler = fs.readFileSync(path.join(__dirname, 'assets/page-routing.js'), 'utf8')
  // The tables must come first, because in CloudFront the handler can't read a const defined after it
  return [
    "import cf from 'cloudfront'\n",
    `const hakijaPages = ${toJavaScript(HAKIJA_PAGES)}`,
    `const virkailijaPages = ${toJavaScript(VIRKAILIJA_PAGES)}`,
    handler,
  ].join('\n')
}

function toJavaScript(pages: FrontendPage[]): string {
  const rows = pages.map(({ address, page }) => `  { address: ${address}, page: '${page}' },\n`)
  return `[\n${rows.join('')}]\n`
}
