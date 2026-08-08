# ApplyMind — Privacy Policy

**Last updated: 8 August 2026**

ApplyMind is a browser extension that records the job applications you submit, so
you can later recall what you sent to each employer. This policy explains exactly
what it handles, where that goes, and what it never does.

It is written to be read, not to be survived. If anything here is unclear, ask.

---

## The short version

- Without an account, **nothing leaves your browser**. Not one request.
- With an account, only the application details you can see in the sidebar are
  sent — to a server run by ApplyMind's author, for your use alone.
- Your browsing is never tracked. Pages you visit without applying for a job are
  never read, recorded, or transmitted.
- Nothing is sold, shared for advertising, or used for any purpose other than
  showing you your own applications.

---

## Two modes, and the difference matters

### Demo mode (the default)

A fresh install has no account and no credentials. In this state ApplyMind runs
entirely inside your browser:

- Sample CVs and applications are generated locally so you can try every feature.
- Anything you save is written to your browser's own extension storage
  (`chrome.storage.local`).
- **No network request is made at any point.** There is no server involved,
  because there is no account to send anything to.

Uninstalling the extension deletes this data. So does clearing the extension's
storage from your browser settings.

### Account mode

If you connect your own ApplyMind account by entering an API key, saved
applications are sent to the ApplyMind backend so they are available on the web
dashboard and across your devices.

---

## What is collected in account mode

**Job posting details, read from the page you are applying on**
Company name, job title, job description, and the URL of the posting. These are
read only from a page where you have actively clicked Apply.

**Your CV**
The file you attach to an application. The file is stored so you can later see
exactly which version went to which employer. A fingerprint (SHA-256 hash) is
calculated in your browser so that re-sending the same CV is recognised rather
than duplicated.

**Your cover letter**
The text you write into the application form, or the file you upload.

**Application status and your own notes**
Whatever you record about where the application stands.

Because CVs and cover letters are documents you wrote about yourself, they will
usually contain personal information — your name, contact details, and work
history. ApplyMind stores them; it does not analyse them for anything beyond what
is described below.

---

## What is never collected

- **Your browsing history.** The extension runs on any site so that it can follow
  you to an employer's own application form, but on every page its first action is
  to check whether you have an application in progress. If you do not — which is
  the case on every ordinary page you visit — it stops immediately, without
  reading the page, attaching listeners, or sending anything.
- **Passwords or credentials for any site.** ApplyMind never reads login fields
  and has no interest in them.
- **Keystrokes, mouse movement, or general activity.** It watches the specific
  file input and cover-letter field of an application form you are filling in, and
  nothing else.
- **Anything from a page you did not choose to apply on.**

---

## Where your data goes in account mode

**The ApplyMind API** — hosted on Amazon Web Services (AWS Lambda and API
Gateway) in the EU (Ireland). This is what your extension talks to.

**Neon (PostgreSQL)** — the database holding your application records, hosted in
the EU.

**Amazon S3** — where CV and cover letter files are stored.

**OpenAI** — if AI match scoring is enabled on your account, the job description
and the profile summary you wrote are sent to OpenAI's API to produce a match
score. **Your CV file and cover letter are never sent to OpenAI.** If you would
rather no data went to OpenAI at all, leave the profile summary empty and scoring
will not run.

No other third party receives your data. It is not sold, rented, shared for
advertising, or used to build a profile of you.

---

## Permissions, and why each exists

| Permission | Why |
|---|---|
| `storage` | Holds demo data, your credentials, and applications queued while offline — all in your own browser. |
| `alarms` | Retries a save that failed because you were offline. |
| Access to all sites | Employers' application forms live on domains that cannot be known in advance — Greenhouse, Lever, Workday, or a company's own careers page. The extension checks whether an application is in progress and exits immediately on every other page. |
| Access to the ApplyMind API domain | Sends your applications to your own account. Unused in demo mode. |

---

## Keeping and deleting your data

**Demo mode.** Everything is in your browser. Uninstall the extension, or clear
its storage, and it is gone.

**Account mode.** Your applications are kept until you delete them. You can delete
any individual application from the dashboard, which also removes its cover letter
and stored files. To delete everything, contact the address below and it will be
removed from the database and file storage.

There is no retention period after which data is kept "for analytics" — there are
no analytics.

---

## Children

ApplyMind is intended for adults looking for work and is not directed at anyone
under 16.

---

## Changes

If this policy changes, the date at the top changes with it. Material changes
affecting how your data is handled will be noted in the extension's release notes.

---

## Contact

Questions, corrections, or a deletion request:

**Mohamed Farouk Hasnaoui**
contact@faroukhasnaoui.tech
https://faroukhasnaoui.tech

ApplyMind is open source. If you would rather verify all of this than take it on
trust, the code is at https://github.com/EngenMe/applymind-extension — including
the exact point where the extension decides to stop on pages that are not job
applications.