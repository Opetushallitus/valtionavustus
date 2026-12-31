import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as cdk from 'aws-cdk-lib'
import { Duration } from 'aws-cdk-lib'
import {
  Alarm,
  AlarmRule,
  ComparisonOperator,
  CompositeAlarm,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { Rule } from 'aws-cdk-lib/aws-events'
import { SnsTopic } from 'aws-cdk-lib/aws-events-targets'
import { ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import { FilterPattern, MetricFilter } from 'aws-cdk-lib/aws-logs'
import { Secret } from 'aws-cdk-lib/aws-secretsmanager'
import { Topic } from 'aws-cdk-lib/aws-sns'
import type { CfnCanary } from 'aws-cdk-lib/aws-synthetics'
import {
  BrowserType,
  Canary,
  Code,
  Runtime,
  RuntimeFamily,
  Schedule,
} from 'aws-cdk-lib/aws-synthetics'
import { Environment } from './va-env-stage'
import { Domains } from './cdn-stack'
import { configureHandiMonitoring } from './handi-monitoring'
import { configureTaskMonitoring, TaskMonitoringProps } from './task-monitoring'
import { configureNotificationDelivery } from './notification-delivery'

interface MonitoringStackProps extends cdk.StackProps, TaskMonitoringProps {
  domains: Domains
  pagerdutySecret: Secret
  isFrontendInS3?: boolean
}

// aws-cdk-lib has no constants for the newest runtimes
const MULTI_CHECKS_RUNTIME = new Runtime('syn-nodejs-5.4', RuntimeFamily.NODEJS)
const BROWSER_RUNTIME = new Runtime('syn-nodejs-playwright-9.0', RuntimeFamily.NODEJS)

const FRONTEND_CHECK_INTERVAL = Duration.minutes(5)

// ACM renews automatically 60 days before expiry, so anything still unrenewed
// this close to the deadline means renewal itself is broken.
const CERTIFICATE_EXPIRY_WARNING_DAYS = 14

const PUBLISHING_ALARM_NAMES = {
  siteUnreachable: 'valtionavustukset-site-unreachable-paging',
  certificateExpiring: 'valtionavustukset-certificate-expiring',
  dbPoolExhausted: 'valtionavustukset-db-pool-exhausted',
  emailRetryMissing: 'valtionavustukset-email-retry-missing',
  virkailijaFrontendBroken: 'valtionavustukset-virkailija-frontend-broken',
}

// The blueprint schema requires stepName to match ^[a-zA-Z][a-zA-Z0-9_-]*$, so dots are out.
export const canaryStepName = (domain: string) => domain.replace(/\./g, '-')

export class MonitoringStack extends cdk.Stack {
  constructor(scope: Environment, id: string, props: MonitoringStackProps) {
    super(scope, id, props)

    const { domains, service, applicationLogGroup, pagerdutySecret, isFrontendInS3 } = props

    const alarmTopic = new Topic(this, 'alarm-topic', {
      topicName: 'valtionavustukset-alarms',
    })

    // Allow every CloudWatch alarm in this account to publish to the shared alarm topic.
    alarmTopic.grantPublish(
      new ServicePrincipal('cloudwatch.amazonaws.com').withConditions({
        StringEquals: { 'aws:SourceAccount': this.account },
      })
    )

    const { slackTopic, slackQueue } = configureNotificationDelivery(
      this,
      scope.env,
      alarmTopic,
      pagerdutySecret
    )

    configureTaskMonitoring(this, props, slackQueue, alarmTopic)
    configureHandiMonitoring(this, applicationLogGroup, alarmTopic, scope.env !== 'dev')

    const multiChecksCanary = (
      id: string,
      canaryName: string,
      schedule: Schedule,
      domainList: string[],
      step: (domain: string) => Record<string, unknown>
    ) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), `${canaryName}-`))
      fs.writeFileSync(
        path.join(directory, 'blueprint-config.json'),
        JSON.stringify(
          {
            globalSettings: { stepTimeout: 10000 },
            steps: Object.fromEntries(
              domainList.map((domain, index) => [
                `${index + 1}`,
                { stepName: canaryStepName(domain), ...step(domain) },
              ])
            ),
          },
          null,
          2
        )
      )

      const canary = new Canary(this, id, {
        canaryName,
        runtime: MULTI_CHECKS_RUNTIME,
        schedule,
        test: {
          code: Code.fromAsset(directory),
          handler: 'blueprint.handler',
        },
        startAfterCreation: true,
      })

      const cfnCanary = canary.node.defaultChild as CfnCanary
      cfnCanary.addPropertyOverride('Code.BlueprintTypes', ['multi-checks'])
      cfnCanary.addPropertyDeletionOverride('Code.Handler')

      return canary
    }

    const period = Duration.minutes(1)
    const outageAlarm = (name: string, canary: Canary, description: string) => {
      // A failed check still reports a sample. Track absent samples in
      // CloudWatch without paging anyone for a monitoring gap.
      new Alarm(this, `${name}-probe-gap`, {
        alarmName: `valtionavustukset-${name}-probe-gap`,
        alarmDescription: `Check the Synthetics canary runs and logs for ${name}.`,
        metric: canary.metricSuccessPercent({ period, statistic: 'SampleCount' }),
        comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
        threshold: 1,
        evaluationPeriods: 2,
        treatMissingData: TreatMissingData.BREACHING,
      })

      return new Alarm(this, `${name}-unreachable`, {
        alarmName: `valtionavustukset-${name}-unreachable`,
        alarmDescription: description,
        metric: canary.metricSuccessPercent({ period, statistic: 'Average' }),
        comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
        threshold: 100,
        evaluationPeriods: 15,
        datapointsToAlarm: 15,
        treatMissingData: TreatMissingData.IGNORE,
      })
    }

    const healthCheck = (name: string, host: string) => {
      const canary = multiChecksCanary(
        `${name}-health-check`,
        `va-${name}-${scope.env}`,
        Schedule.rate(period),
        [host],
        (domain) => ({
          checkerType: 'HTTP',
          url: `https://${domain}/api/healthcheck`,
          httpMethod: 'GET',
          assertions: [{ type: 'STATUS_CODE', operator: 'EQUALS', value: 200 }],
        })
      )
      return outageAlarm(
        name,
        canary,
        `Check https://${host}/api/healthcheck, DNS, TLS and target health.`
      )
    }

    const hakijaPage = (name: string, url: string) => {
      const canary = new Canary(this, `${name}-check`, {
        canaryName: `va-${name}-${scope.env}`,
        runtime: BROWSER_RUNTIME,
        browserConfigs: [BrowserType.FIREFOX],
        schedule: Schedule.rate(period),
        environmentVariables: { PAGE_URL: url },
        test: {
          code: Code.fromAsset(path.join(__dirname, 'assets', 'hakija-page')),
          handler: 'index.handler',
        },
      })
      return outageAlarm(
        name,
        canary,
        `Check ${url} and compare failed asset paths in the canary logs with the deployed release.`
      )
    }

    const paging = new CompositeAlarm(this, 'site-unreachable-paging-alarm', {
      compositeAlarmName: PUBLISHING_ALARM_NAMES.siteUnreachable,
      alarmDescription:
        'A public health check or hakija page failed for 15 one-minute periods. Check the triggering canary logs, target health and the latest deployment.',
      alarmRule: AlarmRule.anyOf(
        healthCheck('hakija-fi', domains.hakijaDomain),
        healthCheck('hakija-sv', domains.hakijaDomainSv),
        healthCheck('virkailija', domains.virkailijaDomain),
        hakijaPage('hakija-page-fi', `https://${domains.hakijaDomain}/avustushaku/1/`),
        hakijaPage('hakija-page-sv', `https://${domains.hakijaDomainSv}/statsunderstod/1/`)
      ),
    })
    paging.addAlarmAction(new SnsAction(alarmTopic))
    paging.addOkAction(new SnsAction(alarmTopic))

    const certificateCanary = multiChecksCanary(
      'certificate-check-canary',
      `va-certificate-check-${scope.env}`,
      Schedule.rate(Duration.hours(1)),
      [domains.hakijaDomain, domains.hakijaDomainSv, domains.virkailijaDomain],
      (domain) => ({
        checkerType: 'SSL',
        hostname: domain,
        assertions: [
          {
            type: 'CERTIFICATE_EXPIRY',
            operator: 'GREATER_THAN',
            value: CERTIFICATE_EXPIRY_WARNING_DAYS,
            unit: 'DAYS',
          },
        ],
      })
    )

    const certificateAlarm = new Alarm(this, 'certificate-expiring-alarm', {
      alarmName: PUBLISHING_ALARM_NAMES.certificateExpiring,
      alarmDescription: `A public Valtionavustukset certificate expires in under ${CERTIFICATE_EXPIRY_WARNING_DAYS} days, could not be read, or the certificate canary stopped reporting results. Check the certificate canary runs and logs; if a certificate is nearing expiry, investigate ACM renewal.`,
      metric: certificateCanary.metricSuccessPercent({
        period: Duration.hours(1),
        statistic: 'Average',
      }),
      comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: 100,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      // The hourly canary must keep reporting, or certificate monitoring has stopped.
      treatMissingData: TreatMissingData.BREACHING,
    })
    certificateAlarm.addAlarmAction(new SnsAction(alarmTopic))

    if (isFrontendInS3) {
      const virkailijaFrontendCanary = new Canary(this, 'virkailija-frontend-check', {
        canaryName: `va-virkailija-frontend-${scope.env}`,
        runtime: BROWSER_RUNTIME,
        browserConfigs: [BrowserType.FIREFOX],
        schedule: Schedule.rate(FRONTEND_CHECK_INTERVAL),
        environmentVariables: { BASE_URL: `https://${domains.virkailijaDomain}` },
        test: {
          code: Code.fromAsset(path.join(__dirname, 'assets', 'virkailija-frontend')),
          handler: 'index.handler',
        },
      })
      const virkailijaFrontendAlarm = new Alarm(this, 'virkailija-frontend-broken-alarm', {
        alarmName: PUBLISHING_ALARM_NAMES.virkailijaFrontendBroken,
        alarmDescription: `A virkailija page did not start the login, the logged-out page did not render, or the canary stopped reporting. The logs of the canary va-virkailija-frontend-${scope.env} name the page. Compare the bundles in S3 with the latest deployment.`,
        metric: virkailijaFrontendCanary.metricSuccessPercent({
          period: FRONTEND_CHECK_INTERVAL,
          statistic: 'Average',
        }),
        comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
        threshold: 100,
        evaluationPeriods: 2,
        datapointsToAlarm: 2,
        treatMissingData: TreatMissingData.BREACHING,
      })
      virkailijaFrontendAlarm.addAlarmAction(new SnsAction(alarmTopic))
      virkailijaFrontendAlarm.addOkAction(new SnsAction(alarmTopic))
    }

    // Hikari logs this every 30 s: "db-pool - Before cleanup stats (total=20/20, idle=0/10, active=20, waiting=3)".
    // Its other stats lines also show waiting threads while the pool is only growing.
    const dbPoolWaiting = new MetricFilter(this, 'db-pool-waiting', {
      logGroup: applicationLogGroup,
      filterPattern: FilterPattern.literal(
        '{ ($.message = "*Before cleanup stats*") && ($.message != "*waiting=0*") }'
      ),
      metricNamespace: 'Valtionavustukset',
      metricName: 'DbPoolWaiting',
    })
    const dbPoolAlarm = new Alarm(this, 'db-pool-exhausted-alarm', {
      alarmName: PUBLISHING_ALARM_NAMES.dbPoolExhausted,
      alarmDescription:
        'All database connections in a task\'s pool are in use and threads are waiting for one. A request fails if it waits over 30 seconds. Search the application log for "waiting=" to see the pool stats.',
      metric: dbPoolWaiting.metric({ statistic: 'Sum', period: Duration.minutes(1) }),
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      threshold: 1,
      evaluationPeriods: 5,
      datapointsToAlarm: 2,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    })
    dbPoolAlarm.addAlarmAction(new SnsAction(alarmTopic))
    dbPoolAlarm.addOkAction(new SnsAction(alarmTopic))

    const emailRetryScans = new MetricFilter(this, 'email-retry-scan-completed', {
      logGroup: applicationLogGroup,
      filterPattern: FilterPattern.stringValue('$.message', '=', 'Email retry scan completed'),
      metricNamespace: 'Valtionavustukset',
      metricName: 'EmailRetryScanCompleted',
      metricValue: '1',
      defaultValue: 0,
    })
    const emailRetryMissing = new Alarm(this, 'email-retry-missing', {
      alarmName: PUBLISHING_ALARM_NAMES.emailRetryMissing,
      alarmDescription:
        'No VA task completed a scheduled email retry scan for an hour. Check application logs, the EmailRetry job lock and database connectivity.',
      metric: emailRetryScans.metric({ statistic: 'Sum', period: Duration.minutes(1) }),
      comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: 1,
      evaluationPeriods: 60,
      datapointsToAlarm: 60,
      treatMissingData: TreatMissingData.BREACHING,
      warmUpConfiguration: {
        warmUpPeriod: Duration.hours(1),
        onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
      },
    })
    emailRetryMissing.addAlarmAction(new SnsAction(alarmTopic))
    emailRetryMissing.addOkAction(new SnsAction(alarmTopic))

    new Rule(this, 'deployment-failed-rule', {
      ruleName: 'valtionavustukset-deployment-failed',
      description:
        'An ECS deployment failed. Check whether automatic rollback restored healthy tasks.',
      eventPattern: {
        source: ['aws.ecs'],
        detailType: ['ECS Deployment State Change'],
        detail: { eventName: ['SERVICE_DEPLOYMENT_FAILED'] },
        resources: [service.serviceArn],
      },
      targets: [new SnsTopic(slackTopic)],
    })
  }
}
