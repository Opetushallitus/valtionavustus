(ns oph.va.decision-liitteet)

(def Liitteet
  [{:group "Oikaisuvaatimusosoitus"
    :attachments [{:id           "3a_oikaisuvaatimusosoitus_valtionavustuslaki"
                   :old-versions "disabled"
                   :langs        {:fi "Oikaisuvaatimusosoitus"
                                  :sv "Rättelseyrkande"}
                   :versions [{:id          ""
                               :description "Alkuperäinen"}
                              {:id          "_2026"
                               :description "Voimassa 30.7.2026 alkaen"}]}
                  {:id         "3b_oikaisuvaatimusosoitus_laki_vapaasta_sivistystyosta"
                   :deprecated true
                   :langs      {:fi "Oikaisuvaatimusosoitus"
                                :sv "Rättelseyrkande"}
                   :versions   [{:id          ""
                                 :description "Alkuperäinen"}]}
                  {:id         "3c_oikaisuvaatimusosoitus_laki_opetus_ja_kulttuuritoimen_rahoituksesta"
                   :deprecated true
                   :langs      {:fi "Oikaisuvaatimusosoitus"
                                :sv "Rättelseyrkande"}
                   :versions   [{:id          ""
                                 :description "Alkuperäinen"}]}]}
   {:group "Valtionavustusten yleisohje"
    :title "Valtionavustusten vakioehdot"
    :attachments [{:id        "hankeavustus_vakioehdot"
                   :haku-type "erityisavustus"
                   :langs    {:fi "Opetushallituksen hankeavustusten vakioehdot"
                              :sv "Standardvillkor för Utbildningsstyrelsens projektunderstöd"}
                   :versions [{:id          "_2027-01"
                               :description "Voimassa 1.1.2027 alkaen"}]}
                  {:id        "yleisavustus_vakioehdot"
                   :haku-type "yleisavustus"
                   :langs    {:fi "Opetushallituksen yleisavustuksen vakioehdot"
                              :sv "Standardvillkor för Utbildningsstyrelsens allmänna understöd"}
                   :versions [{:id          "_2027-01"
                               :description "Voimassa 1.1.2027 alkaen"}]}
                  {:id           "va_yleisohje"
                   :old-versions "hidden"
                   :langs    {:fi "Valtionavustusten yleisohje"
                              :sv "Allmänna anvisningar om statsunderstöd"}
                   :versions [{:id          ""
                               :description "Alkuperäinen"}
                              {:id          "_2018-03"
                               :description "Voimassa 12.3.2018 alkaen"}
                              {:id          "_2020-12"
                               :description "Voimassa 17.12.2020 alkaen"}
                              {:id          "_2021-05"
                               :description "Voimassa 11.5.2021 alkaen"}
                              {:id          "_2022-09"
                               :description "Voimassa 13.9.2022 alkaen"}
                              {:id          "_2023-05"
                               :description "Voimassa 15.5.2023 alkaen"}
                              {:id          "_2026-08"
                               :description "Voimassa 4.8.2026 alkaen"
                               :note        "Ei käytössä 1.1.2027 alkaen avautuvissa hauissa"}]}

                  {:id       "jotpa_vakioehdot"
                   :langs    {:fi "JOTPA: Valtionavustusten vakioehdot"
                              :sv "Skols: Standardvillkor för statsunderstöd"}
                   :versions [{:id          "_2024-03-01"
                               :description "Voimassa 21.3.2024"}]}]}])

(def PakoteOhjeLiitteet
  {:id    "va_pakoteohje"
   :langs
   {:fi "Pakotteiden huomioon ottaminen valtionavustustoiminnassa"
    :sv "Beaktande av sanktioner i statsunderstödsverksamheten"}})
