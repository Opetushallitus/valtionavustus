import * as path from 'node:path'
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib'
import { Function, Code, Runtime } from 'aws-cdk-lib/aws-lambda'
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources'
import { ISecret, Secret } from 'aws-cdk-lib/aws-secretsmanager'
import { Topic } from 'aws-cdk-lib/aws-sns'
import { SqsSubscription } from 'aws-cdk-lib/aws-sns-subscriptions'
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs'
import { ValtionavustusEnvironment } from './va-context'

// Keep the signed SNS envelope for PagerDuty. Each receive makes one HTTP
// attempt, so failures can be reported even if the next attempt succeeds.
function deliveryQueue(stack: Stack, name: string, topic: Topic) {
  const deadLetters = new Queue(stack, `${name}-dead-letters`, {
    retentionPeriod: Duration.days(14),
    encryption: QueueEncryption.SQS_MANAGED,
    removalPolicy: RemovalPolicy.RETAIN,
  })
  const queue = new Queue(stack, `${name}-delivery`, {
    visibilityTimeout: Duration.seconds(90),
    encryption: QueueEncryption.SQS_MANAGED,
    deadLetterQueue: { queue: deadLetters, maxReceiveCount: 10 },
  })
  topic.addSubscription(new SqsSubscription(queue, { deadLetterQueue: deadLetters }))
  return queue
}

export function configureNotificationDelivery(
  stack: Stack,
  env: ValtionavustusEnvironment,
  alarmTopic: Topic,
  pagerdutySecret: ISecret
) {
  const code = Code.fromAsset(path.join(__dirname, 'assets', 'notifications'))
  const worker = (name: string, queue: Queue, secret: ISecret, extra: Record<string, string>) => {
    const handler = new Function(stack, `${name}-worker`, {
      code,
      runtime: Runtime.NODEJS_24_X,
      handler: `index.${name}`,
      timeout: Duration.seconds(15),
      environment: {
        VA_ENV: env,
        SECRET_ID: secret.secretFullArn ?? secret.secretName,
        ...extra,
      },
    })
    secret.grantRead(handler)
    handler.addEventSource(new SqsEventSource(queue, { batchSize: 1 }))
    return handler
  }

  const slackTopic = new Topic(stack, 'slack-topic')
  const slackQueue = deliveryQueue(stack, 'slack', slackTopic)
  const slack = Secret.fromSecretNameV2(stack, 'monitoring-slack', '/slack/monitoring')
  worker('slack', slackQueue, slack, {})

  const pagerdutyQueue = deliveryQueue(stack, 'pagerduty', alarmTopic)
  const pagerduty = worker('pagerduty', pagerdutyQueue, pagerdutySecret, {
    SLACK_QUEUE_URL: slackQueue.queueUrl,
  })
  slackQueue.grantSendMessages(pagerduty)
  return { slackTopic, slackQueue }
}
