import { Stack, type StackProps } from 'aws-cdk-lib'
import type { Distribution } from 'aws-cdk-lib/aws-cloudfront'
import { CfnDelivery, CfnDeliveryDestination, CfnDeliverySource } from 'aws-cdk-lib/aws-logs'
import type { IBucket } from 'aws-cdk-lib/aws-s3'
import type { Environment } from './va-env-stage'

interface CdnAccessLogDeliveryStackProps extends StackProps {
  distribution: Distribution
  bucket: IBucket
}

// Paths, query strings, cookies and referers are left out, because they can carry access keys to hakemukset.
// The CloudFront Functions write the path with masked keys to viewer-request-log-data.
const LOGGED_FIELDS = [
  'date',
  'time',
  'x-edge-location',
  'c-ip',
  'x-forwarded-for',
  'cs-method',
  'x-host-header',
  'viewer-request-log-data',
  'cs(User-Agent)',
  'sc-status',
  'sc-bytes',
  'sc-content-type',
  'time-taken',
  'time-to-first-byte',
  'x-edge-result-type',
  'x-edge-detailed-result-type',
  'x-edge-request-id',
  'cs-protocol',
  'ssl-protocol',
]

export class CdnAccessLogDeliveryStack extends Stack {
  constructor(scope: Environment, id: string, props: CdnAccessLogDeliveryStackProps) {
    super(scope, id, props)

    const source = new CfnDeliverySource(this, 'source', {
      name: `va-cdn-access-logs-${scope.env}`,
      logType: 'ACCESS_LOGS',
      resourceArn: props.distribution.distributionArn,
    })
    const destination = new CfnDeliveryDestination(this, 'destination', {
      name: `va-cdn-access-logs-${scope.env}`,
      destinationResourceArn: props.bucket.bucketArn,
      outputFormat: 'json',
    })
    new CfnDelivery(this, 'delivery', {
      deliverySourceName: source.ref,
      deliveryDestinationArn: destination.attrArn,
      recordFields: LOGGED_FIELDS,
    })
  }
}
