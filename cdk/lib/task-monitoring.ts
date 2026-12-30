import { Duration, Stack } from 'aws-cdk-lib'
import {
  Alarm,
  AlarmRule,
  CfnAlarm,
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

  // A busy task alone does not warrant a page. Group by task so a replacement
  // cannot inherit the previous task's time above the threshold.
  const saturation = (resource: string, metric: string) =>
    new CfnAlarm(stack, `${resource}-high`, {
      alarmName: `valtionavustukset-task-${resource}-high`,
      alarmDescription: `Check the contributing task ID for sustained ${resource} use and compare it with other tasks on the same release.`,
      metrics: [
        {
          id: 'usage',
          expression: [
            `SELECT AVG(${metric})`,
            'FROM SCHEMA("ECS/ContainerInsights", ClusterName, ServiceName, TaskId)',
            `WHERE ClusterName = '${service.cluster.clusterName}' AND ServiceName = '${service.serviceName}'`,
            'GROUP BY TaskId ORDER BY AVG() DESC',
          ].join(' '),
          period: Duration.minutes(5).toSeconds(),
          returnData: true,
        },
      ],
      comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
      threshold: 85,
      evaluationPeriods: 12,
      datapointsToAlarm: 12,
      treatMissingData: TreatMissingData.IGNORE,
    })

  saturation('cpu', 'TaskCpuUtilization')
  saturation('memory', 'TaskMemoryUtilization')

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
