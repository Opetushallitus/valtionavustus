import { Duration, Stack, TimeZone } from 'aws-cdk-lib'
import {
  Alarm,
  ComparisonOperator,
  EvaluationWindow,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { FilterPattern, ILogGroup, MetricFilter } from 'aws-cdk-lib/aws-logs'
import { ITopic } from 'aws-cdk-lib/aws-sns'

export function configureHandiMonitoring(
  stack: Stack,
  logGroup: ILogGroup,
  alarmTopic: ITopic,
  maksupalauteEnabled: boolean
) {
  const pagerDuty = new SnsAction(alarmTopic)
  const metricNamespace = 'Valtionavustukset'

  function paymentAlarm(id: string, metricName: string, field: string, description: string) {
    const filter = new MetricFilter(stack, `${id}-minutes`, {
      logGroup,
      filterPattern: FilterPattern.exists(field),
      metricNamespace,
      metricName,
      metricValue: field,
    })
    const alarm = new Alarm(stack, id, {
      alarmName: `valtionavustukset-${id}`,
      alarmDescription: description,
      metric: filter.metric({ statistic: 'Maximum', period: Duration.minutes(5) }),
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      threshold: 60,
      evaluationPeriods: 1,
      treatMissingData: TreatMissingData.IGNORE,
    })
    alarm.addAlarmAction(pagerDuty)
    alarm.addOkAction(pagerDuty)
  }

  paymentAlarm(
    'handi-unsent-maksatus',
    'OldestUnsentMaksatusMinutes',
    '$.oldestUnsentMaksatusMinutes',
    'A maksatus has been unsent for an hour.'
  )
  paymentAlarm(
    'handi-stalled-maksuera',
    'OldestStalledMaksueraMinutes',
    '$.oldestStalledMaksueraMinutes',
    'A maksuerä has made no progress for an hour.'
  )

  if (!maksupalauteEnabled) return

  const retrieved = new MetricFilter(stack, 'maksupalaute-retrieved', {
    logGroup,
    filterPattern: FilterPattern.stringValue('$.message', '=', 'Maksupalaute retrieval succeeded'),
    metricNamespace,
    metricName: 'MaksupalauteRetrieved',
    metricValue: '1',
    defaultValue: 0,
  })
  const missing = new Alarm(stack, 'handi-missing-maksupalaute', {
    alarmName: 'valtionavustukset-handi-missing-maksupalaute',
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
  missing.addAlarmAction(pagerDuty)
  missing.addOkAction(pagerDuty)
}
