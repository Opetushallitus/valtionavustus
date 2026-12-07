(ns oph.va.hakija.db-test
  (:require [clojure.test :refer [deftest is testing]]
            [oph.va.hakija.db :as hakija-db]))

(defn- row [index name contactperson email role]
  (let [prefix (str "other-organizations.other-organizations-" index)]
    {:key (str "other-organizations-" index)
     :value (cond-> [{:key (str prefix ".name") :value name}
                     {:key (str prefix ".contactperson") :value contactperson}
                     {:key (str prefix ".email") :value email}]
              role (conj {:key (str prefix ".role") :value role}))}))

(defn- answers-with [& rows]
  {:value [{:key "other-organizations" :value (vec rows)}]})

(def answers
  (answers-with (row 1 "Eka Oy" "Eka Henkilö" "eka@eka.fi" "Ekan rooli")
                (row 2 "Toka Oy" "Toka Henkilö" "toka@toka.fi" "Tokan rooli")
                (row 3 "" "" "" "")))

(deftest extract-yhteishanke-organizations-test
  (testing "extracts role alongside the base fields and drops blank rows"
    (let [organizations (hakija-db/extract-yhteishanke-organizations answers)]
      (is (= 2 (count organizations)))
      (is (= {:organization-name "Eka Oy"
              :contact-person "Eka Henkilö"
              :email "eka@eka.fi"
              :role "Ekan rooli"}
             (first organizations)))))

  (testing "role is nil when the form has no role field"
    (let [organizations (hakija-db/extract-yhteishanke-organizations
                         (answers-with (row 1 "Eka Oy" "Eka Henkilö" "eka@eka.fi" nil)))]
      (is (nil? (:role (first organizations)))))))

(deftest answers-have-yhteishanke-role-test
  (is (true? (hakija-db/answers-have-yhteishanke-role? answers)))
  (is (false? (hakija-db/answers-have-yhteishanke-role?
               (answers-with (row 1 "Eka Oy" "Eka Henkilö" "eka@eka.fi" nil)))))
  (is (false? (hakija-db/answers-have-yhteishanke-role? {:value []}))))

(deftest merge-legacy-roles-test
  (let [legacy [{:organization-name "Eka Oy" :contact-person "Eka Henkilö" :email "eka@eka.fi" :role nil}
                {:organization-name "Toka Oy" :contact-person "Toka Henkilö" :email "toka@toka.fi" :role nil}]]
    (testing "fills nil roles from answers by organization name"
      (is (= ["Ekan rooli" "Tokan rooli"]
             (map :role (hakija-db/merge-legacy-roles legacy answers)))))

    (testing "an organization missing from the answers keeps a nil role"
      (let [answers (answers-with (row 1 "Toka Oy" "Toka Henkilö" "toka@toka.fi" "Tokan rooli"))]
        (is (= [nil "Tokan rooli"]
               (map :role (hakija-db/merge-legacy-roles legacy answers))))))

    (testing "an already stored role is left alone"
      (let [stored (assoc-in legacy [0 :role] "Oma rooli")]
        (is (= "Oma rooli" (:role (first (hakija-db/merge-legacy-roles stored answers)))))))

    (testing "nil answers leave organizations unchanged"
      (is (= legacy (hakija-db/merge-legacy-roles legacy nil))))))

(def ^:private merge-organisation-answers #'hakija-db/merge-organisation-answers)

(def organisation
  {:name "Akaan kaupunki"
   :email "kirjaamo@akaa.fi"
   :organisation-id "2050864-5"
   :postal-address "PL 34 37801 AKAA"
   :contact {:address "PL 34" :postal-number "37801" :city "AKAA"}})

(defn- form-with-fields [& field-ids]
  {:content [{:id "applicant-info"
              :fieldClass "wrapperElement"
              :fieldType "theme"
              :children [{:id "applicant-fieldset"
                          :fieldClass "wrapperElement"
                          :fieldType "fieldset"
                          :children (mapv (fn [id] {:id id :fieldClass "formField" :fieldType "textField"})
                                          field-ids)}]}]})

(defn- answer [answers key]
  (first (filter #(= key (:key %)) (:value answers))))

(deftest merge-organisation-answers-test
  (testing "fills the address fields the form has"
    (let [form (form-with-fields "official-address" "official-postcode" "official-district")
          merged (merge-organisation-answers {:value []} organisation nil form)]
      (is (= {:key "official-address" :value "PL 34" :fieldType "textField"}
             (answer merged "official-address")))
      (is (= "37801" (:value (answer merged "official-postcode"))))
      (is (= "AKAA" (:value (answer merged "official-district"))))))

  (testing "writes no answer for an address field the form does not have"
    (let [form (form-with-fields "official-address")
          merged (merge-organisation-answers {:value []} organisation nil form)]
      (is (= "PL 34" (:value (answer merged "official-address"))))
      (is (nil? (answer merged "official-postcode")))
      (is (nil? (answer merged "official-district")))))

  (testing "keeps an address the hakija has already given"
    (let [form (form-with-fields "official-address" "official-postcode")
          answers {:value [{:key "official-address" :value "Oma katu 1" :fieldType "textField"}]}
          merged (merge-organisation-answers answers organisation nil form)]
      (is (= "Oma katu 1" (:value (answer merged "official-address"))))
      (is (= "37801" (:value (answer merged "official-postcode"))))))

  (testing "writes no answer for address details the organisation lacks"
    (let [form (form-with-fields "official-address" "official-postcode" "official-district")
          without-address (assoc organisation :contact {:address nil :postal-number "" :city "AKAA"})
          merged (merge-organisation-answers {:value []} without-address nil form)]
      (is (nil? (answer merged "official-address")))
      (is (nil? (answer merged "official-postcode")))
      (is (= "AKAA" (:value (answer merged "official-district"))))
      (is (nil? (answer (merge-organisation-answers {:value []} (dissoc organisation :contact) nil form)
                        "official-address")))))

  (testing "fills only text fields"
    (let [form {:content [{:id "official-address" :fieldClass "formField" :fieldType "textArea"}
                          {:id "official-postcode" :fieldClass "formField" :fieldType "textField"}
                          {:id "official-district" :fieldClass "formField" :fieldType "dropdown"}]}
          merged (merge-organisation-answers {:value []} organisation nil form)]
      (is (= {:key "official-address" :value "PL 34" :fieldType "textArea"}
             (answer merged "official-address")))
      (is (= "37801" (:value (answer merged "official-postcode"))))
      (is (nil? (answer merged "official-district")))))

  (testing "still writes the locked organisation fields"
    (let [merged (merge-organisation-answers {:value []} organisation "kunta_kirkko" (form-with-fields))]
      (is (= "Akaan kaupunki" (:value (answer merged "organization"))))
      (is (= "PL 34 37801 AKAA" (:value (answer merged "organization-postal-address"))))
      (is (= "kunta_kirkko" (:value (answer merged "radioButton-0")))))))
