import HttpUtil, { getHttpResponseErrorStatus } from 'soresu-form/web/HttpUtil'

import { UserInfo } from './types'

export async function getUserInfoOrStartLogin(): Promise<UserInfo> {
  try {
    return await HttpUtil.get<UserInfo>('/api/userinfo')
  } catch (error: unknown) {
    if (getHttpResponseErrorStatus(error) === 401) {
      const { pathname, search } = window.location
      const params = new URLSearchParams({ 'return-to': `${pathname}${search}` })
      window.location.assign(`/login/start?${params}`)
    }
    throw error
  }
}
