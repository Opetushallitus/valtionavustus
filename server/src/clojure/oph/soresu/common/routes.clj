(ns oph.soresu.common.routes
  (:require [ring.util.http-response :refer :all]
            [oph.common.logging :as logging]
            [ring.util.response :as resp]
            [schema.utils :as schema]
            [compojure.api.exception :as compojure-ex]
            [clojure.tools.logging :as log]))

(defn return-from-classpath [filename-under-public contenttype]
  (-> (resp/resource-response filename-under-public {:root "public"})
      (content-type contenttype)))

;; Without Last-Modified the browser never gets a 304, which after a rollback would keep a page
;; that points to bundles the running version doesn't have.
(defn return-html [filename]
  (-> (return-from-classpath filename "text/html")
      (charset "utf-8")
      (update :headers dissoc "Last-Modified")))

(defn stringify-error [^Exception ex data]
  (cond
    (schema/error? data)
    (compojure-ex/stringify-error (schema/error-val data))
    (some? (.getCause ex))
    (str (.getCause ex))
    :else
    (compojure-ex/stringify-error data)))

(defn exception-handler [^Exception ex data request]
  (log/error (logging/exception-for-log ex) "Unknown 500 Internal Server Error" (logging/request-summary request))
  (internal-server-error {:type "unknown-exception"
                          :class (.getName (.getClass ex))}))

(defn compojure-error-handler [^Exception ex data request]
  (let [error-type (:type data)
        error-str  (stringify-error ex data)
        error-desc (str error-type " " (logging/request-summary request))
        logged-ex (logging/exception-for-log ex)]
    (if (some #{error-type} [::compojure-ex/request-parsing ::compojure-ex/request-validation])
      (do
        (log/warn logged-ex "400 Bad Request" error-desc)
        (bad-request {:errors error-str}))
      (do
        (log/error logged-ex "500 Internal Server Error" error-desc)
        (internal-server-error {:errors error-str})))))
