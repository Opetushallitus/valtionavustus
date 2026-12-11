# Playwright Testing Patterns

## Introduction

Non-text form inputs save after a 100ms coalescing window, so tests see frequent HTTP traffic and React re-renders. Synchronize explicitly on saves and responses; never rely on timing gaps between API calls.

## Email assertions with retry

Never do a single fetch + assert on email count. Use `waitUntilMinEmails()` for hakemus-scoped emails or `expect.poll()` for avustushaku-scoped emails.

**Good (hakemus-scoped):**

```typescript
const emails = await waitUntilMinEmails(
  getLoppuselvitysTaydennysReceivedEmails,
  1,
  hakemusID
)
expect(emails).toHaveLength(1)
```

**Good (avustushaku-scoped):**

```typescript
let emails: Email[] = []
await expect
  .poll(async () => {
    emails = await getSelvitysEmailsWithLoppuselvitysSubject(avustushakuID)
    return emails.length
  })
  .toEqual(1)
```

**Bad:**

```typescript
// BAD: email may not be persisted yet
const emails = await getEmails(hakemusID)
expect(emails).toHaveLength(1)
```

## Stabilize UI before interaction

Wait for saves to complete before filling inputs or clicking interactive elements. Concurrent saves can cause re-renders that reset component state (e.g., clearing a search input during its debounce window).

**Good:**

```typescript
await common.waitForSave()
await locators.hakuRole.searchInput.fill(name)
await searchResults.locator('a').getByText(name).click()
```

**Bad:**

```typescript
// BAD: a concurrent save may re-render the component, clearing the search input
await locators.hakuRole.searchInput.fill(name)
await searchResults.locator('a').getByText(name).click()
```

## Make fixture-driven setup idempotent

Shared fixtures often pre-populate the haku before the test body runs. Helpers that "fill" the same field again must check whether the desired value is already selected before trying to select it again.

This matters especially for React Select fields such as TA-tili and koulutusaste: once the current value is already selected, the matching dropdown option may be rendered as disabled. A second `ArrowDown`/`Enter` or option click can then do nothing, and a following `waitForSave()` will hang because no save was triggered.

**Good:**

```typescript
if (!(await firstTaTili.value.filter({ hasText: talousarviotili.code }).isVisible())) {
  await firstTaTili.input.fill(talousarviotili.code)
  await expect(firstTaTili.option.filter({ hasText: talousarviotili.code }).first()).toBeEnabled()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await common.waitForSave()
}
```

**Bad:**

```typescript
// BAD: fails when fixture already selected the same value and the option is disabled
await firstTaTili.input.fill(talousarviotili.code)
await page.keyboard.press('ArrowDown')
await page.keyboard.press('Enter')
await common.waitForSave()
```

## Localized UI text in shared fixtures

Shared fixtures (e.g., `budjettimuutoshakemusTest`) are extended by Swedish test variants via `swedishHakemusTest.ts`. Any code that waits for or asserts on UI text must handle both languages. Save status messages are "Tallennettu" (Finnish) and "Sparat" (Swedish). Translations are in `server/resources/public/translations.json`.

**Good:**

```typescript
await expect(page.locator('div.save-message')).toContainText(/Tallennettu|Sparat/)
```

**Bad:**

```typescript
// BAD: breaks Swedish tests that extend this fixture
await expect(page.locator('div.save-message')).toContainText('Tallennettu')
```

## Ensure data-test-id locators are unique

Playwright runs in strict mode by default — a locator that matches multiple elements throws a "strict mode violation" error. When adding `data-test-id` attributes to components, verify the ID is unique across the rendered page. Reusable components are especially risky: a `data-test-id` on a wrapper component will appear once per instance.

**Example:** `data-test-id="muutospaatos-asia-content"` was once on both `ProjectSection` and the reusable `Muutospaatos` wrapper. When `YhteishankePaatosSection` rendered a second `Muutospaatos`, the locator matched 2 elements.

**Good — unique test IDs on reusable components:**

```typescript
// Component uses a dynamic test-id based on a prop
<div data-test-id={`muutospaatos-${osio}-content`}>

// Test targets the specific static instance
await expect(page.getByTestId('muutospaatos-asia-content')).toContainText(...)
```

**Bad — same static test-id on a reusable component:**

```typescript
// Component always renders the same test-id
<div data-test-id="muutospaatos-asia-content">

// The locator is fine; the static id on a reusable component is the bug.
// Test breaks with strict mode violation when multiple instances exist
await expect(page.getByTestId('muutospaatos-asia-content')).toContainText(...)
```

**Prevention:** When adding `data-test-id` to a component that is rendered multiple times (or could be in the future), parameterize the ID — e.g., include a section name, index, or entity ID.

## Official Playwright best practices

Condensed from https://playwright.dev/docs/best-practices.
### Test user-visible behavior

Assert on what the user sees (rendered text, roles), not implementation details (function names, CSS classes, data structures).

### Keep tests isolated

Each test should be independent — own storage, cookies, data. Use `beforeEach` for shared setup, or a setup project to reuse signed-in state, rather than chaining tests that depend on each other.

### Mock third-party dependencies

Don't test external links or third-party servers. Mock their responses with `page.route()`:

```typescript
await page.route('**/api/some_third_party', (route) =>
  route.fulfill({ status: 200, body: testData })
)
```

### Prefer Playwright locators, fall back to CSS

Use Playwright's built-in locators first, in this order:

1. `getByRole`, `getByLabel`, `getByText`, `getByPlaceholder` (what the user sees)
2. `getByTestId`, which matches `data-test-id` (set as `testIdAttribute` in `playwright.config.ts`)

Use a CSS locator (`page.locator('div.save-message')`) only when none of these can target the element, for example when it has no role, label, unique text or test id. Never use XPath. Chain and filter to narrow scope.

**Good:**

```typescript
await page
  .getByRole('listitem')
  .filter({ hasText: 'Product 2' })
  .getByRole('button', { name: 'Add to cart' })
  .click()

page.getByTestId('muutospaatos-asia-content')
```

**Bad:**

```typescript
page.locator('button.buttonIcon.episode-actions-later')
page.locator('[data-test-id="muutospaatos-asia-content"]') // use getByTestId
```

`npx playwright codegen <url>` generates resilient locators (Pick Locator mode).

### Use web-first assertions

Web-first assertions auto-wait and retry. Manual assertions return immediately and don't retry.

**Good:**

```typescript
await expect(page.getByText('welcome')).toBeVisible()
```

**Bad:**

```typescript
expect(await page.getByText('welcome').isVisible()).toBe(true)
```

## Anti-patterns checklist

- Direct email fetch + assert without polling
- Filling inputs or clicking while saves are in progress
- Missing `failOnStatusCode: true` on test API calls (silent errors cause misleading timeouts)
- Re-selecting a value already set by fixtures and assuming it will trigger a save
- Using a static `data-test-id` on a reusable component that renders multiple times on the page
