(ns oph.va.virkailija.virkailija-notifications-test
  (:require [clojure.test :refer [deftest is]]
            [oph.common.email :as common-email]
            [oph.va.virkailija.email :as email]
            [oph.va.virkailija.virkailija-notifications :as notifications]))

(deftest next-run-sends-only-what-an-interrupted-run-left-unsent-test
  (let [saved (atom [])
        interrupt? (atom true)]
    (with-redefs [notifications/get-muutoshakemuksia-kasittelematta
                  (constantly [{:avustushaku-id 1 :to "a@example.com"}
                               {:avustushaku-id 1 :to "b@example.com"}
                               {:avustushaku-id 2 :to "a@example.com"}])
                  common-email/get-emails-saved-today (fn [_] @saved)
                  email/send-muutoshakemuksia-kasittelematta
                  (fn [{:keys [avustushaku-id to]}]
                    (when (and @interrupt? (= 1 (count @saved)))
                      (throw (ex-info "interrupted" {})))
                    (swap! saved conj {:avustushaku-id avustushaku-id :to [to]}))]
      (is (thrown? Exception (notifications/send-muutoshakemuksia-kasittelematta-notifications)))
      (reset! interrupt? false)
      (notifications/send-muutoshakemuksia-kasittelematta-notifications)
      (notifications/send-muutoshakemuksia-kasittelematta-notifications))
    (is (= [{:avustushaku-id 1 :to ["a@example.com"]}
            {:avustushaku-id 1 :to ["b@example.com"]}
            {:avustushaku-id 2 :to ["a@example.com"]}]
           @saved))))
