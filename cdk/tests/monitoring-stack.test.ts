import * as assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Cluster, FargateService } from 'aws-cdk-lib/aws-ecs'
import { Vpc } from 'aws-cdk-lib/aws-ec2'
import { LogGroup } from 'aws-cdk-lib/aws-logs'
import { Secret } from 'aws-cdk-lib/aws-secretsmanager'
import { MonitoringStack, canaryStepName } from '../lib/monitoring-stack'
import type { ValtionavustusEnvironment } from '../lib/va-context'
import { Environment } from '../lib/va-env-stage'

function createTemplate(
  env: ValtionavustusEnvironment = 'prod',
  desiredCount = 1,
  { isFrontendInS3 = false } = {}
): Template {
  const app = new cdk.App()
  process.env = {
    AWS_ACCOUNT_ID_DEV: '12345',
    AWS_ACCOUNT_ID_QA: '54321',
    AWS_ACCOUNT_ID_PROD: '67890',
    REVISION: 'test',
  }
  const stage = new Environment(app, env)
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
      desiredCount,
      loadBalancerFullName: 'app/va/789',
      hakijaTargetGroupFullName: 'targetgroup/hakija/123',
      virkailijaTargetGroupFullName: 'targetgroup/virkailija/456',
      applicationLogGroup: new LogGroup(dependencies, 'log-group'),
      pagerdutySecret: new Secret(dependencies, 'pagerduty', {
        secretName: '/pagerduty/cloudwatch',
      }),
      isFrontendInS3,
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

  test('combines only the HTTP and page alarms, independently of capacity', () => {
    assertAlarmRule(
      template,
      'site-unreachable-paging',
      publicChecks.map((name) => `${name}-unreachable`)
    )
  })
})

function assertAlarmRule(template: Template, composite: string, alarms: string[]) {
  const [resource] = Object.values(
    template.findResources('AWS::CloudWatch::CompositeAlarm', {
      Properties: { AlarmName: `valtionavustukset-${composite}` },
    })
  )
  const rule = JSON.stringify(resource.Properties.AlarmRule)
  for (const name of alarms) {
    const id = template.getResourceId('AWS::CloudWatch::Alarm', {
      Properties: { AlarmName: `valtionavustukset-${name}` },
    })
    assert.ok(rule.includes(id), `Missing ${name} from ${composite}`)
  }
  assert.equal(rule.match(/ALARM\(/g)?.length, alarms.length)
  assert.equal(rule.match(/ OR /g)?.length, alarms.length - 1)
  assert.doesNotMatch(rule, /NOT | AND /)
}

describe('healthy capacity', () => {
  for (const desiredCount of [1, 2]) {
    test(`requires 60 minutes below the desired count of ${desiredCount} in one group`, () => {
      const template = createTemplate('prod', desiredCount)
      for (const [service, targetGroup] of Object.entries({
        hakija: 'targetgroup/hakija/123',
        virkailija: 'targetgroup/virkailija/456',
      })) {
        template.hasResourceProperties('AWS::CloudWatch::Alarm', {
          AlarmName: `valtionavustukset-${service}-low-capacity`,
          Namespace: 'AWS/ApplicationELB',
          MetricName: 'HealthyHostCount',
          Dimensions: [
            { Name: 'LoadBalancer', Value: 'app/va/789' },
            { Name: 'TargetGroup', Value: targetGroup },
          ],
          Statistic: 'Minimum',
          ComparisonOperator: 'LessThanThreshold',
          Threshold: desiredCount,
          Period: 60,
          EvaluationPeriods: 60,
          DatapointsToAlarm: 60,
          TreatMissingData: 'ignore',
          AlarmActions: Match.absent(),
          OKActions: Match.absent(),
        })
      }
    })
  }

  test('pages and recovers for either group independently of outages and deployments', () => {
    const template = createTemplate('prod', 2)
    const topic = topicForWorker(template, 'index.pagerduty')
    template.hasResourceProperties('AWS::CloudWatch::CompositeAlarm', {
      AlarmName: 'valtionavustukset-low-capacity',
      ActionsSuppressor: Match.absent(),
      AlarmActions: [topic],
      OKActions: [topic],
    })
    assertAlarmRule(template, 'low-capacity', ['hakija-low-capacity', 'virkailija-low-capacity'])
  })
})

describe('Handi', () => {
  const prod = createTemplate()
  for (const [alarm, metric, field] of [
    ['unsent-maksatus', 'OldestUnsentMaksatusMinutes', '$.oldestUnsentMaksatusMinutes'],
    ['stalled-maksuera', 'OldestStalledMaksueraMinutes', '$.oldestStalledMaksueraMinutes'],
  ]) {
    test(`${alarm} alerts PagerDuty at 60 minutes and sends recovery`, () => {
      const topic = topicForWorker(prod, 'index.pagerduty')
      prod.hasResourceProperties('AWS::Logs::MetricFilter', {
        FilterPattern: `{ ${field} = "*" }`,
        MetricTransformations: [
          { MetricNamespace: 'Valtionavustukset', MetricName: metric, MetricValue: field },
        ],
      })
      prod.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: `valtionavustukset-handi-${alarm}`,
        Namespace: 'Valtionavustukset',
        MetricName: metric,
        Statistic: 'Maximum',
        Period: 300,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        Threshold: 60,
        TreatMissingData: 'ignore',
        AlarmActions: [topic],
        OKActions: [topic],
      })
    })
  }

  for (const env of ['qa', 'prod'] as const) {
    test(`${env} pages for a Finnish calendar day without a successful maksupalaute fetch`, () => {
      const template = createTemplate(env)
      const topic = topicForWorker(template, 'index.pagerduty')
      template.hasResourceProperties('AWS::Logs::MetricFilter', {
        FilterPattern: '{ $.message = "Maksupalaute retrieval succeeded" }',
        MetricTransformations: [
          {
            MetricNamespace: 'Valtionavustukset',
            MetricName: 'MaksupalauteRetrieved',
            MetricValue: '1',
            DefaultValue: 0,
          },
        ],
      })
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'valtionavustukset-handi-missing-maksupalaute',
        Namespace: 'Valtionavustukset',
        MetricName: 'MaksupalauteRetrieved',
        Statistic: 'Sum',
        Period: 86400,
        EvaluationWindow: { WallClockWindow: { Timezone: 'Europe/Helsinki' } },
        EvaluationPeriods: 1,
        ComparisonOperator: 'LessThanThreshold',
        Threshold: 1,
        TreatMissingData: 'breaching',
        WarmUpConfiguration: {
          OnlyStartEvaluatingAfterWarmUpPeriodEnds: true,
          WarmUpPeriodDurationInMinutes: 2880,
        },
        AlarmActions: [topic],
        OKActions: [topic],
      })
    })
  }

  test('dev has no daily alarm because the fetch is not scheduled', () => {
    createTemplate('dev').resourcePropertiesCountIs(
      'AWS::CloudWatch::Alarm',
      { MetricName: 'MaksupalauteRetrieved' },
      0
    )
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

function queueArnForWorker(template: Template, handler: string) {
  const worker = template.getResourceId('AWS::Lambda::Function', {
    Properties: { Handler: handler },
  })
  const mappings = Object.values(
    template.findResources('AWS::Lambda::EventSourceMapping', {
      Properties: { FunctionName: { Ref: worker } },
    })
  )
  assert.equal(mappings.length, 1, handler)
  // Both workers process only Records[0].
  assert.equal(mappings[0].Properties.BatchSize, 1, handler)
  return mappings[0].Properties.EventSourceArn
}

function topicForWorker(template: Template, handler: string) {
  const [subscription] = Object.values(
    template.findResources('AWS::SNS::Subscription', {
      Properties: { Protocol: 'sqs', Endpoint: queueArnForWorker(template, handler) },
    })
  )
  return subscription.Properties.TopicArn
}

test('only the Slack worker receives stopped VA tasks for classification', () => {
  const template = createTemplate()
  template.hasResourceProperties('AWS::Events::Rule', {
    EventPattern: {
      source: ['aws.ecs'],
      'detail-type': ['ECS Task State Change'],
      detail: {
        clusterArn: [Match.anyValue()],
        group: ['service:valtionavustukset'],
        lastStatus: ['STOPPED'],
      },
    },
    Targets: [
      {
        Arn: queueArnForWorker(template, 'index.slack'),
        InputTransformer: {
          InputPathsMap: {
            time: '$.time',
            'detail-taskArn': '$.detail.taskArn',
            'detail-stopCode': '$.detail.stopCode',
            'detail-stoppedReason': '$.detail.stoppedReason',
            'detail-containers': '$.detail.containers',
          },
        },
      },
    ],
  })
})

describe('virkailija frontend check', () => {
  test('opens the pages in Firefox every five minutes when the frontend is in S3', () => {
    createTemplate('prod', 1, { isFrontendInS3: true }).hasResourceProperties(
      'AWS::Synthetics::Canary',
      {
        Name: 'va-virkailija-frontend-prod',
        BrowserConfigs: [{ BrowserType: 'FIREFOX' }],
        Code: Match.objectLike({ Handler: 'index.handler' }),
        RunConfig: Match.objectLike({
          EnvironmentVariables: { BASE_URL: 'https://virkailija.valtionavustukset.oph.fi' },
        }),
        Schedule: Match.objectLike({ Expression: 'rate(5 minutes)' }),
        StartCanaryAfterCreation: true,
      }
    )
  })

  test('pages on its own, without deploy suppression', () => {
    const template = createTemplate('prod', 1, { isFrontendInS3: true })
    const canary = template.getResourceId('AWS::Synthetics::Canary', {
      Properties: { Name: 'va-virkailija-frontend-prod' },
    })
    const topic = topicForWorker(template, 'index.pagerduty')
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-virkailija-frontend-broken',
      Dimensions: [{ Name: 'CanaryName', Value: { Ref: canary } }],
      Namespace: 'CloudWatchSynthetics',
      MetricName: 'SuccessPercent',
      ComparisonOperator: 'LessThanThreshold',
      Threshold: 100,
      Period: 300,
      EvaluationPeriods: 2,
      TreatMissingData: 'breaching',
      AlarmActions: [topic],
      OKActions: [topic],
    })
  })

  test('is left out when the backend serves the frontend', () => {
    createTemplate().resourcePropertiesCountIs(
      'AWS::Synthetics::Canary',
      { Name: 'va-virkailija-frontend-prod' },
      0
    )
  })
})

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

  function checkSaturation(resource: string, metric: string) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: `valtionavustukset-task-${resource}-high`,
      Metrics: [
        Match.objectLike({
          Expression: Match.stringLikeRegexp(`AVG[(]${metric}[)].*GROUP BY TaskId`),
          Period: 300,
        }),
      ],
      ComparisonOperator: 'GreaterThanThreshold',
      Threshold: 85,
      EvaluationPeriods: 12,
      DatapointsToAlarm: 12,
      TreatMissingData: 'ignore',
      AlarmActions: Match.absent(),
      OKActions: Match.absent(),
    })
  }

  test('shows an hour of high CPU on the same task without paging', () => {
    checkSaturation('cpu', 'TaskCpuUtilization')
  })

  test('shows an hour of high memory on the same task without paging', () => {
    checkSaturation('memory', 'TaskMemoryUtilization')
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
    template.resourcePropertiesCountIs('AWS::SNS::Subscription', { TopicArn: { Ref: topic } }, 1)
    const slackQueue = queueArnForWorker(template, 'index.slack')
    assert.notDeepEqual(slackQueue, queueArnForWorker(template, 'index.pagerduty'))
    template.hasResourceProperties('AWS::Lambda::Function', {
      Handler: 'index.pagerduty',
      Environment: {
        Variables: {
          SECRET_ID: { 'Fn::ImportValue': Match.anyValue() },
          SLACK_QUEUE_URL: { Ref: slackQueue['Fn::GetAtt'][0] },
        },
      },
    })
    template.resourcePropertiesCountIs('AWS::SNS::Subscription', { Protocol: 'https' }, 0)
  })
})
