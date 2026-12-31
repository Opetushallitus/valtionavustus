import { describe, it, test } from 'node:test'
import * as assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as vm from 'node:vm'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager'
import { ARecord, PublicHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53'
import { Bucket } from 'aws-cdk-lib/aws-s3'
import { CdnStack } from '../lib/cdn-stack'
import {
  HAKIJA_PAGES,
  PAGE_CLOUDFRONT_PATHS,
  pageRoutingCode,
  VIRKAILIJA_PAGES,
} from '../lib/frontend-pages'
import { Environment } from '../lib/va-env-stage'

const logMaskedPathCode = fs.readFileSync(
  path.join(__dirname, '../lib/assets/log-masked-path.js'),
  'utf8'
)

function loadCloudFrontFunction(code: string) {
  const loggedPaths: string[] = []
  const context: vm.Context = vm.createContext({
    cf: { logCustomData: (data: string) => loggedPaths.push(data) },
  })
  vm.runInContext(code.replace("import cf from 'cloudfront'", ''), context)

  function handle(host: string, uri: string) {
    return context.handler({ request: { uri, headers: { host: { value: host } } } })
  }
  return { handle, loggedPaths }
}

function createCdnTemplate({ frontendInS3 }: { frontendInS3: boolean }): Template {
  process.env.AWS_ACCOUNT_ID_DEV = '12345'
  process.env.AWS_ACCOUNT_ID_QA = '54321'
  process.env.AWS_ACCOUNT_ID_PROD = '67890'
  process.env.REVISION = 'test'
  const env = new Environment(new cdk.App(), 'dev')
  const resources = new cdk.Stack(env, 'resources')
  const zone = new PublicHostedZone(resources, 'zone', { zoneName: 'example.com' })

  return Template.fromStack(
    new CdnStack(env, 'cdn', {
      domains: {
        hakijaDomain: 'hakija.example.com',
        hakijaDomainSv: 'hakija-sv.example.com',
        virkailijaDomain: 'virkailija.example.com',
      },
      zones: { hakijaZone: zone, hakijaZoneSv: zone, virkailijaZone: zone },
      loadBalancerARecord: new ARecord(resources, 'load-balancer', {
        zone,
        target: RecordTarget.fromIpAddresses('192.0.2.1'),
      }),
      sslCertificate: new Certificate(resources, 'certificate', { domainName: 'example.com' }),
      frontend: frontendInS3
        ? {
            bucket: new Bucket(resources, 'frontend'),
            pagesPath: path.join(__dirname, '../lib/assets/maintenance-page'),
          }
        : undefined,
    })
  )
}

describe('CDN with the frontend in S3', () => {
  const template = createCdnTemplate({ frontendInS3: true })

  it('lets only this distribution read the bucket, and only over TLS', () => {
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: [
          Match.objectLike({
            Effect: 'Allow',
            Principal: { Service: 'cloudfront.amazonaws.com' },
            Action: ['s3:GetObject', 's3:ListBucket'],
            Condition: { StringEquals: { 'AWS:SourceArn': Match.anyValue() } },
          }),
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ],
      },
    })
  })

  it('does not send page addresses to other sites', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: {
        SecurityHeadersConfig: Match.objectLike({
          ReferrerPolicy: { ReferrerPolicy: 'same-origin', Override: true },
        }),
      },
    })
  })

  const canaryProperties = {
    Name: 'va-frontend-dev',
    BrowserConfigs: [{ BrowserType: 'FIREFOX' }],
    DryRunAndUpdate: true,
    RunConfig: Match.objectLike({
      EnvironmentVariables: {
        HAKIJA_URL: 'https://hakija.example.com',
        HAKIJA_SV_URL: 'https://hakija-sv.example.com',
        VIRKAILIJA_URL: 'https://virkailija.example.com',
        REVISION: 'test',
      },
    }),
    Schedule: Match.objectLike({ Expression: 'rate(5 minutes)' }),
  }

  it('checks the frontend in every deploy and every five minutes', () => {
    template.hasResourceProperties('AWS::Synthetics::Canary', canaryProperties)
  })

  it('publishes the pages before CloudFront changes, and checks them last', () => {
    const [pagesId] = Object.keys(
      template.findResources('Custom::CDKBucketDeployment', {
        Properties: { Prune: false },
      })
    )
    const distributionId = template.getResourceId('AWS::CloudFront::Distribution')
    const recordIds = Object.keys(template.findResources('AWS::Route53::RecordSet'))
    const policyId = template.getResourceId('AWS::S3::BucketPolicy', {
      Properties: {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({ Principal: { Service: 'cloudfront.amazonaws.com' } }),
          ]),
        },
      },
    })

    template.hasResource('AWS::CloudFront::Distribution', {
      DependsOn: Match.arrayWith([pagesId]),
    })
    const [canary] = Object.values(template.findResources('AWS::Synthetics::Canary'))
    assert.equal(recordIds.length, 3)
    for (const id of [distributionId, policyId, ...recordIds]) {
      assert.ok(canary.DependsOn.includes(id), `the canary waits for ${id}`)
    }
  })

  function runsFunction(name: string) {
    const [functionId] = Object.keys(
      template.findResources('AWS::CloudFront::Function', {
        Properties: { Name: Match.stringLikeRegexp(name) },
      })
    )
    return [
      {
        EventType: 'viewer-request',
        FunctionARN: { 'Fn::GetAtt': [functionId, 'FunctionARN'] },
      },
    ]
  }

  it('routes pages, and logs the masked path of bundles and backend requests', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        DefaultCacheBehavior: Match.objectLike({
          FunctionAssociations: runsFunction('logmaskedpath'),
        }),
        CacheBehaviors: Match.arrayWith([
          Match.objectLike({
            PathPattern: '/hakija/js/*',
            FunctionAssociations: runsFunction('logmaskedpath'),
          }),
          Match.objectLike({
            PathPattern: '/avustushaku/*',
            FunctionAssociations: runsFunction('pagerouting'),
          }),
        ]),
      },
    })
  })
})

describe('CDN without the frontend in S3', () => {
  const template = createCdnTemplate({ frontendInS3: false })

  it('serves only the maintenance page from S3', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: {
        DefaultCacheBehavior: Match.objectLike({ FunctionAssociations: Match.absent() }),
        CacheBehaviors: [Match.objectLike({ PathPattern: '/maintenance-page/*' })],
      },
    })
  })

  it('has no frontend check', () => {
    template.resourceCountIs('AWS::Synthetics::Canary', 0)
  })
})

describe('masked path in the access log', () => {
  const userKey = `3fa91c${'0123456789abcdef'.repeat(4).slice(0, 54)}b27e`
  const token = `77d0e2${'fedcba9876543210'.repeat(4).slice(0, 54)}9c41`

  for (const [name, code] of [
    ['log-masked-path', logMaskedPathCode],
    ['page-routing', pageRoutingCode()],
  ]) {
    test(`${name} shows only the ends of access keys`, () => {
      const { handle, loggedPaths } = loadCloudFrontFunction(code)
      handle('hakija.example.com', `/avustushaku/1/hakemus/${userKey}/yhteystiedot`)
      handle('hakija.example.com', `/api/${userKey}/tokens/${token}/validate/`)
      handle('hakija.example.com', '/hakija/js/commons.3d80c0b9f1bf1ffc7204.js')
      assert.deepEqual(loggedPaths, [
        '/avustushaku/1/hakemus/3fa91c***b27e/yhteystiedot',
        '/api/3fa91c***b27e/tokens/77d0e2***9c41/validate/',
        '/hakija/js/commons.3d80c0b9f1bf1ffc7204.js',
      ])
    })
  }

  test('log-masked-path.js passes the request on unchanged', () => {
    const { handle } = loadCloudFrontFunction(logMaskedPathCode)
    const uri = `/api/avustushaku/1/hakemus/${userKey}/muutoshakemus`
    assert.equal(handle('hakija.example.com', uri).uri, uri)
  })
})

describe('page routing', () => {
  const HAKIJA = 'dev.valtionavustukset.oph.fi'
  const HAKIJA_SV = 'dev.statsunderstod.oph.fi'
  const VIRKAILIJA = 'dev.virkailija.valtionavustukset.oph.fi'

  const { handle: route } = loadCloudFrontFunction(pageRoutingCode())

  const pages = [
    [HAKIJA, '/avustushaku/1/', '/hakija/login.html'],
    [HAKIJA, '/avustushaku/1/nayta', '/hakija/index.html'],
    [HAKIJA, '/avustushaku/1/esikatselu', '/hakija/index.html'],
    [HAKIJA, '/avustushaku/1/esikatselu/abc', '/hakija/index.html'],
    [HAKIJA, '/avustushaku/1/loppuselvitys', '/hakija/selvitys.html'],
    [HAKIJA, '/avustushaku/1/valiselvitys/esikatselu/2', '/hakija/selvitys.html'],
    [HAKIJA, '/avustushaku/1/hakemus/abc/yhteystiedot', '/hakija/yhteystiedot.html'],
    [HAKIJA, '/muutoshakemus', '/hakija/muutoshakemus.html'],
    [HAKIJA, '/muutoshakemus/paatos', '/hakija/muutoshakemus.html'],
    [HAKIJA_SV, '/statsunderstod/1/', '/hakija/login.html'],
    [HAKIJA_SV, '/statsunderstod/1/visa', '/hakija/index.html'],
    [HAKIJA_SV, '/statsunderstod/1/forhandsvisning/abc', '/hakija/index.html'],
    [VIRKAILIJA, '/avustushaku/1/hakemus/2/arviointi/', '/virkailija/index.html'],
    [VIRKAILIJA, '/admin/haku-editor/', '/virkailija/admin.html'],
    [VIRKAILIJA, '/yhteenveto/avustushaku/1/', '/virkailija/summary.html'],
    [VIRKAILIJA, '/haku/', '/virkailija/search.html'],
    [VIRKAILIJA, '/admin-ui/va-code-values/', '/virkailija/codevalues.html'],
    [VIRKAILIJA, '/login/logged-out', '/virkailija/login.html'],
  ]

  for (const [host, uri, page] of pages) {
    test(`${host}${uri} opens ${page}`, () => {
      assert.equal(route(host, uri).uri, page)
    })
  }

  test('CloudFront sends every page to the page routing', () => {
    const patterns = PAGE_CLOUDFRONT_PATHS.map(
      (path) => new RegExp(`^${path.replace(/\*/g, '.*')}$`)
    )
    for (const [, uri] of pages) {
      assert.ok(
        patterns.some((pattern) => pattern.test(uri)),
        `${uri} matches no cloudFrontPath`
      )
    }
  })

  test('every page has an example above', () => {
    for (const { address } of [...HAKIJA_PAGES, ...VIRKAILIJA_PAGES]) {
      assert.ok(
        pages.some(([, uri]) => address.test(uri)),
        `${address} has no example page`
      )
    }
  })

  test('the page tables are defined before the handler, as CloudFront requires', () => {
    const [beforeHandler] = pageRoutingCode().split('function handler')
    assert.match(beforeHandler, /const hakijaPages =/)
    assert.match(beforeHandler, /const virkailijaPages =/)
  })

  test('unknown pages are not found', () => {
    assert.equal(route(HAKIJA, '/avustushaku/1/tuntematon').statusCode, 404)
    assert.equal(route(HAKIJA, '/admin/haku-editor/').statusCode, 404)
  })
})
