import * as path from 'node:path'
import { Duration, Stack, type StackProps } from 'aws-cdk-lib'
import { BlockPublicAccess, Bucket, BucketEncryption, type IBucket } from 'aws-cdk-lib/aws-s3'
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment'
import type { ValtionavustusEnvironment } from './va-context'
import type { Environment } from './va-env-stage'

interface FrontendStackProps extends StackProps {
  frontendPath: string
}

interface FrontendPagesStackProps extends FrontendStackProps {
  bucket: IBucket
}

const DEPLOYMENT_MEMORY_MB = 512
const ENVIRONMENTS_WITH_FRONTEND_IN_S3: ValtionavustusEnvironment[] = ['dev']

export class FrontendStack extends Stack {
  readonly bucket: Bucket

  constructor(scope: Environment, id: string, props: FrontendStackProps) {
    super(scope, id, props)

    if (!ENVIRONMENTS_WITH_FRONTEND_IN_S3.includes(scope.env)) {
      throw new Error(`The frontend is not served from S3 in ${scope.env}`)
    }

    // The bucket policy is in the CDN stack, because it refers to the distribution
    this.bucket = new Bucket(this, 'frontend', {
      bucketName: `oph-va-frontend-${scope.env}`,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      versioned: true,
      lifecycleRules: [
        { noncurrentVersionExpiration: Duration.days(1), noncurrentVersionsToRetain: 5 },
      ],
    })

    new BucketDeployment(this, 'bundles', {
      destinationBucket: this.bucket,
      sources: [Source.asset(path.join(props.frontendPath, 'bundles/public'))],
      cacheControl: [
        CacheControl.setPublic(),
        CacheControl.maxAge(Duration.days(365)),
        CacheControl.immutable(),
      ],
      memoryLimit: DEPLOYMENT_MEMORY_MB,
      // Open pages from earlier versions still ask for their own bundles
      prune: false,
    })

    new BucketDeployment(this, 'static-files', {
      destinationBucket: this.bucket,
      sources: [Source.asset(path.join(props.frontendPath, 'static/public'))],
      cacheControl: [CacheControl.noCache()],
      memoryLimit: DEPLOYMENT_MEMORY_MB,
      prune: false,
    })
  }
}

export class FrontendPagesStack extends Stack {
  constructor(scope: Environment, id: string, props: FrontendPagesStackProps) {
    super(scope, id, props)

    new BucketDeployment(this, 'pages', {
      destinationBucket: props.bucket,
      sources: [Source.asset(path.join(props.frontendPath, 'pages/public'))],
      cacheControl: [CacheControl.noCache()],
      memoryLimit: DEPLOYMENT_MEMORY_MB,
      prune: false,
    })
  }
}
