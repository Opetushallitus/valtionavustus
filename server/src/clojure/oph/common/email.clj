(ns oph.common.email
  (:require [clojure.core.async :refer [go]]
            [clojure.spec.alpha :as s]
            [clojure.tools.logging :as log]
            [clojure.string :as string]
            [clojure.java.io :as io]
            [oph.soresu.common.config :refer [config]]
            [oph.soresu.common.db :refer [query execute!]]
            [oph.common.string :as common-string]
            [oph.common.organisation-service :as org-service])
  (:import [org.apache.commons.mail SimpleEmail]
           [org.apache.commons.mail MultiPartEmail]
           [org.apache.commons.mail ByteArrayDataSource]
           [java.io ByteArrayInputStream]))

(defn load-template [path]
  (->> path
       io/resource
       slurp))

(def smtp-config
  (when-not *compile-files*
    (:email config)))

(def contact-email-field-id "primary-email")
(def legacy-email-field-ids
  ["organization-email" contact-email-field-id "signature-email"])
(def legacy-email-field-ids-without-contact-email
  (remove #(= contact-email-field-id %) legacy-email-field-ids))

(defn get-recipients-with-org-email
  "Adds the current organization email from organisaatiopalvelu to the recipient list.
   - business-id: Y-tunnus to look up in organisaatiopalvelu
   - recipients: existing list of email addresses
   Returns: deduplicated list of recipients including org email (if found and different)"
  [business-id recipients]
  (if (string/blank? business-id)
    recipients
    (try
      (let [org-info (org-service/get-compact-translated-info business-id)
            org-email (:email org-info)]
        (if (and org-email
                 (not (some #(= (string/lower-case %)
                                (string/lower-case org-email))
                            recipients)))
          (conj (vec recipients) org-email)
          recipients))
      (catch Exception e
        (log/warn e "Failed to fetch org email for business-id:" business-id
                  "- sending to original recipients only")
        recipients))))

(defn get-current-org-email
  "Fetch the organisation's current email from organisaatiopalvelu by business-id.
   Returns the email string, or nil if business-id is blank, the org has no email,
   or the lookup fails."
  [business-id]
  (when-not (string/blank? business-id)
    (try
      (:email (org-service/get-compact-translated-info business-id))
      (catch Exception e
        (log/warn e "Failed to fetch current org email for business-id:" business-id)
        nil))))

(defn- trim-ws-or-nil [str]
  (when str
    (common-string/trim-ws str)))

(defn- clean-email-fields [raw-fields]
  (let [{:keys [to bcc cc reply-to subject]} raw-fields
        filter-blank (fn [coll] (filter (comp not string/blank?) coll))]
    (merge raw-fields
           {:to (filter-blank (mapv common-string/trim-ws to))
            :bcc (trim-ws-or-nil bcc)
            :cc (filter-blank (mapv common-string/trim-ws cc))
            :reply-to (trim-ws-or-nil reply-to)
            :subject (common-string/trim-ws subject)})))

(defn- msg->description [{:keys [from sender to subject email-type lang]}]
  (let [from (or from sender)
        email-type (name email-type)
        lang (name lang)]
    (format "%s message from %s (with sender %s) to %s (lang: %s) with subject '%s'"
            email-type
            from
            sender
            (seq to)
            lang
            subject)))

(defn- valid-message? [{:keys [to sender from subject email-type lang]}]
  (and (coll? to)
       (seq to)
       (not-any? empty? to)
       (not-empty sender)
       (not-empty from)
       (not-empty subject)
       (not-empty (name email-type))
       (not-empty (name lang))))

(defn- print-email [email-obj email-msg]
  (log/infof (string/join "\n"
                          ["Would have sent email:"
                           "----"
                           "hostname: %s"
                           "smtp port: %s"
                           "to: %s"
                           "bcc: %s"
                           "cc: %s"
                           "from: %s"
                           "reply-to: %s"
                           "bounce address: %s"
                           "other headers: %s"
                           "subject: %s"
                           "\n%s"
                           "----"])
             (.getHostName email-obj)
             (.getSmtpPort email-obj)
             (.getToAddresses email-obj)
             (.getBccAddresses email-obj)
             (.getCcAddresses email-obj)
             (.getFromAddress email-obj)
             (.getReplyToAddresses email-obj)
             (.getBounceAddress email-obj)
             (.getHeaders email-obj)
             (.getSubject email-obj)
             email-msg))

(defn- create-email [{:keys [from sender to bcc cc reply-to subject attachment]} body]
  (let [msg (if attachment (MultiPartEmail.) (SimpleEmail.))]
    (doto msg
      (.setHostName (:host smtp-config))
      (.setSmtpPort (:port smtp-config))
      (.setFrom from)
      (.addHeader "Sender" sender)
      (.setBounceAddress (:bounce-address smtp-config))
      (.setSubject subject)
      (.setMsg body))
    (when reply-to
      (.addReplyTo msg reply-to))
    (when bcc
      (.addBcc msg bcc))
    (when (:username smtp-config)
      (.setAuthentication msg (:username smtp-config) (:password smtp-config)))
    (when (= 587 (:port smtp-config))
      (.setStartTLSRequired msg true)
      (.setSSLCheckServerIdentity msg true)
      (.setSslSmtpPort msg (str 587)))
    (doseq [address cc]
      (.addCc msg address))
    (when attachment
      (let [is (ByteArrayInputStream. (:contents attachment))
            ds (ByteArrayDataSource. is, "application/pdf")]
        (.attach msg ds (:title attachment) (:description attachment))))
    (doseq [address to]
      (.addTo msg address))
    msg))

(defn- send-mail! [raw-email-fields body]
  (let [email-fields (clean-email-fields raw-email-fields)
        email (create-email email-fields body)]
    (log/info "Sending email:" (msg->description email-fields))
    (if (:enabled? smtp-config)
      (.send email)
      (print-email email body))))

(defn create-email-event [email-id success {:keys [email-type hakemus-id avustushaku-id muutoshakemus-id]}]
  (try
    (log/info "Storing email event for email: " email-id)
    (execute! "INSERT INTO virkailija.email_event
               (email_id, email_type, success, -- required
                avustushaku_id, hakemus_id, muutoshakemus_id) -- optional
               VALUES (?, ?::virkailija.email_type, ?, ?, ?, ?)"
              [email-id (name email-type) success
               avustushaku-id hakemus-id muutoshakemus-id])
    (log/info (str "Succesfully stored email event for email: " email-id))
    (catch Exception e
      (log/error (.toString e))
      (log/error (str "Failed to store email event for email: " email-id)))))

(defn- send-saved-email! [email-id {:keys [body] :as email}]
  (try
    (when-not (valid-message? email)
      (throw (ex-info "Email not valid" {:email-id email-id})))
    (send-mail! email body)
    (create-email-event email-id true email)
    (catch Exception e
      (create-email-event email-id false email)
      (throw e))))

(defn- with-attachment [{:keys [attachment-title attachment-description attachment-contents] :as msg}]
  (cond-> msg
    attachment-contents (assoc :attachment {:title       attachment-title
                                            :description attachment-description
                                            :contents    attachment-contents})))

;; The two minutes leave time for the normal send, so that the same email isn't sent twice.
;; After a failed attempt, the email must wait until it is twice as old as it was at the attempt.
;; During the first day it waits at most an hour, so that it goes out soon after an outage ends.
(defn- get-unsent-messages []
  (map with-attachment
       (query "SELECT
                 e.id AS email_id,
                 e.formatted AS body,
                 e.from_address AS from,
                 e.sender,
                 e.to_address AS to,
                 e.bcc,
                 e.cc,
                 e.reply_to,
                 e.subject,
                 e.attachment_contents,
                 e.attachment_title,
                 e.attachment_description,
                 e.email_type,
                 e.avustushaku_id,
                 e.hakemus_id,
                 e.muutoshakemus_id,
                 'fi' AS lang,
                 e.created_at AS first_created_at,
                 e.created_at + interval '1 hour' < now() AS over_hour_old
               FROM virkailija.email e
               WHERE e.email_type IS NOT NULL
                 AND e.created_at < now() - interval '2 minutes'
                 AND e.created_at > now() - interval '14 days'
                 AND NOT EXISTS (
                   SELECT 1 FROM virkailija.email_event ee
                   WHERE ee.email_id = e.id
                     AND (ee.success OR now() - ee.created_at <
                       CASE WHEN e.created_at > now() - interval '1 day'
                            THEN LEAST(ee.created_at - e.created_at, interval '1 hour')
                            ELSE ee.created_at - e.created_at
                       END)
                 )
               ORDER BY e.id" [])))

(defn retry-sending-failed-emails []
  (log/info "Looking for email messages that have not been sent")
  (let [messages (get-unsent-messages)]
    (log/info "Found" (count messages) "email messages that have not been sent")
    (doseq [msg messages]
      (let [email-id (:email-id msg)
            over-hour-old (:over-hour-old msg)
            first-created-at (:first-created-at msg)]
        (try
          (send-saved-email! email-id msg)
          (catch Exception e
            (if over-hour-old
              ;; log4j sends an alarm to PagerDuty from error level logs
              (log/error e "Failed to send email for 60 minutes:" email-id first-created-at)
              (log/info e "Failed to send email:" email-id first-created-at))))))))

(def nonempty-string (s/and string? not-empty))
(def email-address nonempty-string)
(defn nonempty-coll-of [pred]
  (s/and seq (s/coll-of pred)))

(s/def :attachment/title nonempty-string)
(s/def :attachment/description nonempty-string)
(s/def :email/attachment
  (s/nilable (s/keys :req-un [:attachment/title
                              :attachment/description
                              :attachment/contents])))
(defn attachment [title description contents]
  {:title title
   :description description
   :contents contents})

(s/def :email/lang #{:fi :sv})
(s/def :email/email-type keyword?)
(s/def :email/to (nonempty-coll-of email-address))
(s/def :email/subject nonempty-string)
(s/def :email/body nonempty-string)
(s/def :email/cc (s/nilable (s/coll-of email-address)))
(s/def :email/bcc (s/nilable email-address))
(s/def :email/reply-to (s/nilable email-address))

(s/def :email/message (s/keys :req-un [:email/lang :email/email-type :email/to :email/subject :email/body]
                              :opt-un [:email/cc :email/bcc :email/reply-to :email/attachment]))

(defn message
  "Creates an email of `type` with a seq of recipients (`to-seq`), plus optionally a `reply-to` address, seq of `cc`, `bcc`, or an `attachment`"
  ([lang type to-seq subject body & {:keys [cc bcc reply-to attachment]}]
   {:lang lang
    :email-type type
    :to to-seq
    :subject subject
    :body body
    :cc cc
    :bcc bcc
    :reply-to reply-to
    :attachment attachment}))

(defn insert-email! [email from sender avustushaku-id hakemus-id muutoshakemus-id]
  (let [{:keys [to subject cc bcc body reply-to attachment email-type]} email]
    (query
     "INSERT INTO virkailija.email
      (formatted, from_address, sender, to_address, subject, -- NOT NULL columns
       bcc, cc, reply_to, attachment_contents, attachment_title, attachment_description, -- nullable columns
       email_type, avustushaku_id, hakemus_id, muutoshakemus_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::virkailija.email_type, ?, ?, ?)
      RETURNING id"
     [body from sender to subject
      bcc cc reply-to (:contents attachment) (:title attachment) (:description attachment)
      (name email-type) avustushaku-id hakemus-id muutoshakemus-id])))

(defn try-send-email!
  "Tries to send email asynchronously. Sending is retried later if unsuccessful.
   Throws on validation error or if email cannot be inserted to db.

   Options:
   - :hakemus-id, :avustushaku-id, :muutoshakemus-id - what the email is about, saved with it.
     A hakemus needs its avustushaku, and a muutoshakemus needs its hakemus
   - :from - override sender address
   - :business-id - Y-tunnus; when provided, fetches current organization email
     from organisaatiopalvelu and adds it to recipients (deduplicated)

   Returns the id of the email added to db"
  [raw-email & {:keys [hakemus-id avustushaku-id muutoshakemus-id from business-id]}]
  (let [email (-> raw-email
                  clean-email-fields
                  (cond-> business-id
                    (update :to #(get-recipients-with-org-email business-id %))))]
    (if (s/valid? :email/message email)
      (let [lang (:lang email)
            from (or from (-> smtp-config :from lang))
            sender (-> smtp-config :sender)
            {email-id :id} (insert-email! email from sender avustushaku-id hakemus-id muutoshakemus-id)]
        (go (try
              (send-saved-email! email-id (assoc email
                                                 :from from
                                                 :sender sender
                                                 :avustushaku-id avustushaku-id
                                                 :hakemus-id hakemus-id
                                                 :muutoshakemus-id muutoshakemus-id))
              (catch Exception e
                (log/warn e "Failed to send email:" email-id))))
        email-id)
      (throw (ex-info "Email not valid" (s/explain-data :email/message email))))))

(defn get-emails-saved-today [email-type]
  (query "SELECT avustushaku_id, hakemus_id, to_address AS to
          FROM virkailija.email
          WHERE email_type = ?::virkailija.email_type
            AND created_at >= current_date"
         [(name email-type)]))
