import { it } from 'node:test'
import * as assert from 'node:assert/strict'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Distribution } from 'aws-cdk-lib/aws-cloudfront'
import { HttpOrigin } from 'aws-cdk-lib/aws-cloudfront-origins'
import { Bucket } from 'aws-cdk-lib/aws-s3'
import { CdnAccessLogDeliveryStack } from '../lib/cdn-access-log-stack'
import { Environment } from '../lib/va-env-stage'

it('CDN access logs leave out the fields that carry access keys', () => {
  process.env.AWS_ACCOUNT_ID_DEV = '12345'
  process.env.AWS_ACCOUNT_ID_QA = '54321'
  process.env.AWS_ACCOUNT_ID_PROD = '67890'
  process.env.REVISION = 'test'
  const env = new Environment(new cdk.App(), 'dev')
  const cdn = new cdk.Stack(env, 'cdn', { crossRegionReferences: true })
  const template = Template.fromStack(
    new CdnAccessLogDeliveryStack(env, 'delivery', {
      distribution: new Distribution(cdn, 'distribution', {
        defaultBehavior: { origin: new HttpOrigin('example.com') },
      }),
      bucket: new Bucket(cdn, 'logs', { bucketName: 'access-logs' }),
      crossRegionReferences: true,
      env: { region: 'us-east-1' },
    })
  )

  template.hasResourceProperties('AWS::Logs::Delivery', {
    RecordFields: Match.arrayWith(['viewer-request-log-data', 'sc-status']),
  })
  const [delivery] = Object.values(template.findResources('AWS::Logs::Delivery'))
  for (const field of ['cs-uri-stem', 'cs-uri-query', 'cs(Cookie)', 'cs(Referer)']) {
    assert.ok(!delivery.Properties.RecordFields.includes(field), field)
  }
})
