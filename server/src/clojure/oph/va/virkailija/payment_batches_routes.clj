(ns oph.va.virkailija.payment-batches-routes
  (:require [compojure.api.sweet :as compojure-api]
            [ring.util.http-response
             :refer [ok no-content conflict bad-request]]
            [oph.va.virkailija.payment-batches-data :as data]
            [oph.va.virkailija.schema :as schema]
            [oph.va.virkailija.authentication :as authentication])
  (:import (java.time LocalDate)))

(defn- find-payment-batches []
  (compojure-api/GET
    "/" []
    :query-params [date :- LocalDate grant-id :- Long]
    :return [schema/PaymentBatch]
    :summary "Find payment batches by date and grant id"
    (if-let [batches (data/find-batches grant-id)]
      (ok batches)
      (no-content))))

(defn- create-payment-batch []
  (compojure-api/POST
    "/" [:as request]
    :body [batch-values
           (compojure-api/describe schema/PaymentBatch
                                   "Create payment batch")]
    :return schema/PaymentBatch
    :summary "Create new payment batch"
    (if-let [batch (data/create-batch-unless-exists-today batch-values)]
      (ok batch)
      (conflict {:error "Payment batch already exists or another one is being created"}))))

(defn- update-payments []
  (compojure-api/PUT
    "/:id/payments/" [id :as request]
    :path-params [id :- Long]
    :body [data (compojure-api/describe schema/SimplePayment "Payment update values")]
    :summary "Update batch payments"
    (if (= (:paymentstatus-id data) "paid")
      (let [batch (data/get-batch id)]
        (data/set-payments-paid
         {:identity (authentication/get-request-identity request)
          :grant-id (:grant-id batch)})
        (ok ""))
      (bad-request "Only updating paymentstatus to paid is allowed"))))

(defn- get-documents []
  (compojure-api/GET
    "/:id/documents/" []
    :path-params [id :- Long]
    :return [schema/BatchDocument]
    :summary "Get payment batch documents"
    (ok (data/get-batch-documents id))))

(defn- create-document []
  (compojure-api/POST
    "/:id/documents/" []
    :path-params [id :- Long]
    :body [document
           (compojure-api/describe schema/NewBatchDocument
                                   "Payment batch document")]
    :return schema/BatchDocument
    :summary "Create new payment batch document"
    (if (some
         #(when (= (:phase %) (:phase document)) %)
         (data/get-batch-documents id))
      (conflict {:error "No multiple documents per phase is allowed"})
      (ok (data/create-batch-document id document)))))

(compojure-api/defroutes
  routes
  "payment batches routes"
  (find-payment-batches)
  (create-payment-batch)
  (update-payments)
  (get-documents)
  (create-document))
