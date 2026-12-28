(ns oph.va.virkailija.notification-scheduler
  (:require [clojurewerkz.quartzite.scheduler :as qs]
            [clojurewerkz.quartzite.triggers :as t]
            [clojurewerkz.quartzite.jobs :refer [defjob] :as j]
            [clojurewerkz.quartzite.schedule.cron :refer [schedule cron-schedule]]
            [clojure.tools.logging :as log]
            [oph.common.job-lock :refer [with-job-lock]]
            [oph.soresu.common.config :refer [config]]
            [oph.va.virkailija.virkailija-notifications :as notifications]))

(defjob LoppuselvitysAsiatarkastamattaNotification [_ctx]
  (with-job-lock "LoppuselvitysAsiatarkastamatta" notifications/send-loppuselvitys-asiatarkastamatta-notifications))

(defjob LoppuselvitysTaloustarkastamattaNotification [_ctx]
  (with-job-lock "LoppuselvitysTaloustarkastamatta" notifications/send-loppuselvitys-taloustarkastamatta-notifications))

(defjob ValiselvitysTarkastamattaNotification [_ctx]
  (with-job-lock "ValiselvitysTarkastamatta" notifications/send-valiselvitys-tarkastamatta-notifications))

(defjob LahetaValiselvityspyynnotNotification [_ctx]
  (with-job-lock "LahetaValiselvityspyynnot" notifications/send-laheta-valiselvityspyynnot-notifications))

(defjob LahetaLoppuselvityspyynnotNotification [_ctx]
  (with-job-lock "LahetaLoppuselvityspyynnot" notifications/send-laheta-loppuselvityspyynnot-notifications))

(defjob HakuaikaPaattymassaNotification [_ctx]
  (with-job-lock "HakuaikaPaattymassa" notifications/send-hakuaika-paattymassa-notifications))

(defjob HakuaikaPaattynytNotification [_ctx]
  (with-job-lock "HakuaikaPaattynyt" notifications/send-hakuaika-paattynyt-notifications))

(defjob LoppuselvitysPalauttamattaNotification [_ctx]
  (with-job-lock "LoppuselvitysPalauttamatta" notifications/send-loppuselvitys-palauttamatta-notifications))

(defjob ValiselvitysPalauttamattaNotification [_ctx]
  (with-job-lock "ValiselvitysPalauttamatta" notifications/send-valiselvitys-palauttamatta-notifications))

(defjob MuutoshakemuksiaKasittelemattaNotification [_ctx]
  (with-job-lock "MuutoshakemuksiaKasittelematta" notifications/send-muutoshakemuksia-kasittelematta-notifications))

(defjob KuukausittainenTasmaytysraportti [_ctx]
  (with-job-lock "KuukausittainenTasmaytysraportti" #(notifications/send-kuukausittainen-tasmaytysraportti {})))

(defn- get-notification-jobs []
  (filter :enabled?
          [{:enabled? (get-in config [:notifications :asiatarkastus :enabled?])
            :key "LoppuselvitysAsiatarkastamatta"
            :job LoppuselvitysAsiatarkastamattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :asiatarkastus :schedule])))}
           {:enabled? (get-in config [:notifications :taloustarkastus :enabled?])
            :key "LoppuselvitysTaloustarkastamatta"
            :job LoppuselvitysTaloustarkastamattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :taloustarkastus :schedule])))}
           {:enabled? (get-in config [:notifications :valiselvitys :enabled?])
            :key "ValiselvitysTarkastamatta"
            :job ValiselvitysTarkastamattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :valiselvitys :schedule])))}
           {:enabled? (get-in config [:notifications :laheta-valiselvityspyynnot :enabled?])
            :key "LahetaValiselvityspyynnot"
            :job LahetaValiselvityspyynnotNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :laheta-valiselvityspyynnot :schedule])))}
           {:enabled? (get-in config [:notifications :laheta-loppuselvityspyynnot :enabled?])
            :key "LahetaLoppuselvityspyynnot"
            :job LahetaLoppuselvityspyynnotNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :laheta-loppuselvityspyynnot :schedule])))}
           {:enabled? (get-in config [:notifications :hakuaika-paattymassa :enabled?])
            :key "HakuaikaPaattymassa"
            :job HakuaikaPaattymassaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :hakuaika-paattymassa :schedule])))}
           {:enabled? (get-in config [:notifications :hakuaika-paattynyt :enabled?])
            :key "HakuaikaPaattynyt"
            :job HakuaikaPaattynytNotification
            :schedule (schedule (cron-schedule (get-in config [:notifications :hakuaika-paattynyt :schedule])))}
           {:enabled? (get-in config [:notifications :loppuselvitys-palauttamatta :enabled?])
            :key "LoppuselvitysPalauttamatta"
            :job LoppuselvitysPalauttamattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :loppuselvitys-palauttamatta :schedule])))}
           {:enabled? (get-in config [:notifications :valiselvitys-palauttamatta :enabled?])
            :key "ValiselvitysPalauttamatta"
            :job ValiselvitysPalauttamattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :valiselvitys-palauttamatta :schedule])))}
           {:enabled? (get-in config [:notifications :muutoshakemuksia-kasittelematta :enabled?])
            :key "MuutoshakemuksiaKasittelematta"
            :job MuutoshakemuksiaKasittelemattaNotification
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :muutoshakemuksia-kasittelematta :schedule])))}
           {:enabled? (get-in config [:notifications :kuukausittainen-tasmaytysraportti :enabled?])
            :key "KuukausittainenTasmaytysraportti"
            :job KuukausittainenTasmaytysraportti
            :schedule (schedule
                       (cron-schedule
                        (get-in config [:notifications :kuukausittainen-tasmaytysraportti :schedule])))}]))

(defn- start-job [job]
  (log/info (str "Starting job with key: " (:key job)))
  (qs/schedule
   (qs/start (qs/initialize))
   (j/build
    (j/of-type (:job job))
    (j/with-identity (j/key (str "jobs." (:key job)))))
   (t/build
    (t/with-identity (t/key (str "triggers." (:key job))))
    (t/start-now)
    (t/with-schedule (:schedule job)))))

(defn start-notification-scheduler []
  (let [jobs (get-notification-jobs)]
    (doseq [job jobs] (start-job job))))

(defn- stop-job [job]
  (qs/delete-trigger (qs/start (qs/initialize)) (t/key (str "triggers." (:key job)))))

(defn stop-notification-scheduler []
  (let [jobs (get-notification-jobs)]
    (doseq [job jobs] (stop-job job))))
