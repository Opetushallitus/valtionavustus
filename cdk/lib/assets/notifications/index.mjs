import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs'
import { deliverAlarm, deliverSlack } from './notifications.mjs'

const secrets = new SecretsManagerClient({ maxAttempts: 1 })
const sqs = new SQSClient()

async function credentials() {
  const result = await secrets.send(
    new GetSecretValueCommand({ SecretId: process.env.SECRET_ID }),
    { abortSignal: AbortSignal.timeout(3000) }
  )
  try {
    return JSON.parse(result.SecretString)
  } catch {
    // JSON parser errors can include part of the secret value.
    throw new Error('Notification secret must be a JSON object with a url field')
  }
}

// Each worker has a separate role. Only the PagerDuty worker may queue
// a delivery failure, and only the Slack worker can read the webhook URL.
export async function pagerduty(event) {
  await deliverAlarm(event.Records[0], credentials, fetch, (failure) =>
    sqs.send(
      new SendMessageCommand({
        QueueUrl: process.env.SLACK_QUEUE_URL,
        MessageBody: JSON.stringify(failure),
      }),
      { abortSignal: AbortSignal.timeout(4000) }
    )
  )
}

export async function slack(event) {
  await deliverSlack(event.Records[0], process.env.VA_ENV, await credentials(), fetch)
}
