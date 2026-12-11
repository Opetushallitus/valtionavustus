# Soresu-form system (form rendering & editing)

## Form Data Model

Forms are stored as JSON in the database, one per avustushaku. The JSON has a `content` array of top-level elements, each of which can have nested `children`. Every element has:
- `fieldClass`: `"formField"` (user-editable inputs), `"infoElement"` (read-only text/labels), or `"wrapperElement"` (structural containers)
- `fieldType`: Specific type — `"textField"`, `"textArea"`, `"radioButton"`, `"p"`, `"h1"`, `"fieldset"`, `"theme"`, `"growingFieldset"`, etc.
- `id`: Unique identifier within the form
- `params`: Optional parameters like `size`, `maxlength`
- `label`/`text`: Localized content with `fi` and `sv` keys

## Form Structure Hierarchy

```
theme (wrapperElement, renders as <section>)
├── formField (renders as <div> with input inside)
├── infoElement (renders as <p>, <h1>, etc.)
└── fieldset (wrapperElement, renders as <fieldset>)
    ├── formField children
    └── infoElement children
```

- **theme**: Top-level section with a heading. Children render vertically.
- **fieldset**: Groups form fields. Uses `display: flex; flex-wrap: wrap` — children render in a **3-column grid** by default.
- **growingFieldset**: Repeatable group with add/remove buttons. Also flex layout.

## Fieldset Layout (CSS)

Key file: `soresu-form/web/form/style/main.css`

Inside `fieldset.soresu-fieldset`:
- **`<div>` children** (form fields): Default `width: calc(var(--section-width) / 3)`, creating a 3-column grid. A size class on the div overrides it (see Size Parameter).
- **`<p>` children** (info elements): Take full `var(--section-width)` width, so they always get their own row.
- **Radio/checkbox children**: Take full `var(--section-width)` width.
- **Dropdown children**: Take `calc(var(--section-width) / 2)` — half width.
- **`div.extra-large` children**: Take full `var(--section-width)` width (own row).

To make a form field take its own full-width row in a fieldset, set `"params": {"size": "extra-large"}` in the form JSON. This works for text fields and text areas (both apply the size as a CSS class on the wrapper div).

## Size Parameter

The `size` param controls element dimensions. Available string values:
- `extra-extra-small`, `extra-small`, `small`, `medium`, `large`, `extra-large`

For text fields and text areas, a string size goes as a class on both the wrapper div and the `<input>`/`<textarea>`. Other components ignore it. Inside a fieldset the wrapper width follows it: `extra-extra-small` 1/8, `extra-small` 1/4, `small` 1/3 (the default), `medium` 1/2, `large` 1/1.5, `extra-large` full width.

For **text fields**: Size also sets the `<input>` width via CSS. An integer size is passed as the `<input size>` attribute instead of a class.

For **text areas**: Size sets the textarea height via CSS (`small` 6em, `medium` 12em, `large` 18em, `extra-large` 24em).

## Form Component Rendering Chain

```
Form JSON field definition
    → PropertyMapper extracts props (size, maxLength, translations, etc.)
    → Component renders (BasicTextArea, BasicTextField, ParagraphInfoElement, etc.)
    → Wrapper element (Fieldset, GrowingFieldset) applies flex layout
    → CSS rules determine final width/height
```

Key files:
- `soresu-form/web/form/Form.jsx` — Main form renderer, dispatches to components by fieldClass
- `soresu-form/web/form/component/PropertyMapper.js` — Extracts props from field definitions
  - `TextFieldPropertyMapper`: Extracts `size`, `maxLength` for form fields
  - `InfoElementPropertyMapper`: Extracts `translations`, `lang` for info elements (does NOT extract `size`)
- `soresu-form/web/form/component/BasicTextArea.tsx` — Renders `<div class="soresu-text-area [size]"><label/><textarea/></div>`
- `soresu-form/web/form/component/BasicTextField.tsx` — Renders `<div class="soresu-text-field [size]"><label/><input class="[size]"/></div>`
- `soresu-form/web/form/component/InfoElement.jsx` — `ParagraphInfoElement` renders `<p class="soresu-info-element">`
- `soresu-form/web/form/component/wrapper/Fieldset.jsx` — Renders `<fieldset class="soresu-fieldset">`
- `soresu-form/web/form/edit/EditComponent.jsx` — `sizeClassName()` method returns size string as CSS class

## Form Editor (Virkailija)

URL: `/admin/form-editor?avustushaku={id}`

The form editor at `va-virkailija/web/va/hakujen-hallinta-page/haku-details/` provides:
- **Visual editor**: WYSIWYG-style editing of form elements (add/remove/reorder fields, edit labels)
- **JSON editor**: Raw JSON textarea at the bottom of the page (click "JSON editoriin" button to reveal it). Label: "Hakulomakkeen sisältö"
- **Save**: Click "Tallenna" button to persist changes. Timestamp shown as "Päivitetty: ..."
- **Preview**: "Hakulomakkeen esikatselu" links (Suomeksi/Ruotsiksi) open the applicant-facing form preview

Form JSON API: `GET /api/avustushaku/{id}/form` returns the full form definition with `content`, `rules`, `created_at`, `updated_at`.

## Togglable Fieldsets

A fieldset can be toggled by a radio button. The pattern is:
```json
{
  "fieldType": "theme",
  "children": [
    {"fieldType": "radioButton", "id": "some-radio"},
    {"fieldType": "fieldset", "id": "togglable-wrapper-xxx", "children": [...]}
  ]
}
```
When the radio button value is "yes"/"Kyllä", the fieldset children become visible. The fieldset id typically starts with `togglable-wrapper-`.

