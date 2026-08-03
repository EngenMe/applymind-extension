# ApplyMind — browser extension (Phase 12)

LinkedIn-only application tracking. Chrome and Firefox from one WXT codebase.

## Run it

```bash
npm install          # or bun install
npm run dev          # Chrome
npm run dev:firefox  # Firefox
npm test             # unit tests
npm run compile      # typecheck
```

Then open the ApplyMind toolbar popup and enter your API address and API key.

Before building for anything other than local development, replace
`host_permissions` in `wxt.config.ts` with your actual API Gateway domain. The
current entry is a wildcard so `wxt dev` works against any stage.

## How it fits together

- **Background worker** (`entrypoints/background.ts`) makes every backend call.
  The API key never enters the page, and extension-origin requests with host
  permissions are not subject to the page's CORS rules — so the Go API's
  `CORSAllowedOrigins` does not need to list `linkedin.com`.
- **Content script** (`entrypoints/linkedin.content/`) renders the dot and the
  sidebar inside a shadow root, and watches the page for the Apply click, the
  CV file input, and cover-letter fields.
- **`lib/`** holds the logic worth testing on its own: `hash.ts`,
  `coverletter/keywords.ts`, `queue/queue.ts`.

## Where it will break first

`lib/linkedin/selectors.ts`. LinkedIn rewrites its markup without notice; when
capture silently stops working, that file is almost always the cause. Each field
is a list tried in order, so a rename usually means adding one string.
