(def log4j-version "2.26.1")
(def jackson-version "2.23.1")
(def jackson-annotations-version "2.23")
(def http4s-version "0.16.6")
(def flyway-version "13.12.2")
(def bouncycastle-version "1.87")

(defproject oph-va/valtionavustus "0.1.0-SNAPSHOT"

  :description "OPH Valtionavustus, both services"

  :url "https://github.com/Opetushallitus/valtionavustus"

  :license {:name "EUPL licence"
            :url "http://opensource.org/licenses/EUPL-1.1"}
   :scm {:name "" }

  :exact-lein-version "2.11.2"

  :repositories [["public-github"  {:url "git://github.com"}]]

  :pedantic? :abort

  :plugins [[lein-environ "1.2.0"][dev.weavejester/lein-cljfmt "0.16.6" :exclusions [org.clojure/clojure org.clojure/spec.alpha org.clojure/core.specs.alpha]]]

  :managed-dependencies [

                         ;; [org.apache.commons/commons-email "1.6.0"] ->
                         ;; fixes CVE-2025-7962 while retaining the javax.mail API
                         [com.sun.mail/jakarta.mail "1.6.8"]

                         ;; [buddy/buddy-core "1.12.0-430"] ->
                         ;; fixes CVE-2025-8916 and CVE-2026-5588; keep aligned with bcprov
                         [org.bouncycastle/bcpkix-jdk18on ~bouncycastle-version]

                         ;; [metosin/compojure-api 1.1.14] -> [metosin/ring-swagger 1.1.0] -> [metosin/scjsv 0.6.2] ->
                         [com.github.java-json-tools/json-schema-validator "2.2.14"]
                         ;; ... -> [com.github.java-json-tools/json-schema-core "1.2.14"] ->
                         ;; fixes CVE-2025-66453 (DoS via toFixed())
                         [org.mozilla/rhino "1.9.3"]
                         ;; ... -> [com.github.java-json-tools/json-schema-validator "2.2.14"] ->
                         ;; fixes https://nvd.nist.gov/vuln/detail/cve-2020-8908
                         [com.google.guava/guava "33.8.0-android"]

                         ;; [org.postgresql/postgresql "42.7.15"] ->
                         ;; ... -> [com.google.guava/guava "33.8.0-android"] ->
                         [org.checkerframework/checker-qual "4.5.0"]

                         ;; ... -> [clout "2.2.1"] ->
                         [instaparse "1.5.2"]

                         ;; [clj-pdf "2.8.2"] ->
                         ;; [buddy/buddy-sign "3.6.1-359"] -> [buddy/buddy-core "1.12.0-430"] ->
                         [commons-codec "1.23.0"]

                         ;; [ring/ring-core "1.15.6"] -> [commons-io "2.22.0"]
                         ;; [org.apache.tika/tika-core "4.3.0"] -> [commons-io "2.22.0"]
                         [commons-io "2.22.0"]

                         ;; [clojurewerkz/quartzite "2.2.0"] ->
                         ;; fixes https://nvd.nist.gov/vuln/detail/cve-2019-13990,
                         ;; https://nvd.nist.gov/vuln/detail/CVE-2019-5427
                         [org.quartz-scheduler/quartz "2.5.2"]

                         ;; logging API
                         [org.slf4j/slf4j-api "2.0.20"]

                         ; dependencies under compojure-api -> explicitly updated for security patches
                         [ring-middleware-format "0.7.5"]
                         [clj-commons/clj-yaml "1.0.30"]
                         [org.yaml/snakeyaml "2.7"]

                         ;; [metosin/compojure-api "1.1.14"] ->
                         ;;   ... -> [com.fasterxml.jackson.core/jackson-databind ~jackson-version] ->
                         ;;             [com.fasterxml.jackson.core/jackson-annotations ~jackson-version]
                         [com.fasterxml.jackson.core/jackson-databind ~jackson-version]
                         [com.fasterxml.jackson.core/jackson-annotations ~jackson-annotations-version]


                         ;; [cheshire "6.2.1"] -> [com.fasterxml.jackson.core/jackson-core ~jackson-version]
                         [com.fasterxml.jackson.core/jackson-core ~jackson-version]
                         [com.fasterxml.jackson.dataformat/jackson-dataformat-cbor ~jackson-version]
                         [com.fasterxml.jackson.dataformat/jackson-dataformat-smile ~jackson-version]


                         ;; other
                         [metosin/ring-swagger-ui "5.36.0"]

                         [org.clojure/core.memoize "1.2.281"]]

  :dependencies [[org.clojure/clojure "1.12.8"]
                 [environ "1.2.0"]

                 ;; clojure libs
                 [org.clojure/core.async "1.9.865"]
                 [org.clojure/data.xml "0.0.8"]
                 [org.clojure/tools.trace "0.9.1"]
                 [org.clojure/tools.logging "1.3.2"]

                 ;; logging
                 [org.apache.logging.log4j/log4j-core ~log4j-version]
                 [org.apache.logging.log4j/log4j-slf4j2-impl ~log4j-version]
                 [org.apache.logging.log4j/log4j-layout-template-json ~log4j-version]

                 ;; http
                 [compojure "1.8.0"]
                 [http-kit "2.9.0"]
                 [metosin/compojure-api "1.1.14"]
                 [ring.middleware.conditional "0.2.0" :exclusions [ring]]
                 [radicalzephyr/ring.middleware.logger "0.6.0"]
                 [ring/ring-codec "1.3.0"]
                 [ring/ring-core "1.15.6"]
                 [ring/ring-devel "1.15.6"]
                 [ring/ring-defaults "0.7.1"]
                 [ring/ring-session-timeout "0.3.0"]
                 [ring/ring-ssl "0.4.0"]
                 [prismatic/schema "1.4.2"]
                 [org.apache.tika/tika-core "4.3.0"] ; attachment handling

                 ;; auth
                 [buddy/buddy-auth "3.0.323"]
                 [buddy/buddy-sign "3.6.1-359" :exclusions [org.bouncycastle/bcprov-jdk18on]]
                 [org.bouncycastle/bcprov-jdk18on ~bouncycastle-version] ;; CVE-2024-29857, CVE-2024-30171, CVE-2024-30172

                 ;; json
                 [cheshire "6.2.1"]
                 [org.clojure/data.json "2.5.2"]

                 ;; database
                 [hikari-cp "4.1.1"]
                 [org.flywaydb/flyway-core ~flyway-version]
                 [org.flywaydb/flyway-database-postgresql ~flyway-version]

                 [org.postgresql/postgresql "42.7.15"]
                 [org.clojure/java.jdbc "0.7.12"]

                 ;; emails
                 [org.apache.commons/commons-email "1.6.0"]

                 ;; täsmäytysraportti
                 [clj-pdf "2.8.2" :exclusions [org.apache.xmlgraphics/xmlgraphics-commons]]

                 ;; maksatuspalvelu
                 [org.clj-commons/clj-ssh "0.6.6"]

                 ;; miscellaneous
                 [clj-time "0.15.2"]
                 [joda-time "2.15.2"] ; also required by com.github.java-json-tools/json-schema-validator
                                      ; and clj-time
                 [de.ubercode.clostache/clostache "1.4.0"] ; email templates and some html templating somewhere

                 ;; excel spreadsheets
                 [dk.ative/docjure "1.23.0" :exclusions [org.apache.commons/commons-compress]]
                 [org.apache.commons/commons-compress "1.28.0"] ; Fix CVE-2024-25710, CVE-2024-26308


                 ;; job scheduling
                 [clojurewerkz/quartzite "2.2.0"]

                 ]

  :profiles {:dev {:dependencies [[nrepl "1.8.0"]
                                   [cider/cider-nrepl "0.65.1"]]}
             :uberjar {:aot [oph.va.hakija.main]
                        :main oph.va.hakija.main}
             :server-local {:env {:config "server/config/local.edn"
                                :configsecrets "../valtionavustus-secret/config/secret-dev.edn"
                                :configdefaults "server/config/defaults.edn"}}

             :server-test {:env {:config "server/config/docker-compose-test.edn"
                                 :configdefaults "server/config/defaults.edn"}}

             ;; CI fallback: route Maven Central requests through Google's
             ;; rate-limit-friendly mirror. Activated by Dockerfile.va-app
             ;; when direct central access fails (typically a 429).
             :central-mirror-google
             {:mirrors {"central" {:name "Google Maven Central mirror"
                                   :url "https://maven-central.storage-download.googleapis.com/maven2/"}}}}

  :aot [oph.va.jdbc.enums oph.va.hakija.db.migrations oph.va.virkailija.db.migrations clj-time.core]

  :source-paths ["server/src/clojure"]
  :resource-paths ["server/resources"]

  :uberjar-exclusions [#"^\." #"public/test"]

  ;; Both log4j-core and log4j-layout-template-json have a plugin list with this name. Without merging,
  ;; the uberjar loses JsonTemplateLayout: no JSON logs and no PagerDuty alerts.
  ;; The file is a category count followed by the categories.
  :uberjar-merge-with {#"Log4j2Plugins\.dat$"
                       [(fn [in]
                          (let [data (java.io.DataInputStream. in)]
                            [(.readInt data) (.readAllBytes data)]))
                        (fn [[count-a a] [count-b b]]
                          [(+ count-a count-b) (byte-array (concat a b))])
                        (fn [out [category-count categories]]
                          (doto (java.io.DataOutputStream. out)
                            (.writeInt category-count)
                            (.write categories)
                            (.flush)))]}

  :target-path "target/%s"

  :auto-clean true

  :jvm-opts ["-Xmx1500m" "-Djava.awt.headless=true" "-Dfile.encoding=UTF-8"]
)
