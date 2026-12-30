import React from 'react'
import { createRoot } from 'react-dom/client'
import queryString from 'query-string'

import { getEnvironment } from 'soresu-form/web/HttpUtil'
import { EnvironmentApiResponse } from 'soresu-form/web/va/types/environment'

import 'soresu-form/web/form/style/theme.css'
import '../style/virkailija.css'
import './login.css'
import * as styles from '../common-components/Header.module.css'
import ErrorBoundary from '../common-components/ErrorBoundary'

interface LoginProps {
  environment: EnvironmentApiResponse
}

const Login = ({ environment: { opintopolku } }: LoginProps) => {
  const query = queryString.parse(location.search)
  const hasError = query.error === 'true'
  const isNotPermitted = query['not-permitted'] === 'true'
  return (
    <div>
      <div className={styles.headerContainer}>
        <div className={styles.header}>
          <div className={styles.headerLinks}>
            <img
              src="/img/logo.png"
              width="142"
              height="40"
              alt="Opetushallitus / Utbildningsstyrelsen"
            />
          </div>
          <div className={styles.headerControls}></div>
        </div>
      </div>
      <section id="container">
        <div className="row">
          {isNotPermitted && (
            <div className="error">Sinulla ei ole oikeuksia valtionavustusjärjestelmään.</div>
          )}
        </div>
        <div className="row">
          {hasError && <div className="error">Sisäänkirjautuminen epäonnistui.</div>}
        </div>
        <div hidden={isNotPermitted} className="row">
          <a href="/">Kirjaudu sisään</a>
        </div>
        <div hidden={!isNotPermitted} className="row">
          {opintopolku && (
            <>
              <a href={opintopolku.url + opintopolku['permission-request']}>Ano lisää oikeuksia</a>{' '}
              tai{' '}
            </>
          )}
          <a href="/login/logout">kirjaudu ulos</a> opintopolusta
        </div>
      </section>
    </div>
  )
}

const app = document.getElementById('app')
const root = createRoot(app!)

async function renderLogin(): Promise<void> {
  const environment = await getEnvironment()
  root.render(
    <ErrorBoundary>
      <Login environment={environment} />
    </ErrorBoundary>
  )
}

void renderLogin()
