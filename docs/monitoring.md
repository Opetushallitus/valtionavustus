# When to page the VA on-call team

Page someone when they can help restore service or prevent a failure. Give automatic recovery time to work. Use Slack for important events the team should know about even if nobody needs to intervene.

| What happened? | When and where? | Why? |
| --- | --- | --- |
| A public health check keeps failing, or a hakija entry page fails to render or load its assets. | **PagerDuty after 15 failed one-minute periods** for the same check. | A brief interruption may clear on its own. Waiting an hour could prevent users from submitting or processing applications. |
| Hakija or virkailija has fewer healthy targets than expected. | **PagerDuty after 60 minutes.** | Give ECS time to replace a failed task. A persistent shortfall leaves less capacity for the next failure. |
| One task averages above 85% CPU or memory in all 12 five-minute periods. | **CloudWatch only.** Check the task ID in the alarm. | Sustained high usage helps diagnose a problem. On its own it gives the on-call person no clear action. |
| No task completes a scheduled email retry scan. | **PagerDuty after 60 minutes** without a completion, including missing logs. | Saved emails can accumulate silently if the retry worker stops. |
| No task completes the hourly raportointivelvoite reminder or reconciliation check. | **PagerDuty after 90 minutes** for either job. Dev runs only the reminder. | Allow 30 minutes beyond the hourly interval for processing. The monthly reconciliation report is checked hourly. |
| A scheduled notification misses its deadline. | **PagerDuty one hour after the scheduled start in winter and two hours after it in summer**, in production. | The next run may select different hakemukset, leaving recipients without a reminder. |
| A maksatus remains unsent in a maksuerä with a recorded send status. | **PagerDuty only after 60 minutes.** | A migration assigned some legacy payments to batches before VA tracked sending. The monitor skips batches with a null `send_status`. |
| A maksuerä is still sending and makes no progress. | **PagerDuty only after 60 minutes** since the start or last successful upload. | A large maksuerä can take time while payments are still going through. |
| No task reports both Handi payment ages. | **PagerDuty after 60 minutes** without a complete report. | The payment alarms cannot detect a stalled payment while reports are missing. |
| No scheduled maksupalaute retrieval succeeded during the Finnish calendar day. | **PagerDuty only at midnight Finnish time** in QA and production. | The daily check catches both exhausted retries and a job that never ran. An empty fetch counts as success. |
| A public certificate has 14 days or less left, cannot be read or its check stops reporting. | **PagerDuty after two consecutive failed or missing hourly checks.** | Automatic renewal may have failed. Investigate while there is still time to prevent an outage. |
| A hakija or virkailija page loads the wrong bundle or its JavaScript crashes, or the check stops reporting. Only where the frontend comes from S3, which is dev for now. | **PagerDuty after two consecutive failed or missing five-minute checks.** | A missing or broken bundle leaves the page blank while the health check still succeeds. |
| A container crashes unexpectedly. | **Slack only, immediately for every crash.** No recovery message. | Even repeated crashes can recover automatically. Page only if availability or capacity crosses its own threshold. |
| A notification fails to reach PagerDuty. | **Slack immediately for every failed attempt**, including retries. | The on-call person may have missed an alert. Reporting the failure needs a route independent of PagerDuty. |

**Page when the first applicable threshold is reached.** If a container crashes at 10:00, notify Slack. If a public health check starts failing at 10:05 and keeps failing, expect a page around 10:20. If users are unaffected but the second instance is still missing at 11:00, page then. If service fully recovers before either threshold, no page is needed.

The same thresholds apply during deployments. Routine container replacements do not count as crashes.

**Public availability.** Separate [Synthetics canaries](../cdk/lib/monitoring-stack.ts) check `/api/healthcheck` every minute on Finnish hakija, Swedish hakija and virkailija. Two Firefox checks open the Finnish and Swedish hakija entry pages with an empty cache. A health check can succeed while a missing JavaScript bundle leaves the page blank. Where the frontend comes from S3, a separate Firefox check opens every kind of hakija and virkailija page every five minutes and has its own alarm. The same check runs in every deploy, and a failure restores the previous pages. CloudWatch tracks missing observations separately. One successful minute can clear a check’s alarm. PagerDuty resolves the shared incident when the last failing check recovers. Outages and recoveries stay out of Slack.

**Email retries.** The [scheduled job](../server/src/clojure/oph/va/virkailija/email.clj#L652) runs every minute. Search all task logs for `Email retry scan completed`. An empty scan or a scan that handled individual delivery failures counts. Manual retries and lock skips do not count. Check log delivery, Quartz, the `EmailRetry` lock and database access. The alarm waits an hour on creation and clears on the first reported completion. Individual delivery failures retain their existing error reporting.

**Handi payments.** Every five minutes, VA logs the ages and IDs of the oldest unsent maksatus and the maksuerä that has waited longest for progress. Look for `Handi payment monitoring` and confirm receipt in Handi before resending. A manual resend creates a new maksatus version and restarts its timer. The SFTP health check is diagnostic only.

**Missing Handi reports.** Find the last `Handi payment monitoring` entry across all tasks. If other logs are arriving, look for `Could not check Handi payment progress` and check the database connection pool. If all logs stopped, check task health and log delivery. The first entry with both payment ages clears the reporting alarm, even if a payment is overdue. Check the reported ages separately.

**Maksupalaute.** The 04:00 job logs `Maksupalaute retrieval succeeded` after a successful fetch. A missed run pages about 20 hours later. The alarm clears at the next midnight following a successful run. A new alarm waits 48 hours before evaluating because its log filter cannot see earlier fetches. Dev has no scheduled fetch.

Other [application error messages](../server/resources/log4j2.xml) still go directly to PagerDuty.

## Investigating a missed notification

Search the shared application log for `Scheduled job completed` and the alarm's `scheduledJob`. Match `scheduledAt` (UTC) to the expected run. Check `durationMs`, recent deployments and the last `Running job:` entry. One completion across all tasks is enough. An empty run counts. Lock skips and manual calls cannot clear the alarm.

The [scheduled job monitoring module](../cdk/lib/scheduled-job-monitoring.ts) counts completions from all tasks in two consecutive UTC hours. Each window covers both possible UTC start times for a Finnish job. CloudWatch pages if both hours pass without a completion on a scheduled day. Keep the weekday, Monday and first-of-month rules in sync with the [production Quartz schedules](../server/config/aws-prod.edn).

| Finnish start | UTC window | Finnish deadline in winter | Finnish deadline in summer |
| --- | --- | --- | --- |
| 07:00 | 04:00–06:00 | 08:00 | 09:00 |
| 08:00 | 05:00–07:00 | 09:00 | 10:00 |
| 14:00 | 11:00–13:00 | 15:00 | 16:00 |

New calendar alarms wait three hours for the log filters to collect data. Outside the window, silence leaves the alarm unchanged. A completion counts when its hourly period closes. The metric uses the time the job finished, so check `scheduledAt` in the logs if an unusually long run may have overlapped the next one.

Before resending, check queued messages for the affected hakemukset. A crash can leave part of the batch saved. A late completion or the next successful run clears that job's alarm, but recipients missed on an earlier date may still need help. The monitor never replays jobs or verifies SMTP delivery.
