# ApplyMind — Browser Extension

Tracks which CV and cover letter you sent to every job, automatically.

Apply to a job on LinkedIn and ApplyMind quietly records what you actually sent —
which version of your CV, which cover letter, the job description, and the status
of the application. When a recruiter calls back three weeks later, you don't have
to guess.

This repository is the browser extension. The Go API it talks to lives in
[`applymind-backend`](https://github.com/EngenMe/applymind-backend).

---

## Why

Three problems, all of them mundane and all of them genuinely annoying:

1. **You lose track of which CV you sent where.** You tailor a CV, send it, tailor
   it again next week, and by the time anyone replies you have four files called
   some variation of `CV_final_v2.pdf` and no idea which one they read.
2. **You apply to the same job twice.** Different job board, same posting, a
   fortnight apart. Embarrassing at best.
3. **You can't see the state of anything.** Which applications are still live?
   Which have gone quiet long enough to chase?

ApplyMind solves these by capturing the application *as it happens*, rather than
asking you to remember to log it afterwards — because nobody does.

---

## What it does

**Tracks LinkedIn Easy Apply.** A dot sits in the corner of the page. Click
"Easy Apply" and a sidebar opens with the job already filled in: company, title,
description, URL. It watches LinkedIn's own file input, so the CV you attach is
the CV that gets recorded.

**Follows you to the company's own site.** Plenty of LinkedIn postings hand you
off to Greenhouse, Lever, Workday or an in-house careers page. ApplyMind saves a
partial application before the browser leaves, then picks the same application up
on the destination site — same dot, same sidebar, now with a "Mark as complete"
button instead of "Save".

**Recognises a CV it has seen before.** Files are hashed in the browser
(SHA-256) and matched against what's already on record, so re-sending the same CV
doesn't create a duplicate, and a genuinely new version is spotted and saved as
one.

**Finds the cover letter.** Free-text fields are identified by the wording around
them — label, placeholder, `name`, `aria-label` — rather than by brittle
selectors, so "Cover letter", "Motivation", and "Why are you interested?" are all
recognised. File uploads (PDF/DOCX/DOC) work too.

**Warns you about repeats.** Before saving, it checks whether you've applied to
this company — and, using token similarity on the job title, whether it's likely
the *same posting*, including one you first saved from a different site. The
warning never blocks: you can always continue, and doing so updates the existing
record rather than creating a second one.

**Survives being offline.** A save that can't reach the backend is queued and
retried when the connection comes back, rather than lost.

---

## How it's put together

```
LinkedIn / company site
  └─ content script  ──postMessage──▶  panel iframe (the sidebar)
         │                                    │
         └────── chrome.runtime ──────────────┘
                       │
              background service worker  ──HTTPS──▶  Go API on AWS Lambda
```

Three design decisions worth explaining, because they're not arbitrary:

**The sidebar runs in an iframe, not injected into the page.** LinkedIn's Easy
Apply modal implements a focus trap that steals focus from anything outside it —
including a sidebar rendered as a sibling element. Running the sidebar as a
genuine extension page inside an `<iframe>` puts it in its own browsing context,
where LinkedIn's page JavaScript cannot see or intercept typing at all.

**Every network call happens in the background worker.** The API key never enters
the page context, and requests made from the extension origin with host
permissions aren't subject to the page's CORS rules — so the API doesn't need to
allow-list linkedin.com.

**Cross-domain handoff goes through `chrome.storage.local`.** `sessionStorage` is
scoped to one origin, so it's gone the moment the browser navigates to
greenhouse.io. The handoff record is keyed by tab, with a short window that lets
a *new* tab claim it — because "Apply on company website" usually opens one.

---

## Stack

- [WXT](https://wxt.dev) — extension framework, one codebase for Chrome and Firefox
- React 19 + TypeScript
- Tailwind CSS v4
- Vitest for unit tests
- Go API on AWS Lambda, Neon PostgreSQL, S3 (separate repository)

---

## Running it locally

You'll need [Bun](https://bun.sh) and a running ApplyMind backend.

```bash
bun install
bun run dev          # launches a browser with the extension loaded
```

For a production build:

```bash
bun run build        # output in .output/chrome-mv3
```

Then load `.output/chrome-mv3` as an unpacked extension via
`chrome://extensions` → Developer mode → Load unpacked.

**Configure it** by clicking the ApplyMind toolbar icon and entering your API
base URL and key. Both are stored in `chrome.storage.local` and never leave the
background worker.

### Tests

```bash
bun run test
```

Covers the parts worth covering without a browser: cover-letter field detection,
CV hashing, the offline queue's retry and failure semantics, and the
cross-domain tracking handoff.

---

## Project structure

```
src/
├── components/          Sidebar and dot — shared by both content scripts
├── entrypoints/
│   ├── background.ts        every network call, the tracking handoff, the queue
│   ├── linkedin.content/    LinkedIn page: capture, apply detection
│   ├── external.content/    company sites: resumes tracking, completes the application
│   ├── panel/               the sidebar, as a standalone extension page
│   └── popup/               API key configuration
└── lib/
    ├── api/             backend client and wire types
    ├── coverletter/     keyword matching for cover-letter fields
    ├── external/        job capture on arbitrary ATS pages
    ├── fields/          CV and cover-letter watching, site-agnostic
    ├── linkedin/        LinkedIn selectors, extraction, shadow DOM handling
    ├── queue/           offline queue
    └── tracking/        cross-domain handoff
```

`src/lib/linkedin/selectors.ts` is the most fragile file here by some distance.
LinkedIn rewrites its markup without notice; when tracking silently stops
working, that's where to look first.

---

## Scope and limitations

This is an MVP, and deliberately narrow:

- **Single user.** No login, no accounts — API key authentication only.
- **LinkedIn is the only supported starting point.** Other job boards come later.
- **External sites are supported only when reached via LinkedIn**, not visited
  directly.
- **Duplicate detection uses exact company matching plus title token similarity.**
  Embedding-based similarity is a later phase.
- **One cover letter per application.** Saving a new one replaces the old, so
  re-applying with a different letter doesn't preserve the first.
- **The "don't lose this tab" prompt is the browser's generic dialog.** Browsers
  don't allow custom text on `beforeunload`, and no request can be made after the
  user chooses — so it only asks; the application stays In Progress either way.

---

## License

MIT — see [LICENSE](LICENSE).