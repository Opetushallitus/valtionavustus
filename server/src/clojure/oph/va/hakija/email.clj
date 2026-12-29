(ns oph.va.hakija.email
  (:require [clojure.tools.logging :as log]
            [clostache.parser :refer [render]]
            [oph.common.datetime :as datetime]
            [oph.common.email :as email]
            [oph.common.email-utils :as email-utils]
            [oph.soresu.common.config :refer [config]]
            [oph.va.hakija.db :as va-db]
            [oph.va.virkailija.email :refer [email-signature-block]]))

(def mail-titles
  {:new-hakemus {:fi "Linkki organisaationne avustushakemukseen"
                 :sv "Länk till er organisations ansökan om understöd"}
   :new-jotpa-hakemus {:fi "Linkki organisaationne avustushakemukseen"
                       :sv "Länk till er organisations ansökan om understöd"}
   :hakemus-submitted {:fi "Automaattinen viesti: organisaationne avustushakemus on kirjattu vastaanotetuksi"
                       :sv "Automatiskt meddelande: er organisations ansökan om understöd har mottagits"}
   :hakemus-submitted-after-change-request {:fi "Automaattinen viesti: organisaationne avustushakemusta on täydennetty"
                                            :sv "Automatiskt meddelande: er ansökan om understöd har kompletterats"}
   :hakemus-change-request-responded {:fi "Automaattinen viesti: avustushakemusta on täydennetty"}
   :loppuselvitys-change-request-responded {:fi "Automaattinen viesti: avustushakemuksen loppuselvitystä on täydennetty"}
   :loppuselvitys-change-request-response-received {:fi "Organisaationne loppuselvitystä on täydennetty:"
                                                    :sv "Slutredovisningen för er organisation är kompletterad:"}
   :valiselvitys-submitted-notification {:fi "Väliselvityksenne on vastaanotettu"
                                         :sv "Er mellanredovisning har emottagits"}
   :loppuselvitys-submitted-notification {:fi "Loppuselvityksenne on vastaanotettu"
                                          :sv "Er slutredovisning har emottagits"}
   :notify-valmistelija-of-new-muutoshakemus {:fi "Automaattinen viesti: saapunut muutoshakemus"}
   :application-refused-presenter
   {:fi "Automaattinen viesti: Avustuksen saajan ilmoitus"}
   :application-refused {:fi "Ilmoitus avustuksenne vastaanottamatta jättämisestä on lähetetty"
                         :sv "Er anmälan om att ni inte tar emot understödet har lämnats in till"}
   :yhteishanke-hakemus-submitted {:fi "Automaattinen viesti: Yhteishankkeen avustushakemus %s on kirjattu vastaanotetuksi"
                                   :sv "Automatiskt meddelande: Samprojektets ansökan om statsunderstöd %s har registrerats som mottagen"}
   :yhteishanke-valiselvitys-submitted {:fi "Automaattinen viesti: Yhteishankkeen %s väliselvitys on vastaanotettu"
                                        :sv "Automatiskt meddelande: Samprojektets mellanredovisning %s  har tagits emot"}
   :yhteishanke-loppuselvitys-submitted {:fi "Automaattinen viesti: Yhteishankkeen %s loppuselvitys on vastaanotettu"
                                         :sv "Automatiskt meddelande: Samprojektets slutredovisning %s har tagits emot"}})

(def mail-templates
  {:new-hakemus {:fi (email/load-template "email-templates/new-hakemus.plain.fi")
                 :sv (email/load-template "email-templates/new-hakemus.plain.sv")}
   :new-jotpa-hakemus {:fi (email/load-template "email-templates/new-jotpa-hakemus.plain.fi")
                       :sv (email/load-template "email-templates/new-jotpa-hakemus.plain.sv")}
   :hakemus-submitted {:fi (email/load-template "email-templates/hakemus-submitted.plain.fi")
                       :sv (email/load-template "email-templates/hakemus-submitted.plain.sv")}
   :hakemus-change-request-responded {:fi (email/load-template "email-templates/hakemus-change-request-responded.plain.fi")}
   :loppuselvitys-change-request-responded {:fi (email/load-template "email-templates/loppuselvitys-change-request-responded.plain.fi")}
   :loppuselvitys-change-request-response-received {:fi (email/load-template "email-templates/loppuselvitys-change-request-received.plain.fi")
                                                    :sv (email/load-template "email-templates/loppuselvitys-change-request-received.plain.sv")}
   :valiselvitys-submitted-notification {:fi (email/load-template "email-templates/valiselvitys-submitted-notification.plain.fi")
                                         :sv (email/load-template "email-templates/valiselvitys-submitted-notification.plain.sv")}
   :loppuselvitys-submitted-notification {:fi (email/load-template "email-templates/loppuselvitys-submitted-notification.plain.fi")
                                          :sv (email/load-template "email-templates/loppuselvitys-submitted-notification.plain.sv")}
   :notify-valmistelija-of-new-muutoshakemus {:fi (email/load-template "email-templates/notify-valmistelija-of-new-muutoshakemus.plain.fi")}
   :application-refused-presenter
   {:fi (email/load-template
         "email-templates/application-refused-presenter.plain.fi")}
   :application-refused {:fi (email/load-template
                              "email-templates/application-refused.plain.fi")
                         :sv (email/load-template
                              "email-templates/application-refused.plain.sv")}
   :yhteishanke-hakemus-submitted {:fi (email/load-template "email-templates/yhteishanke-hakemus-submitted.plain.fi")
                                   :sv (email/load-template "email-templates/yhteishanke-hakemus-submitted.plain.sv")}
   :yhteishanke-valiselvitys-submitted {:fi (email/load-template "email-templates/yhteishanke-valiselvitys-submitted.plain.fi")
                                        :sv (email/load-template "email-templates/yhteishanke-valiselvitys-submitted.plain.sv")}
   :yhteishanke-loppuselvitys-submitted {:fi (email/load-template "email-templates/yhteishanke-loppuselvitys-submitted.plain.fi")
                                         :sv (email/load-template "email-templates/yhteishanke-loppuselvitys-submitted.plain.sv")}})

(defn generate-virkailija-url [avustushaku-id hakemus-db-id]
  (str (-> config :server :virkailija-url)
       "/avustushaku/"
       avustushaku-id
       "/hakemus/"
       hakemus-db-id
       "/"))

(defn send-selvitys-submitted-message! [avustushaku-id selvitys-user-key selvitys-type lang hakemus-id hakemus-name register-number to is-jotpa]
  (log/info "Sending notification for a submitted selvitys of type " selvitys-type)
  (let [type (if (= selvitys-type "loppuselvitys")
               :loppuselvitys-submitted-notification
               :valiselvitys-submitted-notification)
        subject (get-in mail-titles [type lang])
        template (get-in mail-templates [type lang])
        preview-url (email-utils/generate-selvitys-esikatselu-url avustushaku-id lang selvitys-user-key selvitys-type)
        msg {:hakemus-name hakemus-name
             :preview-url preview-url
             :register-number register-number
             :is-jotpa-hakemus is-jotpa}
        email-signature (email-signature-block lang)
        body (render template msg email-signature)]
    (email/try-send-email!
     (email/message lang type to subject body)
     {:hakemus-id     hakemus-id
      :avustushaku-id avustushaku-id
      :from           (if is-jotpa (-> email/smtp-config :jotpa-from :fi) (-> email/smtp-config :from lang))})))

(defn send-new-jotpa-hakemus-message! [lang to avustushaku-id avustushaku user-key start-date end-date business-id]
  (let [url (email-utils/generate-url avustushaku-id lang user-key)
        template (get-in mail-templates [:new-jotpa-hakemus lang])
        msg {:avustushaku avustushaku
             :is-jotpa-hakemus true
             :start-date (datetime/date-string start-date)
             :start-time (datetime/time-string start-date)
             :end-date (datetime/date-string end-date)
             :end-time (datetime/time-string end-date)
             :url url}
        body (render template msg (email-signature-block lang))]
    (log/info "Url would be: " url)
    (email/try-send-email!
     (email/message lang :new-hakemus to (get-in mail-titles [:new-jotpa-hakemus lang]) body)
     {:avustushaku-id avustushaku-id
      :from (-> email/smtp-config :jotpa-from :fi)
      :business-id business-id})))

(defn send-new-hakemus-message! [lang to avustushaku-id avustushaku user-key start-date end-date business-id]
  (let [url (email-utils/generate-url avustushaku-id lang user-key)
        template (get-in mail-templates [:new-hakemus lang])
        msg {:avustushaku avustushaku
             :is-jotpa-hakemus false
             :start-date (datetime/date-string start-date)
             :start-time (datetime/time-string start-date)
             :end-date (datetime/date-string end-date)
             :end-time (datetime/time-string end-date)
             :url url}
        body (render template msg (email-signature-block lang))]
    (log/info "Url would be: " url)
    (email/try-send-email!
     (email/message lang :new-hakemus to (get-in mail-titles [:new-hakemus lang]) body)
     {:avustushaku-id avustushaku-id
      :business-id business-id})))

(defn send-refused-message! [lang recipients grant-name avustushaku-id hakemus-id is-jotpa-hakemus business-id]
  (let [template (get-in mail-templates [:application-refused lang])
        body (render template
                     {:grant-name grant-name
                      :is-jotpa-hakemus is-jotpa-hakemus}
                     (email-signature-block lang))]
    (email/try-send-email!
     (email/message lang :application-refused recipients (get-in mail-titles [:application-refused lang]) body)
     {:avustushaku-id avustushaku-id
      :hakemus-id hakemus-id
      :from (if is-jotpa-hakemus (-> email/smtp-config :jotpa-from :fi) (-> email/smtp-config :from lang))
      :business-id business-id})))

(defn send-refused-message-to-presenter! [recipients grant application-id]
  (let [lang :fi
        url (generate-virkailija-url (:id grant) application-id)
        template (get-in mail-templates [:application-refused-presenter lang])
        body (render template {:grant-name (get-in grant [:content :name lang])
                               :url url})]
    (email/try-send-email!
     (email/message lang :application-refused-presenter recipients (get-in mail-titles [:application-refused-presenter lang]) body)
     {:avustushaku-id (:id grant)
      :hakemus-id application-id})))

(defn notify-valmistelija-of-new-muutoshakemus [to avustushaku-id register-number hanke hakemus-id]
  (let [lang :fi
        url (generate-virkailija-url avustushaku-id hakemus-id)
        template (get-in mail-templates [:notify-valmistelija-of-new-muutoshakemus lang])
        body (render template {:hanke hanke
                               :register-number register-number
                               :url url})]
    (log/info "Notifying valmistelija of new muutoshakemus: " url)
    (email/try-send-email!
     (email/message lang :notify-valmistelija-of-new-muutoshakemus to (get-in mail-titles [:notify-valmistelija-of-new-muutoshakemus lang]) body)
     {:avustushaku-id avustushaku-id
      :hakemus-id hakemus-id})))

(defn send-change-request-responded-message-to-virkailija! [to avustushaku-id avustushaku-name-fi hakemus-db-id]
  (let [lang :fi
        url (generate-virkailija-url avustushaku-id hakemus-db-id)
        template (get-in mail-templates [:hakemus-change-request-responded lang])
        body (render template {:avustushaku avustushaku-name-fi
                               :url url})]
    (log/info "Url would be: " url)
    (email/try-send-email!
     (email/message lang :hakemus-change-request-responded to (get-in mail-titles [:hakemus-change-request-responded lang]) body)
     {:avustushaku-id avustushaku-id
      :hakemus-id hakemus-db-id})))

(defn send-loppuselvitys-change-request-responded-message-to-virkailija! [to avustushaku-id avustushaku-name-fi parent-hakemus-id]
  (let [lang :fi
        url (str (generate-virkailija-url avustushaku-id parent-hakemus-id) "loppuselvitys/")
        template (get-in mail-templates [:loppuselvitys-change-request-responded lang])
        body (render template {:avustushaku avustushaku-name-fi
                               :url url})]
    (log/info "Url would be: " url)
    (email/try-send-email!
     (email/message lang :loppuselvitys-change-request-responded to (get-in mail-titles [:loppuselvitys-change-request-responded lang]) body)
     {:avustushaku-id avustushaku-id
      :hakemus-id parent-hakemus-id})))

(defn send-loppuselvitys-change-request-received-message-to-hakija! [to avustushaku-id parent-hakemus-id lang register-number project-name email-of-virkailija virkailija-first-name virkailija-last-name is-jotpa-hakemus?]
  (let [type :loppuselvitys-change-request-response-received
        subject (format "%s %s %s" (get-in mail-titles [type lang]) register-number project-name)
        template (get-in mail-templates [type lang])
        msg {:is-jotpa-hakemus is-jotpa-hakemus?
             :project-name project-name
             :register-number register-number
             :email-of-virkailija email-of-virkailija
             :virkailija-first-name virkailija-first-name
             :virkailija-last-name virkailija-last-name}
        body (render template msg (email-signature-block lang))]
    (email/try-send-email!
     (email/message lang type to subject body)
     {:avustushaku-id avustushaku-id
      :hakemus-id parent-hakemus-id
      :from (if is-jotpa-hakemus? (-> email/smtp-config :jotpa-from :fi) (-> email/smtp-config :from lang))})))

(defn send-hakemus-submitted-message! [is-change-request-response? is-jotpa-avustushaku? lang to avustushaku-id avustushaku user-key start-date end-date hakemus-id business-id]
  (let [url (email-utils/generate-esikatselu-url avustushaku-id lang user-key)
        subject (get-in mail-titles [(if is-change-request-response? :hakemus-submitted-after-change-request :hakemus-submitted) lang])
        template (get-in mail-templates [:hakemus-submitted lang])
        msg {:avustushaku avustushaku
             :is-jotpa-hakemus is-jotpa-avustushaku?
             :start-date (datetime/date-string start-date)
             :start-time (datetime/time-string start-date)
             :end-date (datetime/date-string end-date)
             :end-time (datetime/time-string end-date)
             :url url}
        body (render template msg (email-signature-block lang))]
    (log/info "Urls would be: " url)
    (email/try-send-email!
     (email/message lang :hakemus-submitted to subject body)
     {:avustushaku-id avustushaku-id
      :hakemus-id hakemus-id
      :from (if is-jotpa-avustushaku? (-> email/smtp-config :jotpa-from :fi) (-> email/smtp-config :from lang))
      :business-id business-id})))

(defn send-yhteishanke-hakemus-submitted! [lang avustushaku-id avustushaku user-key start-date end-date hakemus]
  (let [emails (va-db/get-yhteishanke-organization-emails hakemus)]
    (when (not-empty emails)
      (log/info "Sending yhteishanke hakemus submitted email to" emails "for hakemus" (:id hakemus))
      (let [start-date-string (datetime/date-string start-date)
            start-time-string (datetime/time-string start-date)
            end-date-string (datetime/date-string end-date)
            end-time-string (datetime/time-string end-date)
            url (email-utils/generate-esikatselu-url avustushaku-id lang user-key)
            avustushaku-name (get-in avustushaku [:content :name lang])
            subject (format (get-in mail-titles [:yhteishanke-hakemus-submitted lang]) avustushaku-name)
            template (get-in mail-templates [:yhteishanke-hakemus-submitted lang])
            signature (email-signature-block lang)
            msg {:avustushaku-name avustushaku-name
                 :start-date start-date-string
                 :start-time start-time-string
                 :end-date end-date-string
                 :end-time end-time-string
                 :url url}
            body (render template msg signature)]
        (doseq [recipient emails]
          (email/try-send-email!
           (email/message lang :yhteishanke-hakemus-submitted [recipient] subject body)
           {:hakemus-id     (:id hakemus)
            :avustushaku-id avustushaku-id}))))))

(defn send-yhteishanke-selvitys-submitted! [avustushaku-id avustushaku selvitys-user-key selvitys-type lang hakemus hakemus-name register-number]
  (let [emails (va-db/get-yhteishanke-organization-emails hakemus)]
    (when (not-empty emails)
      (log/info "Sending yhteishanke selvitys submitted email to" emails "for hakemus" (:id hakemus))
      (let [type (if (= selvitys-type "loppuselvitys")
                   :yhteishanke-loppuselvitys-submitted
                   :yhteishanke-valiselvitys-submitted)
            avustushaku-name (get-in avustushaku [:content :name lang])
            subject (format (get-in mail-titles [type lang]) register-number)
            template (get-in mail-templates [type lang])
            preview-url (email-utils/generate-selvitys-esikatselu-url avustushaku-id lang selvitys-user-key selvitys-type)
            signature (email-signature-block lang)
            msg {:avustushaku-name avustushaku-name
                 :project-name hakemus-name
                 :preview-url preview-url
                 :register-number register-number}
            body (render template msg signature)]
        (doseq [recipient emails]
          (email/try-send-email!
           (email/message lang type [recipient] subject body)
           {:hakemus-id     (:id hakemus)
            :avustushaku-id avustushaku-id}))))))
