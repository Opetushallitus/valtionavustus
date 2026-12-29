(ns oph.va.virkailija.payment-batches-data-test
  (:require [clojure.test :refer [deftest is testing use-fixtures]]
            [oph.common.job-lock :as job-lock]
            [oph.soresu.common.db :as db]
            [oph.va.hakija.db.migrations :as hakija-migrations]
            [oph.va.virkailija.application-data :as application-data]
            [oph.va.virkailija.db.migrations :as virkailija-migrations]
            [oph.va.virkailija.grant-data :as grant-data]
            [oph.va.virkailija.payment-batches-data :as payment-batches-data]
            [oph.va.virkailija.payments-data :as payments-data]))

(def avustushaku-id -1)
(def other-avustushaku-id -2)
(def wait-ms 10000)

(defn- delete-test-batches! []
  (db/execute! "DELETE FROM virkailija.payment_batches WHERE grant_id < 0" []))

(use-fixtures :once (fn [run-tests]
                      (try
                        (hakija-migrations/migrate "db/migration/hakija" "oph/va/hakija/db/migrations")
                        (virkailija-migrations/migrate "db/migration/virkailija" "oph/va/virkailija/db/migrations")
                        (run-tests)
                        (finally (db/close-datasource!)))))

(use-fixtures :each (fn [run-test]
                      (try
                        (delete-test-batches!)
                        (run-test)
                        (finally (delete-test-batches!)))))

(defn- batch-values [grant-id]
  {:invoice-date nil
   :due-date nil
   :receipt-date nil
   :currency "EUR"
   :partner ""
   :grant-id grant-id})

(defn- create-batch! [grant-id]
  (:id (payment-batches-data/create-batch (batch-values grant-id))))

(defn- send-status [grant-id batch-id]
  (:send-status (payment-batches-data/get-batch-send-status grant-id batch-id)))

(deftest one-send-at-a-time-per-avustushaku-test
  (let [batch-id (create-batch! avustushaku-id)
        second-batch-id (create-batch! avustushaku-id)
        other-batch-id (create-batch! other-avustushaku-id)
        finish-sends (promise)
        finished-sends {batch-id (promise) other-batch-id (promise)}]
    (with-redefs [grant-data/get-grant (fn [id] {:id id})
                  payment-batches-data/payments-to-send (constantly [])
                  payment-batches-data/run-send-job! (fn [{:keys [batch]}]
                                                       (deref finish-sends wait-ms :timeout)
                                                       (deliver (finished-sends (:id batch)) true))]
      (try
        (is (true? (payment-batches-data/start-send-job! avustushaku-id batch-id {})))
        (testing "another maksuera of the same avustushaku is refused and left untouched"
          (is (false? (payment-batches-data/start-send-job! avustushaku-id second-batch-id {})))
          (is (nil? (send-status avustushaku-id second-batch-id))))
        (testing "another avustushaku is not blocked"
          (is (true? (payment-batches-data/start-send-job! other-avustushaku-id other-batch-id {}))))
        (testing "asking for the status does not fail a running send"
          (is (= "sending" (send-status avustushaku-id batch-id))))
        (finally (deliver finish-sends true)))
      (doseq [finished (vals finished-sends)]
        (is (true? (deref finished wait-ms false)))))))

(deftest shutdown-lets-the-current-maksatus-finish-test
  (let [batch-id (create-batch! avustushaku-id)
        upload-started (promise)
        finish-upload (promise)
        marked-sent (atom [])]
    (with-redefs [grant-data/get-grant (fn [id] {:id id})
                  payment-batches-data/test-send-delay! (constantly nil)
                  payment-batches-data/payments-to-send (constantly [{:payment {:id 1}} {:payment {:id 2}}])
                  payment-batches-data/send-payment (fn [payment _ _]
                                                      (deliver upload-started true)
                                                      (deref finish-upload wait-ms :timeout)
                                                      {:success true :payment payment})
                  payments-data/update-payment (fn [payment _]
                                                 (swap! marked-sent conj [(:id payment) (:paymentstatus-id payment)]))
                  application-data/revoke-application-tokens (constantly nil)]
      (try
        (is (true? (payment-batches-data/start-send-job! avustushaku-id batch-id {})))
        (is (true? (deref upload-started wait-ms false)))
        (let [shutdown (future (payment-batches-data/stop-send-jobs!) :stopped)]
          (is (= :still-waiting (deref shutdown 500 :still-waiting)))
          (deliver finish-upload true)
          (is (= :stopped (deref shutdown wait-ms :timeout))))
        (is (= [[1 "sent"]] @marked-sent))
        (is (= {:send-status "failed" :sent-count 1 :total-count 2}
               (dissoc (payment-batches-data/get-batch-send-status avustushaku-id batch-id) :id)))
        (finally
          (deliver finish-upload true)
          (reset! @#'payment-batches-data/stopping? false))))))

(deftest status-query-cannot-block-a-starting-send-test
  (let [batch-id (create-batch! avustushaku-id)
        lock-taken? (atom false)]
    (with-redefs [job-lock/with-job-lock (fn [_ _] (reset! lock-taken? true))]
      (is (nil? (send-status avustushaku-id batch-id)))
      (is (false? @lock-taken?)))))

(deftest simultaneous-creations-test
  (let [grant-ids (range -4 0)
        create #(payment-batches-data/create-batch-unless-exists-today (batch-values %))
        start (promise)
        creations (doall (for [grant-id (concat grant-ids grant-ids)]
                           (future @start (create grant-id))))
        _ (deliver start true)
        created-at-once (doall (keep deref creations))
        created-on-retry (doall (keep create grant-ids))
        created (concat created-at-once created-on-retry)]
    (testing "an avustushaku gets one maksuera per day, on a retry if the first attempt was refused"
      (is (= grant-ids (sort (map :grant-id created)))))
    (testing "every maksuera gets its own batch number"
      (is (apply distinct? (map :batch-number created))))))
