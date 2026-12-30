(ns oph.common.server-test
  (:require [clojure.test :refer [deftest is testing]]
            [oph.common.server :as server])
  (:import (java.net ServerSocket URL)))

(defn- find-free-port []
  (with-open [socket (ServerSocket. 0)]
    (.getLocalPort socket)))

(deftest stopping-the-server
  (testing "a running request gets its response before on-shutdown closes what it uses"
    (let [port             (find-free-port)
          request-started  (promise)
          events           (atom [])
          stop-server      (server/start-server {:host                "localhost"
                                                 :port                port
                                                 :routes              (fn [_]
                                                                        (deliver request-started true)
                                                                        (Thread/sleep 1000)
                                                                        (swap! events conj :request-finished)
                                                                        {:status 200 :body "finished"})
                                                 :on-startup          (fn [])
                                                 :on-shutdown         #(swap! events conj :shutdown)
                                                 :threads             1
                                                 :attachment-max-size 1})
          response         (future (slurp (URL. (str "http://localhost:" port))))]
      (is (true? (deref request-started 5000 false)))
      (stop-server)
      (is (= "finished" (deref response 5000 :no-response)))
      (is (= [:request-finished :shutdown] @events)))))
