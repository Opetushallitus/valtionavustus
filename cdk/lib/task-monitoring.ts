import { Duration, Stack } from 'aws-cdk-lib'
import {
  Alarm,
  AlarmRule,
  ComparisonOperator,
  CompositeAlarm,
  Metric,
  TreatMissingData,
} from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { IBaseService } from 'aws-cdk-lib/aws-ecs'
import { EventField, Rule, RuleTargetInput } from 'aws-cdk-lib/aws-events'
import { SqsQueue } from 'aws-cdk-lib/aws-events-targets'
import { ILogGroup } from 'aws-cdk-lib/aws-logs'
import { ITopic } from 'aws-cdk-lib/aws-sns'
import { Queue } from 'aws-cdk-lib/aws-sqs'

export interface TaskMonitoringProps {
  service: IBaseService
  applicationLogGroup: ILogGroup
  desiredCount: number
  loadBalancerFullName: string
  hakijaTargetGroupFullName: string
  virkailijaTargetGroupFullName: string
}

export function configureTaskMonitoring(
  stack: Stack,
  props: TaskMonitoringProps,
  slack: Queue,
  alarmTopic: ITopic
) {
  const { service, applicationLogGroup, desiredCount } = props
  new Rule(stack, 'task-stopped', {
    eventPattern: {
      source: ['aws.ecs'],
      detailType: ['ECS Task State Change'],
      detail: {
        clusterArn: [service.cluster.clusterArn],
        group: [`service:${service.serviceName}`],
        lastStatus: ['STOPPED'],
      },
    },
    targets: [
      new SqsQueue(slack, {
        deadLetterQueue: slack.deadLetterQueue?.queue,
        message: RuleTargetInput.fromObject({
          type: 'task-stopped',
          service: service.serviceName,
          cluster: service.cluster.clusterName,
          logGroup: applicationLogGroup.logGroupName,
          time: EventField.time,
          taskArn: EventField.fromPath('$.detail.taskArn'),
          stopCode: EventField.fromPath('$.detail.stopCode'),
          stoppedReason: EventField.fromPath('$.detail.stoppedReason'),
          containers: EventField.fromPath('$.detail.containers'),
        }),
      }),
    ],
  })

  // Each group needs its own hour of low capacity. Alternating shortfalls
  // must not add up, and a single failed task should only page once.
  const lowCapacity = (name: string, targetGroup: string) =>
    new Alarm(stack, `${name}-low-capacity`, {
      alarmName: `valtionavustukset-${name}-low-capacity`,
      metric: new Metric({
        namespace: 'AWS/ApplicationELB',
        metricName: 'HealthyHostCount',
        dimensionsMap: { LoadBalancer: props.loadBalancerFullName, TargetGroup: targetGroup },
        statistic: 'Minimum',
        period: Duration.minutes(1),
      }),
      comparisonOperator: ComparisonOperator.LESS_THAN_THRESHOLD,
      threshold: desiredCount,
      evaluationPeriods: 60,
      datapointsToAlarm: 60,
      treatMissingData: TreatMissingData.IGNORE,
    })

  const capacity = new CompositeAlarm(stack, 'low-capacity-paging', {
    compositeAlarmName: 'valtionavustukset-low-capacity',
    alarmDescription: `Hakija or virkailija has had fewer than ${desiredCount} healthy targets for an hour. Check target health, stopped ECS tasks and the latest deployment.`,
    alarmRule: AlarmRule.anyOf(
      lowCapacity('hakija', props.hakijaTargetGroupFullName),
      lowCapacity('virkailija', props.virkailijaTargetGroupFullName)
    ),
  })
  capacity.addAlarmAction(new SnsAction(alarmTopic))
  capacity.addOkAction(new SnsAction(alarmTopic))
}
