# Nimphy

Nimphy is a publishing business-case and decision-intelligence product.

## Current development status

The repository contains implementation through STEP-004 (Rule Pack Schema and Loader). Formal acceptance and current verification status are tracked in [`docs/DESIGN.md`](docs/DESIGN.md).
The first product capability is the Title Business Case.

See [the architecture documentation](docs/architecture/00-README.md)
for product scope, architecture and implementation roadmap.
For the long-term vision, six-pillar capability framework (`DISCOVER → VALIDATE → CALCULATE → CREATE → PRODUCE → OPTIMISE`), and subscription-first Commercial & Monetisation Layer, see [Product Strategy](docs/product-strategy.md) and [Master Product Roadmap](docs/product-roadmap.md).

## Requirements

- Node.js 24.18.0
- pnpm 10.34.5
- Git 2.40+

## Getting started

Every fresh clone must install dependencies and configure local Git hooks:

```powershell
# 1. Install dependencies
pnpm install

# 2. Configure repository Git hooks (required for every fresh clone)
pnpm setup:hooks

# 3. Start local web development server
pnpm dev
```

> **Note on Git hooks:** `pnpm setup:hooks` runs `git config --local core.hooksPath .githooks`. This activates the native Conventional Commit hook locally for the repository without altering global Git settings.

## Verification

Run the full verification suite locally:

```powershell
# Typechecking, linting, formatting
pnpm typecheck
pnpm lint
pnpm format:check

# Architectural boundaries & documentation integrity
pnpm docs:check
pnpm boundaries:check
pnpm arch:check

# Commit validation (latest commit or commit range)
pnpm commit:check --last

# Automated tests & production build
pnpm test
pnpm build
```

Consult `docs/DESIGN.md` for the current implementation status.
