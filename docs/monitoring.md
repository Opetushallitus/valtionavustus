# When to page the VA on-call team

Page someone when they can help restore service or prevent a failure. Give automatic recovery time to work. Use Slack for important events the team should know about even if nobody needs to intervene.

| What happened? | When and where? | Why? |
| --- | --- | --- |
| Hakija or virkailija is down, noticeably slow or returning frequent errors. | **PagerDuty after 15 minutes** of user impact. | A brief interruption may clear on its own. Waiting an hour could prevent users from submitting or processing applications. |
| Users can still work, but only one of two instances is healthy, one stays slow or containers keep crashing. | **PagerDuty after 60 minutes.** | An hour gives the service time to replace a failed instance. If recovery stalls, the remaining instance is a single point of failure. |
| A scheduled job keeps failing, a maksuerä makes no progress or Handi remains unavailable. | **PagerDuty after 60 minutes.** No Slack notification for these conditions. | Retries may succeed. An hour without recovery warrants checking what is blocking the work. |
| A public certificate has 14 days or less left, cannot be read or its check stops reporting. | **PagerDuty after two consecutive failed or missing hourly checks.** | Automatic renewal may have failed. Investigate while there is still time to prevent an outage. |
| A container crashes unexpectedly. | **Slack immediately.** Send a separate message when the service recovers. | The team needs a record of the crash even if the replacement starts normally and users never notice. |
| A notification fails to reach PagerDuty. | **Slack immediately for every failed attempt**, including retries. | The on-call person may have missed an alert. Reporting the failure needs a route independent of PagerDuty. |

**Page when the first applicable threshold is reached.** If a container crashes at 10:00, notify Slack. If users start seeing errors at 10:05 and the errors persist, page at 10:20. If users are unaffected but the second instance is still missing at 11:00, page then. If service fully recovers before either threshold, no page is needed.

The same thresholds apply during deployments. Routine container replacements do not count as crashes.

**Implementation status.** This is the intended policy. The [current alarms](../cdk/lib/monitoring-stack.ts) still use different thresholds and suppress outage notifications during deployments. The [notification relay](../cdk/notification-delivery.md) reports failed service alarm deliveries to Slack. Crash reporting is pending. [Application error messages](../server/resources/log4j2.xml) still go directly to PagerDuty.
