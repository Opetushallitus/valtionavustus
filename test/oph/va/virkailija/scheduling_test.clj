(ns oph.va.virkailija.scheduling-test
  (:require [clojure.test :refer [deftest is testing use-fixtures]]
            [clojurewerkz.quartzite.jobs :as j :refer [defjob]]
            [clojurewerkz.quartzite.scheduler :as qs]
            [clojurewerkz.quartzite.triggers :as t]
            [oph.common.job-lock :refer [with-job-lock]]
            [oph.soresu.common.config :refer [config]]
            [oph.soresu.common.db :as db]
            [oph.va.virkailija.notification-scheduler :as notification-scheduler]
            [oph.va.virkailija.remote-file-service :refer [RemoteFileService]]
            [oph.va.virkailija.rondo-scheduling :as rondo-scheduling]
            [oph.va.virkailija.rondo-service :as rondo-service])
  (:import (org.quartz.impl.matchers GroupMatcher)))

(use-fixtures :once (fn [run-tests]
                      (try (run-tests)
                           (finally (db/close-datasource!)))))

(def wait-ms 10000)

(defn- unique-job-name []
  (str "test-" (random-uuid)))

(defn- runs? [job-name]
  (= :ran (with-job-lock job-name (constantly :ran))))

(def quartz-job-ran (promise))

(defjob LockedTestJob [_ctx]
  (with-job-lock (unique-job-name) #(deliver quartz-job-ran true)))

(deftest quartz-runs-a-locked-job-test
  (let [scheduler (qs/start (qs/initialize))]
    (try
      (qs/schedule scheduler
                   (j/build (j/of-type LockedTestJob)
                            (j/with-identity (j/key "jobs.test")))
                   (t/build (t/with-identity (t/key "triggers.test"))
                            (t/start-now)))
      (is (true? (deref quartz-job-ran wait-ms false)))
      (finally (qs/shutdown scheduler true)))))

(deftest only-one-instance-runs-a-job-at-a-time-test
  (let [job-name (unique-job-name)
        started (promise)
        finish (promise)
        first-run (future (with-job-lock job-name #(do (deliver started true)
                                                       (deref finish wait-ms :timeout))))]
    (try
      (is (true? (deref started wait-ms false)))
      (testing "the same job is skipped while it runs elsewhere"
        (is (not (runs? job-name))))
      (testing "another job is not blocked"
        (is (runs? (unique-job-name))))
      (finally (deliver finish :finished)))
    (is (= :finished (deref first-run wait-ms :timeout)))
    (testing "the job can run again after it has finished"
      (is (runs? job-name)))))

(deftest failed-job-releases-its-lock-test
  (let [job-name (unique-job-name)]
    (is (thrown-with-msg? Exception #"job failed"
                          (with-job-lock job-name #(throw (Exception. "job failed")))))
    (is (runs? job-name))))

(deftest handi-fetch-retry-test
  (let [calls (atom 0)
        fail-first-call #(when (= 1 (swap! calls inc))
                           (throw (Exception. "first call fails")))]
    (rondo-scheduling/retry-job fail-first-call 0)
    (is (= 2 @calls))))

;; Work left in another thread could go on after the job has returned and released its lock.
(deftest handi-fetch-runs-in-the-job-thread-test
  (let [fetch-thread (promise)
        service (reify RemoteFileService
                  (get-remote-file-list [_]
                    (deliver fetch-thread (Thread/currentThread))
                    []))]
    (with-redefs [rondo-service/create-service (constantly service)]
      (rondo-scheduling/processMaksupalaute))
    (is (= (Thread/currentThread) (deref fetch-thread wait-ms :timeout)))))

(deftest all-notification-jobs-are-scheduled-test
  (let [notifications (update-vals (:notifications config) #(assoc % :enabled? true))
        scheduler (qs/initialize)]
    (try
      ;; The scheduler is never started, so the jobs are registered but cannot run and send emails.
      (with-redefs [config (assoc config :notifications notifications)
                    qs/start identity]
        (notification-scheduler/start-notification-scheduler))
      (is (= (count notifications)
             (count (.getTriggerKeys scheduler (GroupMatcher/anyTriggerGroup)))))
      (finally (qs/shutdown scheduler)))))
