(ns oph.common.logging
  (:require [clojure.string :as string]
            [clojure.walk :as walk])
  (:import (java.io PrintWriter StringWriter)))

(def ^:private credential-pattern
  #"(?ix)
    (?:\b|%[0-9a-f]{2}) (?:ST|TGT) (?:-|%2D)
    | \bset-cookie\b | :cookies?\b | \"cookies?\"
    | (?:\b|%[0-9a-f]{2}) (?:ticket|va) \s* (?:=|%3D)")

(defn redact-credentials [value]
  (let [text (str value)]
    (if (re-find credential-pattern text) "[REDACTED]" text)))

(defn config-for-log [config]
  (walk/postwalk (fn [value]
                   (if (map? value)
                     (dissoc value :password :cas-service-password :cookie-key :officer-edit-jwt-secret)
                     value))
                 config))

(defn request-summary [{:keys [request-method uri]}]
  (let [method (string/upper-case (name request-method))
        path (first (string/split uri #"\?" 2))]
    (redact-credentials (str method " " path))))

(defn exception-for-log [^Throwable exception]
  (let [trace (StringWriter.)]
    (.printStackTrace exception (PrintWriter. trace))
    (if (re-find credential-pattern (.getBuffer trace))
      (doto (Exception. (str (.getName (class exception)) " [REDACTED]"))
        (.setStackTrace (.getStackTrace exception)))
      exception)))
