(ns oph.va.virkailija.rondo-scheduling
  (:require [oph.va.virkailija.rondo-service :as rondo-service]
            [clojurewerkz.quartzite.scheduler :as qs]
            [clojurewerkz.quartzite.triggers :as t]
            [clojurewerkz.quartzite.jobs :refer [defjob] :as j]
            [clojurewerkz.quartzite.schedule.cron
             :refer [schedule cron-schedule]]
            [clojure.tools.logging :as log]
            [oph.common.job-lock :as job-lock :refer [run-scheduled-job]]
            [oph.va.virkailija.payments-data :as payments-data]
            [oph.va.virkailija.invoice :as invoice]
            [oph.soresu.common.config :refer [config]]
            [oph.va.virkailija.remote-file-service :refer [delete-remote-file! get-local-file get-remote-file get-remote-file-list report-exception]]))

(defn handle-payment-response-xml [xml-string]
  (payments-data/update-paymentstatus-by-response
   (invoice/read-xml-string xml-string)))

(defn put-maksupalaute-to-maksatuspalvelu [filename xml-string]
  (let [file (format "%s/%s" (rondo-service/get-local-file-path config) filename)
        rondo-service (rondo-service/create-service
                       (get-in config [:server :payment-service-sftp]))]

    (spit file xml-string)
    (rondo-service/put-maksupalaute-to-maksatuspalvelu file (:configuration rondo-service))))

(defn pop-remote-files [list-of-files remote-service]
  (log/info "Will fetch the following files from Rondo: " list-of-files)
  (doseq [filename list-of-files]
    (get-remote-file remote-service filename)
    (try
      (let [xml (slurp (get-local-file remote-service filename))]
        (log/info "Handling payment response XML: " xml)
        (handle-payment-response-xml xml))

      (delete-remote-file! remote-service filename)
      (clojure.java.io/delete-file (get-local-file remote-service filename))

      (catch clojure.lang.ExceptionInfo e
        (case (-> e ex-data :cause)
          "already-paid" (do
                           (log/info (format "Payment of response %s already paid. Ignoring and deleting remote file." filename))
                           (delete-remote-file! remote-service filename))
          "no-payment" (log/info (format "No corresponding payment found for response %s. Ignoring." filename))
          (report-exception remote-service (format "Error while processing file %s" filename) e)))
      (catch javax.xml.stream.XMLStreamException e
        (report-exception remote-service (format "Error while processing file %s" filename) e)))))

(defn processMaksupalaute []
  (log/info "Running scheduled fetch of payments now from rondo!")
  (let [remote-service (rondo-service/create-service
                        (get-in config [:server :payment-service-sftp]))]
    (pop-remote-files (get-remote-file-list remote-service) remote-service)))

(defn calculate-exponential-backoff [retries]
  (long (* 1000 (Math/pow 2 retries))))

(def max-retries 10)

(defn retry-job
  "Gives up after max-retries (about 17 minutes of waiting), so that a failing job does not hold
   its job lock forever. The next scheduled run tries again."
  [fn retries]
  (try
    (fn)
    (catch Exception e
      (if (>= retries max-retries)
        (do
          (log/warn e "Maksupalaute retrieval failed after" retries "retries")
          ::job-lock/failed)
        (let [delay-ms (calculate-exponential-backoff retries)]
          (log/info e "Job failed after" retries "retries. Retrying again in" (quot delay-ms 1000) "s")
          (Thread/sleep delay-ms)
          (retry-job fn (inc retries)))))))

(defn- fetch-maksupalaute! []
  (processMaksupalaute)
  (log/info "Maksupalaute retrieval succeeded"))

(defjob RondoJob [ctx]
  (run-scheduled-job ctx "HandiMaksupalaute" #(retry-job fetch-maksupalaute! 0)))

(defn schedule-fetch-from-rondo []
  (let [s (qs/start (qs/initialize))
        job (j/build
             (j/of-type RondoJob)
             (j/with-identity (j/key "jobs.RondoJob3")))
        trigger (t/build
                 (t/with-identity (t/key "triggers.Rondo"))
                 (t/start-now)
                 (t/with-schedule
                   (schedule
                    (cron-schedule
                     (:scheduling (:rondo-scheduler config))))))]
    (qs/schedule s job trigger)))
