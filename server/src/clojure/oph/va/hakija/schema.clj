(ns oph.va.hakija.schema
  (:require [schema.core :as s]
            [oph.soresu.form.schema :refer :all]
            [oph.va.schema :refer :all]))

(s/defschema JatkoaikaHakemus
  "JatkoaikaHakemus contains fields for applying for deadline extension"
  {:haenKayttoajanPidennysta s/Bool
   :kayttoajanPidennysPerustelut s/Str
   :haettuKayttoajanPaattymispaiva java.time.LocalDate})

(s/defschema Sisaltomuutos
  "JatkoaikaHakemus contains fields for applying for deadline extension"
  {:haenSisaltomuutosta s/Bool
   :sisaltomuutosPerustelut s/Str})

(s/defschema ContactPersonDetails
  "ContactPersonDetails contains contact person details in normalized format"
  {:name s/Str
   :email s/Str
   :phone s/Str})

(s/defschema YhteishankkeenOsapuoli
  "YhteishankkeenOsapuoli contains editable contact details for one organization"
  {:organizationName s/Str
   :contactPerson s/Str
   :email s/Str
   (s/optional-key :role) (s/maybe s/Str)})

(s/defschema YhteishankeOrganization
  "YhteishankeOrganization is yhteishanke organization contact data in DB response format"
  {:organization-name (s/maybe s/Str)
   :contact-person (s/maybe s/Str)
   :email (s/maybe s/Str)
   (s/optional-key :role) (s/maybe s/Str)})

(s/defschema YhteishankeOrganizationsResponse
  "YhteishankeOrganizationsResponse returns yhteishanke organization metadata for muutoshakemus form"
  {:is-yhteishanke s/Bool
   :has-role s/Bool
   :organizations [YhteishankeOrganization]})

(s/defschema Yhteystiedot
  "Yhteystiedot contains the current contact person of a hakemus for the hakija"
  {:avustushaku {:name LocalizedString
                 :operational-unit-code (s/maybe s/Str)}
   :hakemus {:project-name (s/maybe s/Str)
             :register-number (s/maybe s/Str)}
   :contact (s/maybe {:name s/Str
                      :email (s/maybe s/Str)})})

(s/defschema TalousarvioMuutos
  "TalousarvioMuutos contains a list of menoluokka amounts"
  {s/Keyword s/Int})

(s/defschema MuutoshakemusRequest
  "MuutoshakemusRequest is the payload for applying for changes to application"
  {(s/optional-key :jatkoaika) JatkoaikaHakemus
   (s/optional-key :talousarvio) TalousarvioMuutos
   (s/optional-key :talousarvioPerustelut) s/Str
   (s/optional-key :yhteyshenkilo) ContactPersonDetails
   (s/optional-key :varayhteyshenkilo) ContactPersonDetails
   (s/optional-key :yhteishankkeenOsapuolet) [YhteishankkeenOsapuoli]
   (s/optional-key :yhteishankkeenOsapuolimuutokset) [YhteishankkeenOsapuoli]
   (s/optional-key :yhteishankkeenOsapuolimuutostenPerustelut) s/Str
   (s/optional-key :sisaltomuutos) Sisaltomuutos})

(s/defschema PaatosStatus
  "Status of individual muutoshakemus section paatos"
  (s/enum "accepted" "accepted_with_changes" "rejected"))

(s/defschema Paatos
  "Paatos"
  {:id Long
   :status s/Str
   :user-key s/Str
   :reason s/Str
   :created-at s/Inst
   :updated-at s/Inst
   :paatos-template-version Long
   (s/optional-key :paattymispaiva) (s/maybe java.time.LocalDate)
   (s/optional-key :talousarvio) (s/maybe [Meno])
   (s/optional-key :paatos-status-jatkoaika) (s/maybe PaatosStatus)
   (s/optional-key :paatos-status-talousarvio) (s/maybe PaatosStatus)
   (s/optional-key :paatos-status-sisaltomuutos) (s/maybe PaatosStatus)
   (s/optional-key :paatos-status-yhteishanke-osapuoli) (s/maybe PaatosStatus)
   :decider s/Str})

(s/defschema Presenter
  "Presenter"
  {:name (s/maybe s/Str)
   :email (s/maybe s/Str)})

(s/defschema Avustushaku
  "Avustushaku"
  {:hankkeen-alkamispaiva (s/maybe java.time.LocalDate)
   :hankkeen-paattymispaiva (s/maybe java.time.LocalDate)})

(s/defschema MuutoshakemusPaatosDocument
  "Data for rendering a muutoshakemus paatos document"
  {:paatos Paatos
   :muutoshakemus Muutoshakemus
   :muutoshakemusUrl s/Str
   :presenter Presenter
   :isDecidedByUkotettuValmistelija s/Bool
   :hakemus NormalizedHakemus
   :avustushaku Avustushaku
   :muutoshakemukset MuutoshakemusList})

(s/defschema Hakemus
  "Hakemus contains hakemus, last submission and server validation error info about it"
  {:id     (s/maybe s/Str)
   (s/optional-key :created-at) s/Inst
   :version Long
   :version-date s/Inst
   :status HakemusStatus
   :status-comment (s/maybe s/Str)
   :register-number (s/maybe s/Str)
   :submission VaSubmission
   :validation-errors SubmissionValidationErrors
   (s/optional-key :loppuselvitys-information-verified-at) (s/maybe s/Inst)
   (s/optional-key :submitted-version) (s/maybe s/Int)
   (s/optional-key :refused) (s/maybe s/Bool)
   (s/optional-key :refused-comment) (s/maybe s/Str)
   (s/optional-key :refused-at) (s/maybe s/Inst)
   (s/optional-key :omistajatyyppi-locked) (s/maybe s/Bool)})

(s/defschema HakemusInfo
  "Hakemus with user key and language"
  {:id s/Str
   :language s/Str})

(s/defschema RefuseData
  "Application refuse data"
  {:comment s/Str})

(s/defschema ApplicationTokenData
  "Application token data for testing"
  {:application-id s/Int})

(s/defschema ApplicationToken
  "Application token for testing"
  {:token s/Str})

(s/defschema TokenValidity
  "Application token validity"
  {:valid s/Bool})

(s/defschema VahvistaOrganisaatio
  "Organisation confirm payload — atomic write of organisation fields. Server resolves owner-type from Tilastokeskus."
  {:organisation {:name s/Str
                  :email s/Str
                  :organisation-id s/Str
                  :postal-address s/Str
                  (s/optional-key :contact) {(s/optional-key :address) (s/maybe s/Str)
                                             (s/optional-key :postal-number) (s/maybe s/Str)
                                             (s/optional-key :city) (s/maybe s/Str)}}})
