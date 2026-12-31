# VA service notification delivery

The [paging policy](../docs/monitoring.md) explains when to notify the team. Deploying the monitoring stack configures separate delivery queues and workers for PagerDuty and Slack.

## Notification routes

Dev, QA and production use the same routes. Each account stores its own endpoints in Secrets Manager in `eu-west-1`.

| Event | Destination | Secret |
| --- | --- | --- |
| Service alarms, including sustained capacity loss and certificate expiry | PagerDuty CloudWatch integration | `/pagerduty/cloudwatch` |
| Each unexpected ECS task stop | Slack incoming webhook | `/slack/monitoring` |
| Failed ECS deployments and each failed PagerDuty delivery attempt | Slack incoming webhook | `/slack/monitoring` |

Both secrets contain the endpoint in a JSON field named `url`. For Slack, use the incoming webhook for the environment's deployment channel.

```json
{ "url": "https://hooks.slack.com/services/TEAM/APP/SECRET" }
```

The webhook selects the channel. The worker sends only the message text and expects Slack's plain-text `ok` response. If the deployment workflow uses the same webhook, update both secret stores when rotating it.

## Public availability

Each public hostname has its own [Synthetics canary](lib/monitoring-stack.ts). It requests `/api/healthcheck` over HTTPS every minute and expects HTTP 200 within ten seconds. The hourly certificate check runs separately.

Two [Firefox canaries](lib/assets/hakija-page/check.mjs) open `/avustushaku/1/` on Finnish hakija and `/statsunderstod/1/` on Swedish hakija every minute. The root URLs redirect away from hakija in QA and production. Each run starts with an empty cache and gives the page ten seconds to show the email field, submit button and logo and load its resources. It never submits the form.

Where the frontend comes from S3, a third [Firefox canary](lib/assets/frontend/check.mjs) in the [CDN stack](lib/cdn-stack.ts) opens every kind of hakija and virkailija page every five minutes without logging in. Each page must load its own bundle and run it without crashing. Virkailija pages must also start the login, and `/login/logged-out` must render. The canary answers `/login/start` itself, so a CAS outage doesn't fail the check. It doesn't cover anything behind the login. The `valtionavustukset-frontend-broken` alarm pages after two consecutive failed or missing checks.

The same canary checks every deploy with a [dry run](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/performing-safe-canary-upgrades.html). One failed run fails the update of the CDN stack. CloudFormation then restores the previous pages and CloudFront settings, and the deploy stops before the next environment. The backend, the bundles and the static files, such as images, stay at the new version. The deploy that creates the canary isn't checked, because a dry run needs an existing canary.

Check the canary logs for failing paths and HTTP status codes. The hakija page depends on the application bundles, API responses, images, stylesheets and fonts, including externally hosted fonts. If the avustushaku API returns 404, verify that avustushaku 1 still exists. A closed avustushaku works because the page still displays the disabled form.

CloudWatch evaluates each canary’s `SuccessPercent` independently. All 15 one-minute periods must be below 100% to trigger that check’s alarm. One successful period can clear it. The shared `valtionavustukset-site-unreachable-paging` alarm pages through PagerDuty when any check enters alarm and resolves when the last affected check recovers. Deployments follow the same rules.

Missing samples do not count as failures. CloudWatch can use older samples across a gap and keeps the previous state when it lacks enough data. A separate `probe-gap` alarm tracks missing samples without sending notifications. Check the affected canary’s runs and logs if it fires.

### When the frontend is broken after a deploy

Revert the commit on `master` and let the pipeline deploy it, also when a failed check has already restored the previous pages. They run against the new backend until the revert is deployed.

Leave database migrations out of the revert, because they have already run. If the old backend doesn't work with the new schema, fix the problem in a new commit instead.

## Task crashes and capacity

[EventBridge](lib/task-monitoring.ts) sends stopped-task events for the VA service to the Slack queue. The worker reports each essential container exit, out-of-memory termination, failed startup or failed health check, including during deployments. It uses a predefined reason and omits raw ECS error text. Routine replacements and scaling stops stay quiet. There is no crash grouping, deduplication or Slack recovery message. A redelivered event can produce a duplicate.

Crashes go to Slack only, regardless of frequency. Availability and capacity alarms page independently.

CloudWatch compares each target group's minimum `HealthyHostCount` with the configured task count. Either group must fall short in 60 out of 60 one-minute periods to trigger the shared PagerDuty alarm. Alternating failures in different groups do not add up. CloudWatch keeps the previous state when it lacks enough data to evaluate a group. Check the public probes separately if the load balancer stops reporting.

PagerDuty receives recovery when neither group is in alarm. One healthy minute can clear a group's 60-of-60 condition. Check both groups in the load balancer dashboard to see current capacity.

## Finding a busy task

Enhanced Container Insights provides [CPU and memory percentages per task](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-enhanced-observability-metrics-ECS.html). The `valtionavustukset-task-cpu-high` and `valtionavustukset-task-memory-high` alarms evaluate each task separately. Look for the contributing `TaskId` and open its application log stream at `fargate/valtionavustukset/<TaskId>`. Compare the task with others on the same release. Neither diagnostic alarm sends notifications.

## Failure handling

The PagerDuty worker forwards the signed SNS notification from its queue. Each queue receive makes at most one HTTP attempt. A failed attempt queues a Slack message with the alarm name, time, receive count and failure category. The worker then fails the receive so the alarm can be retried. Slack has its own queue and worker. Retrying a Slack post does not resend a page.

Both queues allow ten receives with a 90-second visibility timeout. Check the worker logs and dead-letter queues if delivery stalls. Dead letters are retained for 14 days. Confirm current alarm state before replaying a message because a later recovery can overtake a retry. Duplicate delivery is possible. A failure to enqueue the Slack message can leave a gap in reporting.

This route covers VA service alarms. Direct Log4j events and [AWS Health RISK](README.md) use separate integrations. Their individual delivery attempts remain outside the relay.

## Rollout checks

1. Confirm the environment's destinations and escalation policy. In QA, verify that both an alarm and its recovery reach the correct incident through the forwarded SNS envelope.
2. Verify that certificate expiry reaches PagerDuty and a failed deployment reaches Slack. Simulate two failed PagerDuty attempts followed by success. Expect two separate Slack messages about delivery failures with no payload or credentials.
3. During a QA rollout, verify that 14 failed periods stay quiet and 15 on one host trigger a page. Verify that one successful period on each affected host resolves the same incident without Slack messages. Check that a stopped canary produces a monitoring gap without paging for downtime.
4. Verify a routine rollout is quiet. Simulate repeated unexpected task stops. Verify one Slack message per stop with the task ID and log link, and no PagerDuty incident from the stops. Restoring capacity should produce no Slack message.
5. Verify a shortfall lasting 59 minutes stays quiet and a sustained shortfall triggers one PagerDuty incident at 60 minutes, even if both groups are affected. Check that the incident resolves when both alarms clear.
6. Confirm that avustushaku 1 exists in each environment before rollout. In QA, verify that both Firefox checks render the entry page. Simulate a missing login bundle and verify that the canary logs its path and status even when the health endpoint still returns 200.
7. Check the CPU and memory alarms for task IDs. Verify that alternating busy tasks do not trigger either alarm and that sustained use on one task sends no notifications.
8. After the initial one-hour warm-up, verify that a scheduled email retry scan from either task keeps the alarm healthy. In QA, simulate 59 minutes without a completion, then a full hour. Expect one PagerDuty alert only at the hour and recovery on the next completed scan, even with an empty queue.
9. After the one-hour warm-up in QA, verify that `HandiPaymentReports` counts a log entry with both payment ages from any task, including two zeros. Simulate partial reports and complete log silence. Verify that `valtionavustukset-handi-payment-monitoring-gap` stays quiet for 59 minutes, pages PagerDuty after 60 and resolves on the next complete report. Confirm that an overdue payment can still have its own open incident.
