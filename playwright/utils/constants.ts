import * as path from 'path'
import { Answers } from './types'

export const VIRKAILIJA_URL = process.env.VIRKAILIJA_URL || 'http://127.0.0.1:8081'
export const HAKIJA_URL = process.env.HAKIJA_URL || 'http://127.0.0.1:8080'
export const API_MOCK_URL = process.env.API_MOCK_URL || 'http://127.0.0.1:42080'
export const FAKESMTP_URL = process.env.FAKESMTP_URL || 'http://127.0.0.1:8025'
export const TEST_Y_TUNNUS = '2050864-5'
export const dummyPdfPath = path.join(__dirname, 'dummy.pdf')
export const dummyExcelPath = path.join(__dirname, 'dummy.xls')

export const answers = {
  contactPersonEmail: 'erkki.esimerkki@example.com',
  contactPersonName: 'Erkki Esimerkki',
  contactPersonPhoneNumber: '666',
  projectName: 'Rahassa kylpijät Ky Ay Oy',
}

export const swedishAnswers: Answers = {
  contactPersonEmail: 'lars.andersson@example.com',
  contactPersonName: 'Lars Andersson',
  contactPersonPhoneNumber: '1337',
  projectName: 'Vi Simmar i Pengar Ab',
  lang: 'sv',
}
