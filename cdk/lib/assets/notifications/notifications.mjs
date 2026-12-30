// Forward the SNS notification as received. Never copy alarm details, HTTP
// response bodies, endpoint URLs or exception text into the Slack queue.
export async function deliverAlarm(record, credentials, post, reportFailure) {
  const envelope = JSON.parse(record.body)
  const alarm = JSON.parse(envelope.Message)
  let reason = 'PagerDuty endpoint unavailable'
  try {
    const { url } = await credentials()
    const endpoint = new URL(url)
    if (endpoint.protocol === 'https:' && endpoint.hostname.endsWith('.pagerduty.com')) {
      reason = 'Network error or timeout'
      const response = await post(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          'content-type': 'text/plain; charset=UTF-8',
          'x-amz-sns-message-type': envelope.Type,
          'x-amz-sns-message-id': envelope.MessageId,
          'x-amz-sns-topic-arn': envelope.TopicArn,
        },
        body: record.body,
      })
      if (response.ok) return
      reason = `HTTP ${response.status}`
    }
  } catch {
    // Keep only the safe reason set before the failing operation.
  }

  await reportFailure({
    type: 'pagerduty-delivery-failed',
    alarm: /^valtionavustukset-[a-z0-9-]+$/.test(alarm.AlarmName) ? alarm.AlarmName : 'VA alarm',
    attempt: record.attributes.ApproximateReceiveCount,
    time: new Date().toISOString(),
    reason,
  })
  // Fail this SQS receive so the same notification can be retried.
  throw new Error(`PagerDuty delivery failed: ${reason}`)
}

function taskText(body) {
  const { taskArn, time, service, cluster, logGroup, stopCode, stoppedReason = '' } = body
  const container = body.containers?.find((c) => c.name === service)
  // Send only known categories. ECS error text can contain sensitive details.
  let reason
  if (/OutOfMemoryError|out of memory/i.test(`${container?.reason} ${stoppedReason}`)) {
    reason = 'Out of memory'
  } else if (/failed .*health checks?/i.test(stoppedReason)) {
    reason = 'Failed health checks'
  } else if (stopCode === 'EssentialContainerExited') {
    reason = 'Essential container exited'
  } else if (stopCode === 'TaskFailedToStart') {
    reason = 'Task failed to start'
  } else {
    // Routine replacements and scale-in can also produce exit 137 or 143.
    return
  }

  const task = taskArn.split('/').pop()
  const release = container?.image?.match(/:([a-zA-Z0-9._-]+)$/)?.[1] ?? 'unknown'
  const region = process.env.AWS_REGION
  const consoleUrl = `https://${region}.console.aws.amazon.com`
  const logPath = [logGroup, 'fargate/' + service + '/' + task].map((s) =>
    encodeURIComponent(encodeURIComponent(s)).replaceAll('%', '$')
  )
  const logs = `${consoleUrl}/cloudwatch/home?region=${region}#logsV2:log-groups/log-group/${logPath[0]}/log-events/${logPath[1]}`
  const metrics = `${consoleUrl}/ecs/v2/clusters/${cluster}/services/${service}/health?region=${region}`
  return [
    `${service} task ${task} stopped unexpectedly at ${time}. ${reason}. Exit code ${container?.exitCode ?? 'unknown'}. Release ${release}.`,
    `<${logs}|Task logs> · <${metrics}|Service health>`,
  ].join('\n')
}

function slackText(body) {
  if (body.type === 'task-stopped') return taskText(body)

  if (body.type === 'pagerduty-delivery-failed') {
    return `PagerDuty delivery failed for ${body.alarm} via CloudWatch at ${body.time} (attempt ${body.attempt}). ${body.reason}.`
  }

  const message = JSON.parse(body.Message)
  if (message.detail?.eventName === 'SERVICE_DEPLOYMENT_FAILED') {
    return 'ECS deployment failed. Check whether rollback completed and both services are available.'
  }
  throw new Error('Unrecognised VA notification')
}

export async function deliverSlack(record, env, credentials, post) {
  const message = slackText(JSON.parse(record.body))
  if (!message) return

  const { url } = await credentials()
  const endpoint = URL.parse(url)
  if (
    endpoint?.origin !== 'https://hooks.slack.com' ||
    !endpoint.pathname.startsWith('/services/')
  ) {
    throw new Error('Invalid incoming webhook URL in /slack/monitoring')
  }

  const text = `VA ${env} — ${message}`
  let reason = 'Network error or timeout'
  try {
    const response = await post(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (response.ok && (await response.text()).trim() === 'ok') return
    reason = response.ok ? 'Unexpected response' : `HTTP ${response.status}`
  } catch {
    // The webhook URL is a credential. Never log the original fetch error.
  }
  throw new Error(`Slack delivery failed: ${reason}`)
}
