import React from 'react'
import { createRoot } from 'react-dom/client'
import { matchPath } from 'react-router-dom'
import _ from 'lodash'

import DateUtil from 'soresu-form/web/DateUtil'
import HttpUtil, { getEnvironment } from 'soresu-form/web/HttpUtil'
import { Avustushaku, Hakemus, HakemusArviointiStatus } from 'soresu-form/web/va/types'

import HakemusArviointiStatuses from '../HakemusArviointiStatuses'
import { HakuData } from '../types'
import { getUserInfoOrStartLogin } from '../userInfo'

import 'soresu-form/web/form/style/theme.css'
import '../style/main.css'
import './summary.css'
import ErrorBoundary from '../common-components/ErrorBoundary'

type SummaryStatus = HakemusArviointiStatus | 'refused'
type HakemuksetByStatus = Partial<Record<SummaryStatus, Hakemus[]>>

interface SavedSearch {
  'hakemus-ids': number[] | null
}

const statusesInOrder: SummaryStatus[] = [
  ...[...HakemusArviointiStatuses.statuses].reverse(),
  'refused',
]

const groupByStatus = (hakemusList: Hakemus[]): HakemuksetByStatus => {
  return _.groupBy(hakemusList, (hakemus) => (hakemus.refused ? 'refused' : hakemus.arvio.status))
}

const avustusHakuLabelString = (avustushaku: Avustushaku): string => {
  const { duration, name } = avustushaku.content
  const start = DateUtil.asDateString(duration.start)
  const end = DateUtil.asDateString(duration.end)
  return `${name.fi} (${start}-${end})`
}

const statusFiForSummary = (status: SummaryStatus): string => {
  switch (status) {
    case 'rejected':
      return 'Kielteiset päätökset'
    case 'accepted':
      return 'Myönteiset päätökset'
    case 'refused':
      return 'Vastaanottamatta jättäneet'
    default:
      return HakemusArviointiStatuses.statusToFI(status)
  }
}

const sumByOphShare = (hakemusList: Hakemus[]): number => {
  return _.sumBy(hakemusList, (hakemus) => hakemus['budget-oph-share'])
}

const sumByBudgetGranted = (hakemusList: Hakemus[]): number => {
  return _.sumBy(hakemusList, (hakemus) => hakemus.arvio['budget-granted'] ?? 0)
}

interface SummaryAppProps {
  avustushaku: Avustushaku
  hakemusList: Hakemus[]
}

const SummaryApp = ({ avustushaku, hakemusList }: SummaryAppProps) => {
  const hakemuksetByStatus = groupByStatus(hakemusList)
  const titleString = 'Päätöslista – ' + avustusHakuLabelString(avustushaku)
  const mailToBody = encodeURIComponent(
    titleString + '\n\nLinkki päätöslistaan:\n\n' + location.href
  )
  const mailToLink = 'mailto:?subject=' + titleString + '&body=' + mailToBody

  return (
    <section id="container" className="section-container">
      <SummaryHeading
        avustushaku={avustushaku}
        hakemusList={hakemusList}
        hakemuksetByStatus={hakemuksetByStatus}
      />
      {statusesInOrder.map((status) => {
        const hakemukset = hakemuksetByStatus[status]
        return (
          hakemukset && (
            <SummaryListing
              key={status}
              arvioStatus={status}
              hakemusList={hakemukset}
              grant={avustushaku}
            />
          )
        )
      })}
      <div id="summary-link">
        <a href={mailToLink}>Lähetä linkki sähköpostilla</a>
      </div>
    </section>
  )
}

interface SummaryHeadingProps {
  avustushaku: Avustushaku
  hakemusList: Hakemus[]
  hakemuksetByStatus: HakemuksetByStatus
}

const SummaryHeading = ({ avustushaku, hakemusList, hakemuksetByStatus }: SummaryHeadingProps) => {
  return (
    <div>
      <h1>{avustusHakuLabelString(avustushaku)}</h1>
      <h2 style={{ textTransform: 'uppercase' }}>Päätöslista</h2>
      <table className="summary-heading-table">
        <thead>
          <tr>
            <th className="arvio-status-column">&nbsp;</th>
            <th className="count-column">Kpl</th>
            <th className="applied-money-column">Haettu</th>
            <th className="granted-money-column">Myönnetty</th>
          </tr>
        </thead>
        <tbody>
          {statusesInOrder.map((status) => {
            const hakemukset = hakemuksetByStatus[status]
            return (
              hakemukset && (
                <SummaryTableRow
                  key={status}
                  label={statusFiForSummary(status)}
                  count={hakemukset.length}
                  applied={sumByOphShare(hakemukset)}
                  granted={sumByBudgetGranted(hakemukset)}
                  testIdPrefix={status}
                />
              )
            )
          })}
        </tbody>
        <tfoot>
          <SummaryTableRow
            label="Yhteensä"
            count={hakemusList.length}
            applied={sumByOphShare(hakemusList)}
            granted={sumByBudgetGranted(hakemusList)}
            isTotalSummary={true}
            testIdPrefix="combined"
          />
        </tfoot>
      </table>
    </div>
  )
}

interface SummaryTableRowProps {
  label: string
  count: number
  applied: number
  granted: number
  isTotalSummary?: boolean
  testIdPrefix: string
}

const SummaryTableRow = ({
  label,
  count,
  applied,
  granted,
  isTotalSummary = false,
  testIdPrefix,
}: SummaryTableRowProps) => {
  const moneyClasses = isTotalSummary ? 'money sum' : 'money'
  return (
    <tr className="summary-heading-table-row" data-test-id={`summary-for-${testIdPrefix}`}>
      <td className="arvio-status-column">{label}</td>
      <td className="count-column">{count}</td>
      <td className="applied-money-column">
        <span className={moneyClasses}>{applied}</span>
      </td>
      <td className="granted-money-column">
        <span className={moneyClasses}>{granted}</span>
      </td>
    </tr>
  )
}

interface SummaryListingProps {
  arvioStatus: SummaryStatus
  hakemusList: Hakemus[]
  grant: Avustushaku
}

const SummaryListing = ({ arvioStatus, hakemusList, grant }: SummaryListingProps) => {
  const hakemusListSorted = _.sortBy(hakemusList, 'organization-name')
  const heading = `${statusFiForSummary(arvioStatus)} (${hakemusListSorted.length})`
  const ophShareSum = sumByOphShare(hakemusListSorted)
  const multiBatch = Boolean(grant.content.multiplemaksuera && grant.content['payment-size-limit'])
  const budgetGrantedSum = sumByBudgetGranted(hakemusListSorted)

  return (
    <table className="summary-hakemus-table" data-test-id={`${arvioStatus}-table`}>
      <thead>
        <tr>
          <th
            colSpan={5}
            className="status-heading-column"
            data-test-id={`${arvioStatus}-table-heading`}
          >
            {heading}
          </th>
        </tr>
        <tr>
          <th className="organization-column">Hakija</th>
          <th className="project-name-column">Hanke</th>
          <th className="applied-money-column">Haettu</th>
          <th className="granted-money-column">Myönnetty</th>
          {multiBatch ? <th className="batch-column">1. erä</th> : null}
          {multiBatch ? <th className="batch-column">2. erä</th> : null}
          <th className="comment-column">Huom</th>
        </tr>
      </thead>
      <tbody>
        {hakemusListSorted.map((hakemus) => {
          return (
            <HakemusRow key={hakemus.id} hakemus={hakemus} multiBatch={multiBatch} grant={grant} />
          )
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2} className="total-applications-column">
            &nbsp;
          </td>
          <td className="applied-money-column">
            <span className="money sum">{ophShareSum}</span>
          </td>
          <td className="granted-money-column">
            <span className="money sum">{budgetGrantedSum}</span>
          </td>
          {multiBatch ? <td className="batch-column">&nbsp;</td> : null}
          {multiBatch ? <td className="batch-column">&nbsp;</td> : null}
          <td className="comment-column">&nbsp;</td>
        </tr>
      </tfoot>
    </table>
  )
}

function calculateFirstBatch(budgetGranted: number, grant: Avustushaku): number {
  const {
    'payment-size-limit': sizeLimit,
    'payment-fixed-limit': fixedLimit = Infinity,
    'payment-min-first-batch': firstBatchPercentage = 0,
  } = grant.content
  if (sizeLimit === 'no-limit' || budgetGranted >= fixedLimit) {
    return (budgetGranted * firstBatchPercentage) / 100.0
  }
  return budgetGranted
}

interface HakemusRowProps {
  hakemus: Hakemus
  multiBatch: boolean
  grant: Avustushaku
}

const HakemusRow = ({ hakemus, multiBatch, grant }: HakemusRowProps) => {
  const htmlId = 'hakemus-' + hakemus.id
  const hakemusName = hakemus['project-name']
  const budgetGranted = hakemus.arvio['budget-granted'] ?? 0
  const firstBatch = calculateFirstBatch(budgetGranted, grant)

  return (
    <tr id={htmlId} className="overview-row">
      <td className="organization-column" title={hakemus['organization-name']}>
        {hakemus['organization-name']}
      </td>
      <td className="project-name-column" title={hakemusName}>
        {hakemusName}
      </td>
      <td className="applied-money-column">
        <span className="money">{hakemus['budget-oph-share']}</span>
      </td>
      <td className="granted-money-column">
        <span className="money">{hakemus.arvio['budget-granted']}</span>
      </td>
      {multiBatch ? <td className="batch-column">{firstBatch.toFixed(0)} €</td> : null}
      {multiBatch ? (
        <td className="batch-column">{(budgetGranted - firstBatch).toFixed(0)} €</td>
      ) : null}
      <td className="comment-column" title={hakemus.arvio['summary-comment']}>
        {hakemus.arvio['summary-comment']}
      </td>
    </tr>
  )
}

function openSavedSearchWhenReady(): void {
  setInterval(() => {
    const redirectUrlFromServer = localStorage.getItem('va.arviointi.admin.summary.url')
    if (redirectUrlFromServer) {
      localStorage.removeItem('va.arviointi.admin.summary.url')
      window.location.href = redirectUrlFromServer
    }
  }, 500)
}

function findSavedHakemukset(savedSearch: SavedSearch, hakemukset: Hakemus[]): Hakemus[] {
  const hakemusIds = savedSearch['hakemus-ids']
  if (!hakemusIds) {
    throw new Error('Saved search has no hakemus ids')
  }
  return hakemusIds.map((id) => {
    const hakemus = hakemukset.find((h) => h.id === id)
    if (!hakemus) {
      throw new Error(`Hakemus ${id} of the saved search was not found`)
    }
    return hakemus
  })
}

async function renderSummary(avustushakuId: string, savedSearchId: string): Promise<void> {
  await Promise.all([getEnvironment(), getUserInfoOrStartLogin()])
  const [{ avustushaku, hakemukset }, savedSearch] = await Promise.all([
    HttpUtil.get<HakuData>(`/api/avustushaku/${avustushakuId}`),
    HttpUtil.get<SavedSearch>(`/api/avustushaku/${avustushakuId}/searches/${savedSearchId}`),
  ])
  const app = document.getElementById('app')
  createRoot(app!).render(
    <ErrorBoundary>
      <SummaryApp
        avustushaku={avustushaku}
        hakemusList={findSavedHakemukset(savedSearch, hakemukset)}
      />
    </ErrorBoundary>
  )
}

const route = matchPath(
  '/yhteenveto/avustushaku/:avustushakuId/listaus/:savedSearchId/',
  location.pathname
)
if (route?.params.avustushakuId && route.params.savedSearchId) {
  void renderSummary(route.params.avustushakuId, route.params.savedSearchId)
} else {
  openSavedSearchWhenReady()
}
