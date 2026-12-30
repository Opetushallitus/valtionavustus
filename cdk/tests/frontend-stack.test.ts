import * as assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import * as cdk from 'aws-cdk-lib'
import { FrontendStack } from '../lib/frontend-stack'
import { Environment } from '../lib/va-env-stage'

describe('FrontendStack', () => {
  before(() => {
    process.env.REVISION = 'test'
    process.env.AWS_ACCOUNT_ID_DEV = '111111111111'
    process.env.AWS_ACCOUNT_ID_QA = '222222222222'
    process.env.AWS_ACCOUNT_ID_PROD = '333333333333'
  })

  for (const env of ['qa', 'prod'] as const) {
    it(`can't be created in ${env}`, () => {
      const stage = new Environment(new cdk.App(), env)

      assert.throws(
        () => new FrontendStack(stage, 'frontend', { frontendPath: 'unused' }),
        new Error(`The frontend is not served from S3 in ${env}`)
      )
    })
  }
})
