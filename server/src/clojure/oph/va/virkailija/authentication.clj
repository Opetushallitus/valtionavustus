(ns oph.va.virkailija.authentication
  (:require [oph.soresu.common.config :refer [without-authentication?]]
            [oph.va.virkailija.cas :as cas]
            [oph.va.virkailija.va-users :as va-users]
            [oph.va.virkailija.fake-authentication :as fake-authentication]
            [oph.va.virkailija.session-store :as session-store]
            [oph.common.background-job-supervisor :as job-supervisor]
            [clojure.core.async :refer [>!! alts!! thread chan timeout]]
            [clojure.tools.logging :as log]))

(def ^:private session-timeout-chan (chan 1))

(defn- start-loop-remove-timed-out-sessions []
  (thread
    (loop []
      (let [[value _] (alts!! [session-timeout-chan (timeout 60000)])]
        (when (nil? value)
          (try
            (session-store/remove-timed-out-sessions!)
            (catch Exception e
              (log/error e "Failed to clean up expired sessions")))
          (recur))))))

(defn start-background-job-timeout-sessions []
  (job-supervisor/start-background-job :timeout-sessions
                                       start-loop-remove-timed-out-sessions
                                       #(>!! session-timeout-chan {:operation :stop})))

(defn stop-background-job-timeout-sessions []
  (job-supervisor/stop-background-job :timeout-sessions))

(defn- authenticate-and-authorize-va-user [cas-ticket virkailija-login-url]
  (when-let [username (cas/validate-service-ticket virkailija-login-url cas-ticket)]
    (va-users/get-va-user {:username username})))

(defn authenticate [cas-ticket virkailija-login-url]
  (when-let [identity (authenticate-and-authorize-va-user cas-ticket virkailija-login-url)]
    (session-store/create-session! cas-ticket identity)
    (log/info "Virkailija login successful")
    {:cas-ticket cas-ticket :person-oid (:person-oid identity)}))

(defn- get-identity [session]
  (if (without-authentication?)
    (fake-authentication/get-fake-identity session)
    (session-store/get-identity session)))

(defn get-request-identity [request]
  (force (::identity request)))

(defn- do-logout [cas-ticket initiator-info]
  (session-store/delete-session! cas-ticket)
  (log/info "Virkailija logout" initiator-info))

(defn cas-initiated-logout [logout-request]
  (let [cas-ticket (cas/parse-ticket logout-request)]
    (when cas-ticket
      (do-logout cas-ticket "CAS initiated"))))

(defn user-initiated-logout [cas-ticket]
  (do-logout cas-ticket "user initiated"))

(defn wrap-request-identity [handler]
  ;; Access rules and routes share one check. Public requests need no lookup.
  (fn [request]
    (handler (assoc request ::identity (delay (get-identity (:session request)))))))
