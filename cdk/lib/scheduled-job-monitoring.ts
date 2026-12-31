import { Duration, Stack, TimeZone } from 'aws-cdk-lib'
import {
  Alarm,
  AlarmProps,
  ComparisonOperator,
  EvaluationWindow,
  MathExpression,
  Metric,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { FilterPattern, IFilterPattern, ILogGroup, MetricFilter } from 'aws-cdk-lib/aws-logs'
import { ITopic } from 'aws-cdk-lib/aws-sns'
import { handiPaymentReport } from './handi-monitoring'
import type { ValtionavustusEnvironment } from './va-context'

const namespace = 'Valtionavustukset'
const completed = FilterPattern.stringValue('$.message', '=', 'Scheduled job completed')

// server/config/aws-prod.edn, in Europe/Helsinki. Only prod enables these calendar jobs.
const calendarJobs = {
  HakuaikaPaattynyt: { hour: 7, on: 'daily' },
  HakuaikaPaattymassa: { hour: 7, on: 'weekday' },
  LoppuselvitysPalauttamatta: { hour: 14, on: 'weekday' },
  ValiselvitysPalauttamatta: { hour: 14, on: 'weekday' },
  LoppuselvitysAsiatarkastamatta: { hour: 7, on: 'monday' },
  LoppuselvitysTaloustarkastamatta: { hour: 7, on: 'monday' },
  ValiselvitysTarkastamatta: { hour: 7, on: 'monday' },
  MuutoshakemuksiaKasittelematta: { hour: 8, on: 'monday' },
  LahetaValiselvityspyynnot: { hour: 8, on: 'monthly' },
  LahetaLoppuselvityspyynnot: { hour: 8, on: 'monthly' },
} as const

export function configureScheduledJobMonitoring(
  stack: Stack,
  logGroup: ILogGroup,
  alarmTopic: ITopic,
  env: ValtionavustusEnvironment
) {
  const pagerDuty = new SnsAction(alarmTopic)
  function page(id: string, props: AlarmProps) {
    const alarm = new Alarm(stack, id, { alarmName: `valtionavustukset-${id}`, ...props })
    alarm.addAlarmAction(pagerDuty)
    alarm.addOkAction(pagerDuty)
  }

  function heartbeat(id: string, metric: Metric, minutes: number, alarmDescription: string) {
    page(id, {
      alarmDescription,
      metric,
      comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: 1,
      evaluationPeriods: minutes,
      datapointsToAlarm: minutes,
      treatMissingData: TreatMissingData.BREACHING,
      warmUpConfiguration: {
        warmUpPeriod: Duration.minutes(minutes),
        onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
      },
    })
  }

  function completion(id: string, metricName: string, filterPattern: IFilterPattern) {
    return new MetricFilter(stack, id, {
      logGroup,
      filterPattern,
      metricNamespace: namespace,
      metricName,
      metricValue: '1',
      defaultValue: 0,
    })
  }

  const minute = { statistic: 'Sum', period: Duration.minutes(1) }

  const reports = completion('handi-payment-reports', 'HandiPaymentReports', handiPaymentReport)
  heartbeat(
    'handi-payment-monitoring-gap',
    reports.metric(minute),
    60,
    'No VA task reported Handi payment progress for an hour. Check the last Handi payment monitoring log, database connectivity and log delivery.'
  )

  const emailRetry = completion(
    'email-retry-scan-completed',
    'EmailRetryScanCompleted',
    FilterPattern.stringValue('$.message', '=', 'Email retry scan completed')
  )
  heartbeat(
    'email-retry-missing',
    emailRetry.metric(minute),
    60,
    'No VA task completed a scheduled email retry scan for an hour. Check application logs, the EmailRetry job lock and database connectivity.'
  )

  function scheduledCompletions(id: string, job: string) {
    return completion(
      `${id}-completed`,
      `${job}Completed`,
      FilterPattern.all(completed, FilterPattern.stringValue('$.scheduledJob', '=', job))
    )
  }

  // An hourly job may take time to finish. Allow another 30 minutes before paging.
  function hourly(id: string, job: string) {
    heartbeat(
      `${id}-missing`,
      scheduledCompletions(id, job).metric(minute),
      90,
      `No VA task completed ${job} in 90 minutes. Check Quartz, the job lock and database connectivity.`
    )
  }
  hourly('raportointivelvoite-muistutus', 'RaportointivelvoiteMuistutus')

  if (env === 'dev') return
  // The monthly report checks every hour, including when it has already been sent.
  hourly('kuukausittainen-tasmaytysraportti', 'KuukausittainenTasmaytysraportti')
  const retrieved = completion(
    'maksupalaute-retrieved',
    'MaksupalauteRetrieved',
    FilterPattern.stringValue('$.message', '=', 'Maksupalaute retrieval succeeded')
  )
  page('handi-missing-maksupalaute', {
    alarmDescription:
      'No successful scheduled maksupalaute retrieval yesterday in Finnish time. Check the 04:00 job and its SFTP retries.',
    metric: retrieved.metric({ statistic: 'Sum', period: Duration.days(1) }),
    evaluationWindow: EvaluationWindow.wallClockWindow({ timeZone: TimeZone.EUROPE_HELSINKI }),
    evaluationPeriods: 1,
    comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
    threshold: 1,
    treatMissingData: TreatMissingData.BREACHING,
    // A new filter cannot see a successful fetch earlier on the deployment day.
    warmUpConfiguration: {
      warmUpPeriod: Duration.days(2),
      onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
    },
  })

  if (env !== 'prod') return
  // Each job can run in either of two UTC hours as Helsinki changes between
  // UTC+3 and UTC+2. Both hours are on the same calendar day as the local run.
  const dayCondition = {
    daily: '',
    weekday: ' AND DAY(runs) <= 5',
    monday: ' AND DAY(runs) == 1',
    monthly: ' AND DATE(runs) == 1',
  }
  for (const [job, { hour, on }] of Object.entries(calendarJobs)) {
    const id = job.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
    const period = Duration.hours(1)
    const runs = scheduledCompletions(id, job).metric({ statistic: 'Sum', period })
    const due = `HOUR(runs) >= ${hour - 3} AND HOUR(runs) < ${hour - 1}${dayCondition[on]}`

    // Zero inside the window means the job did not finish in that hour. Omit
    // quiet hours entirely so only a real completion can clear an incident.
    const metric = new MathExpression({
      expression: `IF((${due}) OR (FILL(runs, 0) > 0), FILL(runs, 0))`,
      usingMetrics: { runs },
      period,
      label: `${job} scheduled completions`,
    })
    page(`${id}-missing`, {
      alarmDescription: `No VA task completed ${job} by ${hour - 1}:00 UTC. Check task logs and queued emails before retrying the ${hour}:00 Finnish run.`,
      metric,
      evaluationWindow: EvaluationWindow.wallClockWindow(),
      comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: 1,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      treatMissingData: TreatMissingData.IGNORE,
      // Allow the two full clock hours plus the partial deployment hour.
      warmUpConfiguration: {
        warmUpPeriod: Duration.hours(3),
        onlyStartEvaluatingAfterWarmUpPeriodEnds: true,
      },
    })
  }
}
