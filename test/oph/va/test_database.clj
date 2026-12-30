(ns oph.va.test-database
  (:require [oph.soresu.common.db :as db]
            [oph.va.hakija.db.migrations :as hakija-dbmigrations]
            [oph.va.virkailija.db.migrations :as dbmigrations]))

(defn with-migrated-database [run-tests]
  (try
    (hakija-dbmigrations/migrate "db/migration/hakija"
                                 "oph/va/hakija/db/migrations")
    (dbmigrations/migrate "db/migration/virkailija"
                          "oph/va/virkailija/db/migrations")
    (run-tests)
    (finally (db/close-datasource!))))
