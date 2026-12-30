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

describe('health check canary', () => {
  const template = createTemplate()

  test('uses the multi checks blueprint instead of a handler', () => {
    template.hasResourceProperties('AWS::Synthetics::Canary', {
      Code: Match.objectLike({
        BlueprintTypes: ['multi-checks'],
        Handler: Match.absent(),
      }),
      RuntimeVersion: 'syn-nodejs-5.2',
      Name: 'va-health-check-prod',
      Schedule: Match.objectLike({ Expression: 'rate(5 minutes)' }),
    })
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

  test('needs two consecutive failed runs before alarming', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-site-unreachable',
      Namespace: 'CloudWatchSynthetics',
      MetricName: 'SuccessPercent',
      ComparisonOperator: 'LessThanThreshold',
      Threshold: 100,
      Period: 300,
      EvaluationPeriods: 2,
      DatapointsToAlarm: 2,
      TreatMissingData: 'breaching',
    })
  })

  test('treats a missing deployment metric as no deployment', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'valtionavustukset-deployment-in-progress',
      Namespace: 'ECS/ContainerInsights',
      MetricName: 'DeploymentCount',
      ComparisonOperator: 'GreaterThanThreshold',
      Threshold: 1,
      TreatMissingData: 'notBreaching',
    })
  })

  test('is suppressed while a deployment is in progress', () => {
    template.hasResourceProperties('AWS::CloudWatch::CompositeAlarm', {
      AlarmName: 'valtionavustukset-site-unreachable-paging',
      ActionsSuppressor: Match.anyValue(),
      ActionsSuppressorWaitPeriod: 300,
      ActionsSuppressorExtensionPeriod: 300,
      AlarmActions: Match.anyValue(),
    })
  })

  test('neither canary alarm pages directly, so a deploy cannot slip past the suppressor', () => {
    for (const alarmName of [
      'valtionavustukset-site-unreachable',
      'valtionavustukset-deployment-in-progress',
    ]) {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: alarmName,
        AlarmActions: Match.absent(),
      })
    }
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
