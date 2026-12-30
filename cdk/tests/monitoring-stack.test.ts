import * as assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Cluster, FargateService } from 'aws-cdk-lib/aws-ecs'
import { Vpc } from 'aws-cdk-lib/aws-ec2'
import { LogGroup } from 'aws-cdk-lib/aws-logs'
import { Secret } from 'aws-cdk-lib/aws-secretsmanager'
import { MonitoringStack, canaryStepName } from '../lib/monitoring-stack'
import { Environment } from '../lib/va-env-stage'

function createTemplate(): Template {
  const app = new cdk.App()
  process.env = {
    AWS_ACCOUNT_ID_DEV: '12345',
    AWS_ACCOUNT_ID_QA: '54321',
    AWS_ACCOUNT_ID_PROD: '67890',
    REVISION: 'test',
  }
  const stage = new Environment(app, 'prod')
  const dependencies = new cdk.Stack(stage, 'dependencies')
  const cluster = Cluster.fromClusterAttributes(dependencies, 'cluster', {
    clusterName: 'valtionavustukset-cluster',
    vpc: new Vpc(dependencies, 'vpc'),
  })
  const service = FargateService.fromFargateServiceAttributes(dependencies, 'service', {
    cluster,
    serviceName: 'valtionavustukset',
  })

  return Template.fromStack(
    new MonitoringStack(stage, 'monitoring', {
      domains: {
        hakijaDomain: 'valtionavustukset.oph.fi',
        hakijaDomainSv: 'statsunderstod.oph.fi',
        virkailijaDomain: 'virkailija.valtionavustukset.oph.fi',
      },
      service,
      desiredCount: 1,
      loadBalancerFullName: 'app/va/789',
      hakijaTargetGroupFullName: 'targetgroup/hakija/123',
      virkailijaTargetGroupFullName: 'targetgroup/virkailija/456',
      applicationLogGroup: new LogGroup(dependencies, 'log-group'),
      pagerdutySecret: new Secret(dependencies, 'pagerduty', {
        secretName: '/pagerduty/cloudwatch',
      }),
    })
  )
}

const healthChecks = ['hakija-fi', 'hakija-sv', 'virkailija']
const hakijaPages = {
  'hakija-page-fi': 'https://valtionavustukset.oph.fi/avustushaku/1/',
  'hakija-page-sv': 'https://statsunderstod.oph.fi/statsunderstod/1/',
}
const publicChecks = [...healthChecks, ...Object.keys(hakijaPages)]

describe('public health checks', () => {
  const template = createTemplate()

  test('runs HTTP and Firefox checks every minute', () => {
    for (const name of healthChecks) {
      template.hasResourceProperties('AWS::Synthetics::Canary', {
        Name: `va-${name}-prod`,
        Code: Match.objectLike({ BlueprintTypes: ['multi-checks'], Handler: Match.absent() }),
        Schedule: Match.objectLike({ Expression: 'rate(1 minute)' }),
        StartCanaryAfterCreation: true,
      })
    }
    for (const [name, url] of Object.entries(hakijaPages)) {
      template.hasResourceProperties('AWS::Synthetics::Canary', {
        Name: `va-${name}-prod`,
        BrowserConfigs: [{ BrowserType: 'FIREFOX' }],
        Code: Match.objectLike({ Handler: 'index.handler' }),
        RunConfig: Match.objectLike({ EnvironmentVariables: { PAGE_URL: url } }),
        Schedule: Match.objectLike({ Expression: 'rate(1 minute)' }),
        StartCanaryAfterCreation: true,
      })
    }
  })
})

describe('blueprint step names', () => {
  test('match the schema pattern the canary runtime enforces', () => {
    for (const domain of ['valtionavustukset.oph.fi', 'statsunderstod.oph.fi']) {
      assert.match(canaryStepName(domain), /^[a-zA-Z][a-zA-Z0-9_-]*$/)
    }
  })
})

describe('outage alarm', () => {
  const template = createTemplate()

  test('requires 15 failed one-minute periods for the same canary', () => {
    for (const name of publicChecks) {
      const canary = template.getResourceId('AWS::Synthetics::Canary', {
        Properties: { Name: `va-${name}-prod` },
      })
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: `valtionavustukset-${name}-unreachable`,
        Dimensions: [{ Name: 'CanaryName', Value: { Ref: canary } }],
        Namespace: 'CloudWatchSynthetics',
        MetricName: 'SuccessPercent',
        Statistic: 'Average',
        ComparisonOperator: 'LessThanThreshold',
        Threshold: 100,
        Period: 60,
        EvaluationPeriods: 15,
        DatapointsToAlarm: 15,
        TreatMissingData: 'ignore',
        AlarmActions: Match.absent(),
        OKActions: Match.absent(),
      })
    }
  })

  test('records missing canary samples separately without paging', () => {
    template.resourcePropertiesCountIs(
      'AWS::CloudWatch::Alarm',
      {
        MetricName: 'SuccessPercent',
        Statistic: 'SampleCount',
        Period: 60,
        EvaluationPeriods: 2,
        TreatMissingData: 'breaching',
        AlarmActions: Match.absent(),
        OKActions: Match.absent(),
      },
      publicChecks.length
    )
  })

  test('pages and resolves through PagerDuty even during deployments', () => {
    const topic = topicForWorker(template, 'index.pagerduty')
    template.hasResourceProperties('AWS::CloudWatch::CompositeAlarm', {
      AlarmName: 'valtionavustukset-site-unreachable-paging',
      ActionsSuppressor: Match.absent(),
      AlarmActions: [topic],
      OKActions: [topic],
    })
    template.resourcePropertiesCountIs(
      'AWS::CloudWatch::Alarm',
      { MetricName: 'DeploymentCount' },
      0
    )
  })

  test('combines the HTTP and page alarms into one incident', () => {
    const [page] = Object.values(
      template.findResources('AWS::CloudWatch::CompositeAlarm', {
        Properties: { AlarmName: 'valtionavustukset-site-unreachable-paging' },
      })
    )
    const rule = JSON.stringify(page.Properties.AlarmRule)
    for (const name of publicChecks) {
      const id = template.getResourceId('AWS::CloudWatch::Alarm', {
        Properties: { AlarmName: `valtionavustukset-${name}-unreachable` },
      })
      assert.ok(rule.includes(id))
    }
    assert.equal(rule.match(/ OR /g)?.length, publicChecks.length - 1)
  })
})

describe('certificate check', () => {
  const template = createTemplate()

  test('runs hourly in its own canary, away from the outage signal', () => {
    template.hasResourceProperties('AWS::Synthetics::Canary', {
      Name: 'va-certificate-check-prod',
      Schedule: Match.objectLike({ Expression: 'rate(60 minutes)' }),
      Code: Match.objectLike({ BlueprintTypes: ['multi-checks'] }),
    })
  })

  test('pages on its own, without deploy suppression', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-certificate-expiring',
      Namespace: 'CloudWatchSynthetics',
      MetricName: 'SuccessPercent',
      ComparisonOperator: 'LessThanThreshold',
      Threshold: 100,
      AlarmActions: Match.anyValue(),
    })
  })
})

function topicForWorker(template: Template, handler: string) {
  const worker = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Handler: handler },
  })
  const [mapping] = Object.values(
    template.findResources('AWS::Lambda::EventSourceMapping', {
      Properties: { FunctionName: { Ref: worker } },
    })
  )
  const [subscription] = Object.values(
    template.findResources('AWS::SNS::Subscription', {
      Properties: { Protocol: 'sqs', Endpoint: mapping.Properties.EventSourceArn },
    })
  )
  return subscription.Properties.TopicArn
}

describe('failed deployment', () => {
  const template = createTemplate()

  test('routes failed deployments to the Slack worker', () => {
    template.hasResourceProperties('AWS::Events::Rule', {
      Targets: [{ Arn: topicForWorker(template, 'index.slack') }],
      EventPattern: {
        source: ['aws.ecs'],
        'detail-type': ['ECS Deployment State Change'],
        detail: { eventName: ['SERVICE_DEPLOYMENT_FAILED'] },
        resources: Match.anyValue(),
      },
    })
  })
})

describe('saturation alarms', () => {
  const template = createTemplate()

  test('page on sustained cpu use, and resolve when it recovers', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-cpu-high',
      Namespace: 'AWS/ECS',
      MetricName: 'CPUUtilization',
      Statistic: 'Average',
      Threshold: 85,
      EvaluationPeriods: 3,
      TreatMissingData: 'notBreaching',
      AlarmActions: Match.anyValue(),
      OKActions: Match.anyValue(),
    })
  })

  test('page on sustained memory use, and resolve when it recovers', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-memory-high',
      Namespace: 'AWS/ECS',
      MetricName: 'MemoryUtilization',
      Statistic: 'Average',
      Threshold: 85,
      EvaluationPeriods: 2,
      TreatMissingData: 'notBreaching',
      AlarmActions: Match.anyValue(),
      OKActions: Match.anyValue(),
    })
  })
})

describe('db pool alarm', () => {
  const template = createTemplate()

  test('pages when threads keep waiting for a connection', () => {
    template.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ ($.message = "*Before cleanup stats*") && ($.message != "*waiting=0*") }',
      MetricTransformations: [
        Match.objectLike({ MetricNamespace: 'Valtionavustukset', MetricName: 'DbPoolWaiting' }),
      ],
    })
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-db-pool-exhausted',
      Namespace: 'Valtionavustukset',
      MetricName: 'DbPoolWaiting',
      AlarmActions: Match.anyValue(),
      OKActions: Match.anyValue(),
    })
  })
})

describe('alarm topic policy', () => {
  test('allows all CloudWatch alarms from this account to publish', () => {
    const template = createTemplate()
    const [topicId] = Object.keys(
      template.findResources('AWS::SNS::Topic', {
        Properties: { TopicName: 'valtionavustukset-alarms' },
      })
    )
    const statements = Object.values(template.findResources('AWS::SNS::TopicPolicy')).flatMap(
      (policy) => policy.Properties.PolicyDocument.Statement
    )
    const cloudwatchStatements = statements.filter(
      (statement) => statement.Principal?.Service === 'cloudwatch.amazonaws.com'
    )

    assert.equal(cloudwatchStatements.length, 1)
    const { Sid: _sid, ...statement } = cloudwatchStatements[0]
    assert.deepEqual(statement, {
      Effect: 'Allow',
      Action: 'sns:Publish',
      Principal: { Service: 'cloudwatch.amazonaws.com' },
      Resource: { Ref: topicId },
      Condition: {
        StringEquals: { 'aws:SourceAccount': '67890' },
      },
    })
  })
})

describe('pagerduty subscription', () => {
  test('queues service alarms for the PagerDuty worker without a direct HTTPS subscription', () => {
    const template = createTemplate()
    const topic = template.getResourceId('AWS::SNS::Topic', {
      Properties: { TopicName: 'valtionavustukset-alarms' },
    })
    assert.deepEqual(topicForWorker(template, 'index.pagerduty'), { Ref: topic })
    template.hasResourceProperties('AWS::Lambda::Function', {
      Handler: 'index.pagerduty',
      Environment: { Variables: { SECRET_ID: { 'Fn::ImportValue': Match.anyValue() } } },
    })
    template.resourcePropertiesCountIs('AWS::SNS::Subscription', { Protocol: 'https' }, 0)
  })
})
