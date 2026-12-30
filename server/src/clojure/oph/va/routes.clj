(ns oph.va.routes
  (:require [oph.soresu.common.routes :refer :all]
            [ring.util.http-response :refer :all]
            [compojure.core :as compojure]
            [compojure.api.sweet :as compojure-api]
            [clj-time.core :as t]
            [oph.common.datetime :as datetime]
            [oph.common.logging :as logging]
            [oph.va.environment :as environment]
            [oph.va.schema :refer :all]
            [schema.core :as s]
            [clojure.tools.logging :as log]))

(defn get-translations []
  (return-from-classpath "translations.json" "application/json; charset=utf-8"))

(compojure-api/defroutes config-routes
  (compojure-api/GET "/environment" []
    :return Environment
    (ok (environment/get-content)))

  (compojure-api/GET "/translations.json" []
    :summary "Translated messages (localization)"
    (get-translations))

  (compojure-api/GET "/version.txt" []
    :summary "Application version"
    (return-from-classpath "version.json" "text/plain; charset=utf-8"))

  (compojure-api/POST "/errorlogger" []
    :body [stacktrace (compojure-api/describe s/Any "JavaScript stack trace")]
    :return nil
    :summary "Sends client errors to serverside"
    (log/error (logging/redact-credentials stacktrace))
    (ok)))

(defmulti avustushaku-phase (fn [avustushaku] [(:status avustushaku)
                                               (t/after? (datetime/now) (datetime/parse (:start (:duration (:content avustushaku)))))
                                               (t/before? (datetime/now) (datetime/parse (:end (:duration (:content avustushaku)))))]))

(defmethod avustushaku-phase ["published" true true]  [_] "current")
(defmethod avustushaku-phase ["published" true false] [_] "ended")
(defmethod avustushaku-phase ["published" false true] [_] "upcoming")
(defmethod avustushaku-phase ["resolved" true false] [_] "ended")
(defmethod avustushaku-phase :default  [_] "unpublished")

(defn avustushaku-response-content [avustushaku]
  {:id          (:id avustushaku)
   :status      (:status avustushaku)
   :register-number (:register_number avustushaku)
   :hallinnoiavustuksia-register-number (:hallinnoiavustuksia_register_number avustushaku)
   :haku-type   (:haku_type avustushaku)
   :is_academysize (:is_academysize avustushaku)
   :phase       (avustushaku-phase avustushaku)
   :content     (:content avustushaku)
   :decision    (:decision avustushaku)
   :hankkeen-alkamispaiva (:hankkeen_alkamispaiva avustushaku)
   :hankkeen-paattymispaiva (:hankkeen_paattymispaiva avustushaku)
   :valiselvitysdate (:valiselvitysdate avustushaku)
   :loppuselvitysdate (:loppuselvitysdate avustushaku)
   :form        (:form avustushaku)
   :form_loppuselvitys        (:form_loppuselvitys avustushaku)
   :form_valiselvitys         (:form_valiselvitys avustushaku)
   :operational-unit-id (:operational_unit_id avustushaku)
   :operational-unit-code (:operational_unit_code avustushaku)
   :muutoshakukelpoinen (:muutoshakukelpoinen avustushaku)
   :arvioitu_maksupaiva (:arvioitu_maksupaiva avustushaku)
   :allow_visibility_in_external_system (:allow_visibility_in_external_system avustushaku)
   :loppuselvitys-otantatarkastus-enabled (:loppuselvitys_otantatarkastus_enabled avustushaku)})
