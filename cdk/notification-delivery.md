# VA service notification delivery

The [paging policy](../docs/monitoring.md) explains when to notify the team. Deploying the monitoring stack configures separate delivery queues and workers for PagerDuty and Slack.

## Notification routes

Dev, QA and production use the same routes. Each account stores its own endpoints in Secrets Manager in `eu-west-1`.

| Event | Destination | Secret |
| --- | --- | --- |
| Service alarms, including certificate expiry | PagerDuty CloudWatch integration | `/pagerduty/cloudwatch` |
| Failed ECS deployments and each failed PagerDuty delivery attempt | Slack incoming webhook | `/slack/monitoring` |

Both secrets contain the endpoint in a JSON field named `url`. For Slack, use the incoming webhook for the environment's deployment channel.

```json
{ "url": "https://hooks.slack.com/services/TEAM/APP/SECRET" }
```

The webhook selects the channel. The worker sends only the message text and expects Slack's plain-text `ok` response. If the deployment workflow uses the same webhook, update both secret stores when rotating it.

## Failure handling

The PagerDuty worker forwards the signed SNS notification from its queue. Each queue receive makes at most one HTTP attempt. A failed attempt queues a Slack message with the alarm name, time, receive count and failure category. The worker then fails the receive so the alarm can be retried. Slack has its own queue and worker. Retrying a Slack post does not resend a page.

Both queues allow ten receives with a 90-second visibility timeout. Check the worker logs and dead-letter queues if delivery stalls. Dead letters are retained for 14 days. Confirm current alarm state before replaying a message because a later recovery can overtake a retry. Duplicate delivery is possible. A failure to enqueue the Slack message can leave a gap in reporting.

This route covers VA service alarms. Direct Log4j events and [AWS Health RISK](README.md) use separate integrations. Their individual delivery attempts remain outside the relay.

## Rollout checks

1. Confirm the environment's destinations and escalation policy. In QA, verify that both an alarm and its recovery reach the correct incident through the forwarded SNS envelope.
2. Verify that certificate expiry reaches PagerDuty and a failed deployment reaches Slack. Simulate two failed PagerDuty attempts followed by success. Expect two separate Slack messages about delivery failures with no payload or credentials.
3. Before production cutover, ensure a sustained outage can page during deployments. The existing suppression currently relies on a separate deployment failure notification reaching PagerDuty.
