# STEP-015 Engineering Notes: UI Shell & Design Tokens

## Design Token Mapping (`globals.css` -> `tailwind.config.ts`)

- All color custom properties are stored as space-separated RGB triplets (e.g., `--color-foreground: 15 23 42;`) so Tailwind's `<alpha-value>` modifier (`bg-foreground/50`) works natively in Tailwind CSS `3.4.17`.
- Light mode is the baseline (`color-scheme: light`); dark-mode toggling is explicitly deferred.

## Component Conventions

- **Button:** Defaults to `type="button"` to prevent accidental form submissions inside forms.
- **Field:** Supports both a render-prop (`(controlProps) => ReactNode`) and direct `ReactNode` children, wiring `id`, `aria-describedby` (description + error), `aria-invalid`, and `aria-required`.
- **Callout:** Maps `danger` to `role="alert"`, `warning`/`success` to `role="status"`, and `info`/`neutral` to `role="note"`.
- **DisclaimerBanner:** Imports `SCENARIO_DISCLAIMER_TEXT` directly from `@nimphy/domain` without duplicating wording.
- **Navigation:** `AppHeader` links only to `/` (existing route); `/sign-in` and `/sign-up` are handled via Clerk controls and `UnauthorizedState`.
