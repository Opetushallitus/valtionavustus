import { Duration, Stack } from 'aws-cdk-lib'
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { FilterPattern, ILogGroup, MetricFilter } from 'aws-cdk-lib/aws-logs'
import { ITopic } from 'aws-cdk-lib/aws-sns'

const unsentMaksatus = '$.oldestUnsentMaksatusMinutes'
const stalledMaksuera = '$.oldestStalledMaksueraMinutes'

// A successful poll logs both ages in one record, even when both are zero.
export const handiPaymentReport = FilterPattern.all(
  FilterPattern.exists(unsentMaksatus),
  FilterPattern.exists(stalledMaksuera)
)

export function configureHandiMonitoring(stack: Stack, logGroup: ILogGroup, alarmTopic: ITopic) {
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
    unsentMaksatus,
    'A maksatus has been unsent for an hour.'
  )
  paymentAlarm(
    'handi-stalled-maksuera',
    'OldestStalledMaksueraMinutes',
    stalledMaksuera,
    'A maksuerä has made no progress for an hour.'
  )
}
