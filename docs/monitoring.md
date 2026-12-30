# When to page the VA on-call team

Page someone when they can help restore service or prevent a failure. Give automatic recovery time to work. Use Slack for important events the team should know about even if nobody needs to intervene.

| What happened? | When and where? | Why? |
| --- | --- | --- |
| A public health check keeps failing, or a hakija entry page fails to render or load its assets. | **PagerDuty after 15 failed one-minute periods** for the same check. | A brief interruption may clear on its own. Waiting an hour could prevent users from submitting or processing applications. |
| Hakija or virkailija has fewer healthy targets than expected. | **PagerDuty after 60 minutes.** | Give ECS time to replace a failed task. A persistent shortfall leaves less capacity for the next failure. |
| One task averages above 85% CPU or memory in all 12 five-minute periods. | **CloudWatch only.** Check the task ID in the alarm. | Sustained high usage helps diagnose a problem. On its own it gives the on-call person no clear action. |
| A scheduled job keeps failing, a maksuerä makes no progress or Handi remains unavailable. | **PagerDuty after 60 minutes.** No Slack notification for these conditions. | Retries may succeed. An hour without recovery warrants checking what is blocking the work. |
| A public certificate has 14 days or less left, cannot be read or its check stops reporting. | **PagerDuty after two consecutive failed or missing hourly checks.** | Automatic renewal may have failed. Investigate while there is still time to prevent an outage. |
| A container crashes unexpectedly. | **Slack only, immediately for every crash.** No recovery message. | Even repeated crashes can recover automatically. Page only if availability or capacity crosses its own threshold. |
| A notification fails to reach PagerDuty. | **Slack immediately for every failed attempt**, including retries. | The on-call person may have missed an alert. Reporting the failure needs a route independent of PagerDuty. |

**Page when the first applicable threshold is reached.** If a container crashes at 10:00, notify Slack. If a public health check starts failing at 10:05 and keeps failing, expect a page around 10:20. If users are unaffected but the second instance is still missing at 11:00, page then. If service fully recovers before either threshold, no page is needed.

The same thresholds apply during deployments. Routine container replacements do not count as crashes.

**Public availability.** Separate [Synthetics canaries](../cdk/lib/monitoring-stack.ts) check `/api/healthcheck` every minute on Finnish hakija, Swedish hakija and virkailija. Two Firefox checks open the Finnish and Swedish hakija entry pages with an empty cache. A health check can succeed while a missing JavaScript bundle leaves the page blank. CloudWatch tracks missing observations separately. One successful minute can clear a check’s alarm. PagerDuty resolves the shared incident when the last failing check recovers. Outages and recoveries stay out of Slack.

**Implementation status.** The scheduled job, maksuerä and Handi rules are planned. [Application error messages](../server/resources/log4j2.xml) still go directly to PagerDuty.
