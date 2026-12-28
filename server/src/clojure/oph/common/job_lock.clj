(ns oph.common.job-lock
  (:require [clojure.tools.logging :as log]
            [oph.soresu.common.db :refer [query with-tx]]))

(defn with-job-lock
  "Calls f only if the job is not already running, on this or another instance. Otherwise logs a skip and returns nil.

   The lock lives in its own transaction, which stays open while f runs. Postgres releases it when
   that transaction ends, also when f throws or the instance dies.
   f must do its own database work through its own connections, as with-tx and query do by default."
  [job-name f]
  (with-tx
    (fn [tx]
      (if (:locked (first (query tx
                                 "SELECT pg_try_advisory_xact_lock(hashtext('va-scheduled-task'), hashtext(?)) AS locked"
                                 [job-name])))
        (do
          (log/info "Running job:" job-name)
          (f))
        (log/info "Skipping job, already running:" job-name)))))
