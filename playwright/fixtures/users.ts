export const users = {
  valtionavustus: {
    'person-oid': '1.2.246.562.24.15653262222',
    'first-name': '_',
    surname: 'valtionavustus',
    email: 'santeri.horttanainen@reaktor.com',
    lang: 'fi',
    privileges: ['va-admin'],
  },
  paivipaakayttaja: {
    'person-oid': '1.2.246.562.24.99000000001',
    'first-name': 'Päivi',
    surname: 'Pääkäyttäjä',
    email: 'paivi.paakayttaja@example.com',
    lang: 'fi',
    privileges: ['va-admin'],
  },
  viivivirkailija: {
    'person-oid': '1.2.246.562.24.99000000002',
    'first-name': 'Viivi',
    surname: 'Virkailija',
    email: 'viivi.virkailja@exmaple.com',
    lang: 'fi',
    privileges: ['va-user'],
  },
  jotpakayttaja: {
    'person-oid': '1.2.246.562.24.99000000003',
    'first-name': 'Jotpa',
    surname: 'Käyttäjä',
    email: 'jotpa.kayttaja@jotpa.fi',
    lang: 'fi',
    privileges: ['va-admin'],
  },
}

export type Username = keyof typeof users
