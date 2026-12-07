import React from 'react'
import FormEditor from './FormEditor'
import FormJsonEditor from './FormJsonEditor'
import { ValidationContainer, ScrollAwareSticky } from './ValidationContainer'
import { Field, Form } from 'soresu-form/web/va/types'
import { useHakujenHallintaDispatch, useHakujenHallintaSelector } from '../hakujenHallintaStore'
import {
  VirkailijaAvustushaku,
  formJsonUpdated,
  formUpdated,
  selectHakuState,
  selectLoadedInitialData,
} from '../hakuReducer'
import { tryToUseCurrentAvustushaku, useCurrentAvustushaku } from '../useAvustushaku'
import FormUtil from 'soresu-form/web/form/FormUtil'
import { ValidationResult } from '../../types'
import ChooseAvustushaku from './ChooseAvustushaku'
import { formatSaveTime, useFormVersionBrowsing } from './FormVersionBrowsing'

const trustedContact = {
  name: {
    fieldId: 'trusted-contact-name',
    label: 'Varayhteyshenkilön nimi',
  },
  email: {
    fieldId: 'trusted-contact-email',
    label: 'Varayhteyshenkilön sähköpostiosoite',
  },
  phone: {
    fieldId: 'trusted-contact-phone',
    label: 'Varayhteyshenkilön puhelinnumero',
  },
}
const addressFields = [
  { fieldId: 'official-address', label: 'Hakijaorganisaation postiosoite' },
  { fieldId: 'official-postcode', label: 'Hakijaorganisaation postinumero' },
  { fieldId: 'official-district', label: 'Hakijaorganisaation postitoimipaikka' },
]

const hasFields = (
  formContent: Field[] = [],
  fields: { fieldId: string; label: string }[]
): ValidationResult => {
  const results = fields.reduce<Omit<ValidationResult, 'is-ok'>>(
    (acc, { fieldId, label }) => {
      const foundField = FormUtil.findField(formContent, fieldId)
      if (foundField) {
        acc['ok-fields'].push({ id: fieldId, label })
      } else {
        acc['erroneous-fields'].push({ id: fieldId, label })
      }
      return acc
    },
    { 'ok-fields': [], 'erroneous-fields': [] }
  )
  return {
    ...results,
    'is-ok': results['erroneous-fields'].length === 0,
  }
}

const FormEditorPage = () => {
  const dispatch = useHakujenHallintaDispatch()
  const avustushaku = useCurrentAvustushaku()
  const { environment, helpTexts } = useHakujenHallintaSelector(selectLoadedInitialData)
  const formDraft = useHakujenHallintaSelector((state) => state.haku.formDrafts[avustushaku.id])
  const formDraftJson = useHakujenHallintaSelector(
    (state) => state.haku.formDraftsJson[avustushaku.id]
  )
  const { koodistos } = useHakujenHallintaSelector(selectHakuState)

  const updatedAt = avustushaku.formContent?.updated_at
  const hakuUrlFi =
    environment['hakija-server'].url.fi + 'avustushaku/' + avustushaku.id + '/?lang=fi'
  const hakuUrlSv =
    environment['hakija-server'].url.sv + 'avustushaku/' + avustushaku.id + '/?lang=sv'
  const previewUrlFi =
    environment['hakija-server'].url.fi + 'avustushaku/' + avustushaku.id + '/esikatselu?lang=fi'
  const previewUrlSv =
    environment['hakija-server'].url.sv + 'avustushaku/' + avustushaku.id + '/esikatselu?lang=sv'
  const varayhteyshenkiloResult = hasFields(formDraft?.content, [
    trustedContact.name,
    trustedContact.email,
    trustedContact.phone,
  ])
  const addressFieldsResult = hasFields(formDraft?.content, addressFields)
  const onFormChange = ({ id: avustushakuId }: VirkailijaAvustushaku, newDraft: Form) => {
    dispatch(formUpdated({ avustushakuId, newForm: newDraft }))
    dispatch(
      formJsonUpdated({
        avustushakuId,
        newFormJson: JSON.stringify(newDraft, null, 2),
      })
    )
  }
  const { versionButtons, banner, restoredFieldIds, changedFieldIds } = useFormVersionBrowsing(
    avustushaku,
    avustushaku.formContent,
    `/api/avustushaku/${avustushaku.id}/form/versions`,
    formDraftJson,
    onFormChange
  )

  const scrollToEditor = () => {
    const textArea = document.querySelector<HTMLTextAreaElement>('.form-json-editor textarea')
    textArea?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    textArea?.focus()
  }

  const mainHelp = {
    __html: helpTexts['hakujen_hallinta__hakulomake___ohje'],
  }

  return (
    <section style={{ paddingTop: 8 }}>
      {!varayhteyshenkiloResult['is-ok'] && (
        <ValidationContainer
          result={varayhteyshenkiloResult}
          avustushakuMuutoshakukelpoinen={avustushaku.muutoshakukelpoinen}
          errorTexts={{
            single: 'Hakemukselta puuttuu varayhteyshenkilön täyttöön liittyvä kenttä.',
            multiple: (numberOfErrors) =>
              `Hakemukselta puuttuu ${numberOfErrors} varayhteyshenkilön täyttöön tarvittavaa kenttää.`,
          }}
        />
      )}
      {!addressFieldsResult['is-ok'] && (
        <ValidationContainer
          result={addressFieldsResult}
          avustushakuMuutoshakukelpoinen={avustushaku.muutoshakukelpoinen}
          errorTexts={{
            single:
              'Lomakkeesta puuttuu osoitekenttä, joka voidaan täyttää automaattisesti Y-tunnuksen perusteella.',
            multiple: (numberOfErrors) =>
              `Lomakkeesta puuttuu ${numberOfErrors} osoitekenttää, jotka voidaan täyttää automaattisesti Y-tunnuksen perusteella.`,
          }}
          testId="address-fields-warning"
        />
      )}
      <ScrollAwareSticky>
        {avustushaku.muutoshakukelpoisuus && (
          <ValidationContainer
            result={avustushaku.muutoshakukelpoisuus}
            avustushakuMuutoshakukelpoinen={avustushaku.muutoshakukelpoinen}
          />
        )}
        {banner}
      </ScrollAwareSticky>
      <div style={{ marginTop: 8 }} dangerouslySetInnerHTML={mainHelp} />
      <div style={{ float: 'right' }}>
        <button className="btn btn-blue btn-sm" onClick={scrollToEditor}>
          JSON editoriin
        </button>
      </div>
      {updatedAt && (
        <div style={{ float: 'right', marginRight: 20 }}>
          Päivitetty: {formatSaveTime(updatedAt)}
        </div>
      )}
      <div className="link-list">
        <div className="link-list-item">
          <h3>Linkki hakuun</h3>
          <a target="haku-preview-fi" href={hakuUrlFi}>
            Suomeksi
          </a>
          <span className="link-divider" />
          <a target="haku-preview-sv" href={hakuUrlSv}>
            Ruotsiksi
          </a>
        </div>
        <div className="link-list-item">
          <h3>Hakulomakkeen esikatselu</h3>
          <a target="haku-preview-fi" href={previewUrlFi}>
            Suomeksi
          </a>
          <span className="link-divider" />
          <a target="haku-preview-sv" href={previewUrlSv}>
            Ruotsiksi
          </a>
        </div>
      </div>
      <FormEditor
        avustushaku={avustushaku}
        formDraft={formDraft}
        koodistos={koodistos}
        onFormChange={onFormChange}
        restoredFieldIds={restoredFieldIds}
        changedFieldIds={changedFieldIds}
      />
      <FormJsonEditor
        avustushaku={avustushaku}
        formDraftJson={formDraftJson}
        versionButtons={versionButtons}
      />
    </section>
  )
}

const FormEditorContainer = () => {
  const avustushaku = tryToUseCurrentAvustushaku()
  if (!avustushaku) {
    return <ChooseAvustushaku />
  }
  return <FormEditorPage />
}

export default FormEditorContainer
