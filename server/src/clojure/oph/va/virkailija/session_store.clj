(ns oph.va.virkailija.session-store
  (:require [buddy.core.hash :as hash]
            [clojure.string :as string]
            [oph.soresu.common.config :refer [config]]
            [oph.soresu.common.db :as db]
            [oph.va.virkailija.va-users :as va-users]))

;; Only the ticket hash and absolute expiry belong in the database and its backups.
(defn- insert-session! [cas-ticket]
  (-> (db/query "INSERT INTO virkailija.session (cas_ticket_hash, timeout_at)
                 VALUES (?, now() + ? * interval '1 second')
                 RETURNING timeout_at"
                [(hash/sha256 cas-ticket) (get-in config [:server :session-timeout-in-s])])
      first :timeout-at))

(defn- active-session-timeout [cas-ticket]
  (-> (db/query "SELECT timeout_at FROM virkailija.session
                 WHERE cas_ticket_hash = ? AND timeout_at > now()"
                [(hash/sha256 cas-ticket)])
      first :timeout-at))

(def ^:private identity-cache (atom {}))

(defn- load-identity [cas-ticket person-oid]
  (try
    (or (va-users/get-va-user {:person-oid person-oid})
        (do (swap! identity-cache dissoc cas-ticket) nil))
    (catch Exception e
      (swap! identity-cache dissoc cas-ticket)
      (throw e))))

(defn- pending-entry [cas-ticket person-oid timeout-at]
  ;; Concurrent requests on a cold JVM share one lookup outside the atom update.
  (let [pending {:identity (delay (load-identity cas-ticket person-oid)) :timeout-at timeout-at}]
    (get (swap! identity-cache update cas-ticket #(or % pending)) cas-ticket)))

(defn- cached-identity [cas-ticket person-oid timeout-at]
  (let [entry (or (get @identity-cache cas-ticket)
                  (pending-entry cas-ticket person-oid timeout-at))
        identity (force (:identity entry))]
    (when (= person-oid (:person-oid identity))
      identity)))

(defn create-session! [cas-ticket identity]
  (let [timeout-at (insert-session! cas-ticket)]
    (swap! identity-cache assoc cas-ticket {:identity identity :timeout-at timeout-at})))

(defn get-identity [{:keys [cas-ticket person-oid]}]
  (when (and cas-ticket (not (string/blank? person-oid)))
    (if-let [timeout-at (active-session-timeout cas-ticket)]
      (cached-identity cas-ticket person-oid timeout-at)
      (do
        (swap! identity-cache dissoc cas-ticket)
        nil))))

(defn delete-session! [cas-ticket]
  (let [delete! #(db/execute! "DELETE FROM virkailija.session WHERE cas_ticket_hash = ?"
                              [(hash/sha256 cas-ticket)])]
    (try
      (delete!)
      (catch java.sql.SQLException e
        ;; Concurrent CAS and user logout can conflict at REPEATABLE READ.
        (if (= "40001" (.getSQLState e))
          (delete!)
          (throw e)))))
  (swap! identity-cache dissoc cas-ticket))

(defn remove-timed-out-sessions! []
  (let [now (System/currentTimeMillis)
        active? (fn [[_ entry]] (> (inst-ms (:timeout-at entry)) now))]
    (swap! identity-cache #(into {} (filter active?) %)))
  (db/execute! "DELETE FROM virkailija.session
                WHERE cas_ticket_hash IN (SELECT cas_ticket_hash FROM virkailija.session
                                          WHERE timeout_at <= now() FOR UPDATE SKIP LOCKED)" []))
