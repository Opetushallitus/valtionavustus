(ns oph.va.virkailija.email-retry-test
  (:require [clojure.test :refer [deftest is]]
            [oph.common.email :as email]
            [oph.soresu.common.db :as db]))

(def unsent-row
  {:email-id 1
   :body "body"
   :from "from@example.com"
   :sender "sender@example.com"
   :to ["to@example.com"]
   :cc ["cc@example.com"]
   :subject "subject"
   :lang "fi"
   :email-type "muutoshakemus-paatos"
   :avustushaku-id 2
   :hakemus-id 3
   :muutoshakemus-id 4
   :attachment-title "oikaisuvaatimus.pdf"
   :attachment-description "Oikaisuvaatimusosoitus"
   :attachment-contents (.getBytes "pdf")})

(deftest retried-email-keeps-its-attachment-cc-and-ids-test
  (let [sent (atom [])
        events (atom [])]
    (with-redefs [db/query (constantly [unsent-row])
                  email/send-mail! (fn [message body] (swap! sent conj (assoc message :body body)))
                  email/create-email-event (fn [email-id success email]
                                             (swap! events conj [email-id success (select-keys email [:email-type :avustushaku-id :hakemus-id :muutoshakemus-id])]))]
      (email/retry-sending-failed-emails))
    (is (= [{:body "body"
             :cc ["cc@example.com"]
             :attachment {:title "oikaisuvaatimus.pdf"
                          :description "Oikaisuvaatimusosoitus"
                          :contents (:attachment-contents unsent-row)}}]
           (map #(select-keys % [:body :cc :attachment]) @sent)))
    (is (= [[1 true {:email-type "muutoshakemus-paatos"
                     :avustushaku-id 2
                     :hakemus-id 3
                     :muutoshakemus-id 4}]]
           @events))))

(deftest invalid-email-is-recorded-as-failed-and-not-sent-test
  (let [sent (atom [])
        events (atom [])]
    (with-redefs [db/query (constantly [(assoc unsent-row :to [])])
                  email/send-mail! (fn [message _] (swap! sent conj message))
                  email/create-email-event (fn [email-id success _] (swap! events conj [email-id success]))]
      (email/retry-sending-failed-emails))
    (is (= [] @sent))
    (is (= [[1 false]] @events))))

(defn- first-send [send-mail!]
  (let [sent (promise)
        event (promise)]
    (with-redefs [email/insert-email! (constantly {:id 1})
                  email/send-mail! (fn [message body]
                                     (deliver sent (assoc message :body body))
                                     (send-mail!))
                  email/create-email-event (fn [email-id success email]
                                             (deliver event [email-id success (select-keys email [:email-type :avustushaku-id :hakemus-id :muutoshakemus-id])]))]
      (email/try-send-email!
       (email/message :fi :paatos ["to@example.com"] "subject" "body"
                      :cc ["cc@example.com"]
                      :bcc "bcc@example.com"
                      :reply-to "reply@example.com"
                      :attachment (email/attachment "title" "description" "contents"))
       :from "from@example.com"
       :avustushaku-id 2
       :hakemus-id 3
       :muutoshakemus-id 4)
      {:sent (select-keys (deref sent 5000 nil) [:from :to :cc :bcc :reply-to :subject :body :attachment])
       :event (deref event 5000 nil)})))

(def ^:private expected-first-send
  {:from "from@example.com"
   :to ["to@example.com"]
   :cc ["cc@example.com"]
   :bcc "bcc@example.com"
   :reply-to "reply@example.com"
   :subject "subject"
   :body "body"
   :attachment {:title "title" :description "description" :contents "contents"}})

(def ^:private expected-event-ids
  {:email-type :paatos :avustushaku-id 2 :hakemus-id 3 :muutoshakemus-id 4})

(deftest first-send-sends-the-whole-email-and-records-success-test
  (is (= {:sent expected-first-send
          :event [1 true expected-event-ids]}
         (first-send (constantly nil)))))

(deftest failed-first-send-is-recorded-as-failed-test
  (is (= {:sent expected-first-send
          :event [1 false expected-event-ids]}
         (first-send #(throw (Exception. "smtp down"))))))
