(ns oph.soresu.common.routes-test
  (:require [clojure.test :refer [deftest is testing]]
            [oph.common.server :as server]
            [oph.soresu.common.routes :as routes]
            [ring.middleware.not-modified :refer [wrap-not-modified]]))

(deftest returning-html
  (testing "a page is sent in full even if the browser already has a newer one"
    (let [handler  (-> (fn [_] (routes/return-html "robots.txt"))
                       server/wrap-cache-control
                       wrap-not-modified)
          response (handler {:request-method :get
                             :headers {"if-modified-since" "Thu, 31 Dec 2099 00:00:00 GMT"}})]
      (is (= 200 (:status response)))
      (is (= "text/html; charset=utf-8" (get-in response [:headers "Content-Type"])))
      (is (= "no-store, max-age=0" (get-in response [:headers "Cache-Control"]))))))
