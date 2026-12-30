# When to page the VA on-call team

Page someone when they can help restore service or prevent a failure. Give automatic recovery time to work. Use Slack for important events the team should know about even if nobody needs to intervene.

| What happened? | When and where? | Why? |
| --- | --- | --- |
| A public health check keeps failing, or a hakija entry page fails to render or load its assets. | **PagerDuty after 15 failed one-minute periods** for the same check. | A brief interruption may clear on its own. Waiting an hour could prevent users from submitting or processing applications. |
| Users can still work, but only one of two instances is healthy, one stays slow or containers keep crashing. | **PagerDuty after 60 minutes.** | An hour gives the service time to replace a failed instance. If recovery stalls, the remaining instance is a single point of failure. |
| A scheduled job keeps failing, a maksuerä makes no progress or Handi remains unavailable. | **PagerDuty after 60 minutes.** No Slack notification for these conditions. | Retries may succeed. An hour without recovery warrants checking what is blocking the work. |
| A public certificate has 14 days or less left, cannot be read or its check stops reporting. | **PagerDuty after two consecutive failed or missing hourly checks.** | Automatic renewal may have failed. Investigate while there is still time to prevent an outage. |
| A container crashes unexpectedly. | **Slack immediately for each crash.** No Slack recovery message. | A crash is worth investigating even if ECS replaces the task before users notice. |
| A notification fails to reach PagerDuty. | **Slack immediately for every failed attempt**, including retries. | The on-call person may have missed an alert. Reporting the failure needs a route independent of PagerDuty. |

**Page when the first applicable threshold is reached.** If a container crashes at 10:00, notify Slack. If a public health check starts failing at 10:05 and keeps failing, expect a page around 10:20. If users are unaffected but the second instance is still missing at 11:00, page then. If service fully recovers before either threshold, no page is needed.

The same thresholds apply during deployments. Routine container replacements do not count as crashes.

**Public availability.** Separate [Synthetics canaries](../cdk/lib/monitoring-stack.ts) check `/api/healthcheck` every minute on Finnish hakija, Swedish hakija and virkailija. Two Firefox checks open the Finnish and Swedish hakija entry pages with an empty cache. A health check can succeed while a missing JavaScript bundle leaves the page blank. CloudWatch tracks missing observations separately. One successful minute can clear a check’s alarm. PagerDuty resolves the shared incident when the last failing check recovers. Outages and recoveries stay out of Slack.

**Implementation status.** The [task alarms](../cdk/lib/task-monitoring.ts) cover sustained capacity loss. [CPU and memory alarms](../cdk/lib/monitoring-stack.ts) still use shorter thresholds. [Application error messages](../server/resources/log4j2.xml) still go directly to PagerDuty.
