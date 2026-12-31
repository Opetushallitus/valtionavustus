import * as cdk from 'aws-cdk-lib'
import * as path from 'node:path'
import {
  AllowedMethods,
  type BehaviorOptions,
  CachePolicy,
  Distribution,
  Function,
  type FunctionAssociation,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  OriginAccessIdentity,
  OriginProtocolPolicy,
  OriginRequestPolicy,
  ResponseHeadersPolicy,
  S3OriginAccessControl,
  SSLMethod,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import { AnyPrincipal, Effect, PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import { Bucket, BucketPolicy, type IBucket } from 'aws-cdk-lib/aws-s3'
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment'
import { Environment } from './va-env-stage'
import { ARecord, PublicHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53'
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets'
import { BrowserType, Canary, Code, Schedule } from 'aws-cdk-lib/aws-synthetics'
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager'
import { Duration } from 'aws-cdk-lib'
import { BROWSER_RUNTIME, CANARY_RESULTS_EXPIRY } from './canary-settings'
import { PAGE_CLOUDFRONT_PATHS, pageRoutingCode } from './frontend-pages'
import { cloudFrontOriginReadTimeout } from './timeouts'

export interface Domains {
  hakijaDomain: string
  hakijaDomainSv: string
  virkailijaDomain: string
}

export interface HostedZones {
  hakijaZone: PublicHostedZone
  hakijaZoneSv: PublicHostedZone
  virkailijaZone: PublicHostedZone
}

interface FrontendInS3 {
  bucket: IBucket
  pagesPath: string
}

interface CdnStackProps extends cdk.StackProps {
  loadBalancerARecord: ARecord
  domains: Domains
  zones: HostedZones
  sslCertificate: Certificate
  frontend?: FrontendInS3
}

export const FRONTEND_CHECK_INTERVAL = Duration.minutes(5)

const BUNDLE_PATHS = ['/hakija/js/*', '/virkailija/js/*']
const STATIC_FILE_PATHS = [
  '/favicon.ico',
  '/robots.txt',
  '/img/*',
  '/hakija/img/*',
  '/virkailija/img/*',
  '/liitteet/*',
]

export class CdnStack extends cdk.Stack {
  cdnDistribution: Distribution
  frontendCanary?: Canary

  constructor(scope: Environment, id: string, props: CdnStackProps) {
    super(scope, id, props)

    const { domains, zones, loadBalancerARecord, sslCertificate, frontend } = props
    const { hakijaDomain, hakijaDomainSv, virkailijaDomain } = domains
    const { hakijaZone, hakijaZoneSv, virkailijaZone } = zones

    /* ---------- Maintenance page content --------------- */
    const bucketName = `oph-va-static-pages-${scope.env}`
    const staticPagesBucket = new Bucket(this, 'va-static-page-bucket', {
      bucketName: bucketName,
    })

    new BucketDeployment(this, 'va-static-page-bucket-deployment', {
      destinationBucket: staticPagesBucket,
      sources: [Source.asset(path.join(__dirname, 'assets/maintenance-page'))],
      cacheControl: [CacheControl.noCache()],
      destinationKeyPrefix: 'maintenance-page/', // This must match with CDN "path pattern"
    })

    const oai = new OriginAccessIdentity(this, 'cdn-origin-access-identity')
    staticPagesBucket.grantRead(oai)

    /* ---------- CDN --------------- */
    const maskedPathLogging = frontend
      ? [
          this.viewerRequestFunction(
            'log-masked-path',
            FunctionCode.fromFile({ filePath: path.join(__dirname, 'assets/log-masked-path.js') })
          ),
        ]
      : undefined

    this.cdnDistribution = new Distribution(this, 'va-cdn-distribution', {
      domainNames: [hakijaDomain, hakijaDomainSv, virkailijaDomain],
      certificate: sslCertificate,
      sslSupportMethod: SSLMethod.SNI,
      defaultBehavior: {
        origin: new origins.HttpOrigin(loadBalancerARecord.domainName, {
          protocolPolicy: OriginProtocolPolicy.HTTPS_ONLY,
          readTimeout: cloudFrontOriginReadTimeout,
        }),
        allowedMethods: AllowedMethods.ALLOW_ALL,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        functionAssociations: maskedPathLogging,
      },
      errorResponses: [
        { httpStatus: 500, responsePagePath: '/maintenance-page/index.html' },
        { httpStatus: 502, responsePagePath: '/maintenance-page/index.html' },
        { httpStatus: 503, responsePagePath: '/maintenance-page/index.html' },
        { httpStatus: 504, responsePagePath: '/maintenance-page/index.html' },
      ],
      additionalBehaviors: {
        '/maintenance-page/*': {
          origin: new origins.S3Origin(staticPagesBucket, {
            originAccessIdentity: oai,
          }),
          allowedMethods: AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: CachePolicy.CACHING_DISABLED,
        },
        ...(frontend ? this.frontendBehaviors(frontend.bucket, domains, maskedPathLogging) : {}),
      },
      enableIpv6: false,
    })

    /* ---------- CDN DNS Records --------------- */
    const hakijaRecord = new ARecord(this, 'cdn-hakija-fi-a-alias-record', {
      zone: hakijaZone,
      recordName: `${hakijaDomain}.`,
      target: RecordTarget.fromAlias(new CloudFrontTarget(this.cdnDistribution)),
      comment: 'CDN A record "alias" for hakija FI',
    })
    const hakijaSvRecord = new ARecord(this, 'cdn-hakija-sv-a-alias-record', {
      zone: hakijaZoneSv,
      recordName: `${hakijaDomainSv}.`,
      target: RecordTarget.fromAlias(new CloudFrontTarget(this.cdnDistribution)),
      comment: 'CDN A record "alias" for hakija SV',
    })
    const virkailijaRecord = new ARecord(this, 'cdn-virkailija-a-alias-record', {
      zone: virkailijaZone,
      recordName: `${virkailijaDomain}.`,
      target: RecordTarget.fromAlias(new CloudFrontTarget(this.cdnDistribution)),
      comment: 'CDN A record "alias" for virkailija',
    })

    if (frontend) {
      const pages = this.publishPages(frontend)
      this.cdnDistribution.node.addDependency(pages)
      const bucketPolicy = this.allowOnlyCdnToRead(frontend.bucket)

      this.frontendCanary = this.checkFrontendOnDeploy(scope, domains)
      this.frontendCanary.node.addDependency(
        this.cdnDistribution,
        bucketPolicy,
        hakijaRecord,
        hakijaSvRecord,
        virkailijaRecord
      )
    }
  }

  private publishPages({ bucket, pagesPath }: FrontendInS3): BucketDeployment {
    return new BucketDeployment(this, 'frontend-pages', {
      destinationBucket: bucket,
      sources: [Source.asset(pagesPath)],
      cacheControl: [CacheControl.noCache()],
      prune: false,
    })
  }

  // A failed check fails the update of this stack, and CloudFormation restores the previous pages and CDN settings
  private checkFrontendOnDeploy(scope: Environment, domains: Domains): Canary {
    return new Canary(this, 'frontend-check', {
      canaryName: `va-frontend-${scope.env}`,
      runtime: BROWSER_RUNTIME,
      browserConfigs: [BrowserType.FIREFOX],
      schedule: Schedule.rate(FRONTEND_CHECK_INTERVAL),
      dryRunAndUpdate: true,
      artifactsBucketLifecycleRules: CANARY_RESULTS_EXPIRY,
      environmentVariables: {
        HAKIJA_URL: `https://${domains.hakijaDomain}`,
        HAKIJA_SV_URL: `https://${domains.hakijaDomainSv}`,
        VIRKAILIJA_URL: `https://${domains.virkailijaDomain}`,
        // The dry run needs a change in the canary, and this changes in every deploy
        REVISION: scope.currentGitRevision,
      },
      test: {
        code: Code.fromAsset(path.join(__dirname, 'assets', 'frontend')),
        handler: 'index.handler',
      },
    })
  }

  private viewerRequestFunction(name: string, code: FunctionCode): FunctionAssociation {
    return {
      function: new Function(this, name, {
        code,
        runtime: FunctionRuntime.JS_2_0,
      }),
      eventType: FunctionEventType.VIEWER_REQUEST,
    }
  }

  private frontendBehaviors(
    bucket: IBucket,
    domains: Domains,
    maskedPathLogging?: FunctionAssociation[]
  ): Record<string, BehaviorOptions> {
    const { originAccessControlId } = new S3OriginAccessControl(this, 'frontend-access-control')
    // withOriginAccessControl would add the policy to the bucket's stack, and the stacks would depend on each other
    const origin = origins.S3BucketOrigin.withBucketDefaults(bucket, { originAccessControlId })

    const file: BehaviorOptions = {
      origin,
      allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
      viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: CachePolicy.CACHING_OPTIMIZED,
      responseHeadersPolicy: this.frontendHeaders(domains),
      functionAssociations: maskedPathLogging,
    }
    const page: BehaviorOptions = {
      ...file,
      cachePolicy: CachePolicy.CACHING_DISABLED,
      functionAssociations: [
        this.viewerRequestFunction('page-routing', FunctionCode.fromInline(pageRoutingCode())),
      ],
    }

    return Object.fromEntries([
      ...[...BUNDLE_PATHS, ...STATIC_FILE_PATHS].map((pattern) => [pattern, file]),
      ...PAGE_CLOUDFRONT_PATHS.map((pattern) => [pattern, page]),
    ])
  }

  // The same headers as the backend adds in oph.common.server. Referrer-Policy is only here,
  // and it keeps access keys in page addresses from other sites.
  private frontendHeaders(domains: Domains): ResponseHeadersPolicy {
    const ownSites = Object.values(domains)
      .map((domain) => `https://${domain}`)
      .join(' ')

    return new ResponseHeadersPolicy(this, 'frontend-headers', {
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          contentSecurityPolicy: [
            `default-src 'self' ${ownSites}`,
            `connect-src 'self' ${ownSites}`,
            "object-src 'none'",
            'font-src *',
            "style-src * 'unsafe-inline'",
            "style-src-attr * 'unsafe-inline'",
            "style-src-elem * 'unsafe-inline'",
            'img-src * data:',
            'report-uri /api/healthcheck/csp-report',
          ].join('; '),
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
        frameOptions: { frameOption: HeadersFrameOption.SAMEORIGIN, override: true },
        contentTypeOptions: { override: true },
        referrerPolicy: { referrerPolicy: HeadersReferrerPolicy.SAME_ORIGIN, override: true },
      },
      customHeadersBehavior: {
        customHeaders: [{ header: 'X-Robots-Tag', value: 'noindex', override: true }],
      },
    })
  }

  private allowOnlyCdnToRead(bucket: IBucket): BucketPolicy {
    const policy = new BucketPolicy(this, 'frontend-bucket-policy', { bucket })
    policy.document.addStatements(
      new PolicyStatement({
        principals: [new ServicePrincipal('cloudfront.amazonaws.com')],
        // Without ListBucket S3 answers 403 instead of 404 for a missing file
        actions: ['s3:GetObject', 's3:ListBucket'],
        resources: [bucket.bucketArn, bucket.arnForObjects('*')],
        conditions: { StringEquals: { 'AWS:SourceArn': this.cdnDistribution.distributionArn } },
      }),
      new PolicyStatement({
        effect: Effect.DENY,
        principals: [new AnyPrincipal()],
        actions: ['s3:*'],
        resources: [bucket.bucketArn, bucket.arnForObjects('*')],
        conditions: { Bool: { 'aws:SecureTransport': 'false' } },
      })
    )
    return policy
  }
}
