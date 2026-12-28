(ns oph.va.virkailija.kayttooikeus-service
  (:require [cheshire.core :as cheshire]
            [clojure.tools.logging :as log]
            [oph.common.caller-id :as caller-id]
            [oph.common.string :as common-string]
            [oph.soresu.common.config :refer [config]]
            [oph.va.virkailija.cas :refer [get-st get-tgt]]
            [org.httpkit.client :as hk-client]))

(def ^:private va-service-name
  (when-not *compile-files*
    (get-in config [:kayttooikeus-service :va-service-name])))

(def ^:private kayttooikeus-to-va-privileges
  (when-not *compile-files*
    (let [admin-privilege-name (get-in config [:kayttooikeus-service :admin-privilege-name])
          user-privilege-name  (get-in config [:kayttooikeus-service :user-privilege-name])]
      {admin-privilege-name "va-admin"
       user-privilege-name  "va-user"})))

(def service-base-url
  (when-not *compile-files*
    (str (get-in config [:opintopolku :url]) "/kayttooikeus-service")))

(defn- get-person-details [criteria]
  (let [tgt (get-tgt)
        st (get-st tgt service-base-url)
        res @(hk-client/get (str service-base-url "/kayttooikeus/kayttaja")
                            {:query-params (assoc criteria :ticket st)
                             :headers {"caller-id" caller-id/caller-id}})]
    (cheshire/parse-string (:body res) true)))

(defn- single-person [matches]
  (let [num-matches (count matches)]
    (cond
      (= num-matches 1)
      (first matches)

      (= num-matches 0)
      (do
        (log/warn "No matching person in kayttooikeus-service")
        nil)

      (> num-matches 1)
      (do
        (log/errorf "Expected one person from kayttooikeus-service, got %d" num-matches)
        nil))))

(defn- parse-person-oid [person]
  (common-string/trimmed-or-nil (:oidHenkilo person)))

(defn- parse-va-privilege [privilege]
  (when (= (:palvelu privilege) va-service-name)
    (get kayttooikeus-to-va-privileges (:oikeus privilege))))

(defn- parse-va-privileges [person]
  (->> :organisaatiot
       person
       (mapcat :kayttooikeudet)
       (keep parse-va-privilege)
       seq))

(defn- parse-person-privileges [person {:keys [username person-oid]}]
  (let [oid (parse-person-oid person)
        login (or username (common-string/trimmed-or-nil (:username person)))
        privileges (parse-va-privileges person)]
    (cond
      (or (nil? oid) (and person-oid (not= person-oid oid)))
      (do (log/error "Missing or unexpected person OID from kayttooikeus-service") nil)

      (nil? login)
      (do (log/warn "Missing username from kayttooikeus-service") nil)

      (nil? privileges)
      (do (log/warn "Person in kayttooikeus-service is not VA admin or user") nil)

      :else
      {:person-oid oid :username login :privileges privileges})))

(defn get-va-person-privileges [{:keys [username person-oid] :as criteria}]
  (when-let [params (cond
                      (common-string/trimmed-or-nil person-oid) {:oidHenkilo person-oid}
                      (common-string/trimmed-or-nil username) {:username username})]
    (when-let [person (single-person (get-person-details params))]
      (parse-person-privileges person criteria))))

(defn parse-va-people-privileges-from-response [found]
  (reduce (fn [acc person]
            (if-let [oid (parse-person-oid person)]
              (if-let [privileges (parse-va-privileges person)]
                (assoc acc oid {:privileges privileges})
                acc)
              acc))
          {}
          found))

(defn get-va-people-privileges []
  (let [tgt (get-tgt)
        st (get-st tgt service-base-url)
        res @(hk-client/get (str service-base-url
                                 "/kayttooikeus/kayttaja") {:query-params {:palvelu "VALTIONAVUSTUS"
                                                                           :ticket st}
                                                            :headers {"caller-id" caller-id/caller-id}})
        found (cheshire/parse-string (:body res) true)]

    (parse-va-people-privileges-from-response found)))
