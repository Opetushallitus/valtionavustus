(ns oph.va.virkailija.handi-monitoring
  (:require [clojure.tools.logging :as log]
            [oph.soresu.common.db :as db]
            [oph.va.virkailija.scheduler :as scheduler])
  (:import [org.apache.logging.log4j CloseableThreadContext]))

(defn- oldest-unsent-maksatus []
  ;; V1_54 assigned batches to legacy payments even when sending had never started.
  (first
   (db/query
    "SELECT p.id, floor(extract(epoch FROM now() - p.created_at) / 60) AS minutes
       FROM virkailija.payments p
       JOIN virkailija.payment_batches b ON b.id = p.batch_id
      WHERE b.send_status IS NOT NULL
        AND p.version_closed IS NULL AND p.deleted IS NULL
        AND p.paymentstatus_id IN ('created', 'waiting')
      ORDER BY p.created_at LIMIT 1" [])))

(defn- oldest-sending-maksuera []
  (first
   (db/query
    "SELECT id, floor(extract(epoch FROM now() - send_progress_at) / 60) AS minutes
       FROM virkailija.payment_batches
      WHERE send_status = 'sending'
      ORDER BY send_progress_at LIMIT 1" [])))

(defn- report! []
  (try
    (let [maksatus (oldest-unsent-maksatus)
          maksuera (oldest-sending-maksuera)]
      (with-open [_ (CloseableThreadContext/putAll
                     {"oldestUnsentMaksatusMinutes" (str (or (:minutes maksatus) 0))
                      "oldestStalledMaksueraMinutes" (str (or (:minutes maksuera) 0))})]
        (log/info "Handi payment monitoring" {:maksatus (:id maksatus) :maksuera (:id maksuera)})))
    (catch Exception e
      (log/warn e "Could not check Handi payment progress"))))

(defonce ^:private monitor (atom nil))

(defn start! []
  (when-not @monitor
    (reset! monitor (scheduler/after 5 :minute report!))))

(defn stop! []
  (when-let [running @monitor]
    (scheduler/stop running)
    (reset! monitor nil)))
