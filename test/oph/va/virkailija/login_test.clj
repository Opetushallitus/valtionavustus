(ns oph.va.virkailija.login-test
  (:require [clojure.test :refer [are deftest]]
            [oph.va.virkailija.routes :refer [all-routes]]))

(defn- page-after-login [return-to]
  (-> (all-routes {:request-method :get
                   :uri "/login/start"
                   :query-params {"return-to" return-to}})
      (get-in [:session :original-url])))

(deftest login-returns-only-to-pages-on-this-site
  (are [return-to page] (= page (page-after-login return-to))
    "/haku/?search=avustus"  "/haku/?search=avustus"
    "https://example.com/"   "/"
    "//example.com/"         "/"
    "/\\example.com/"        "/"
    "/\t/example.com/"       "/"
    "/haku/\r\nSet-Cookie: a" "/"))
