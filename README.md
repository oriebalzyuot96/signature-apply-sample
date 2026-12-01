# Signature apply sample

A small, backend-free sample that shows how one adopted signature reaches the other signature
and initial fields of a document. It is a study piece for comparing a reference behaviour
(Zoho Sign, as far as its public documentation describes it) with a proposed, improved
experience. The interface is original; it does not reuse Zoho's name, logo or artwork.

The mock contract has **200 pages**, and every page carries one signature field and one
initials field (400 fields), so the difference between the modes is easy to see: one adoption
fills 200 fields with force apply on, and the count goes down one click at a time with it off.

## What force apply is for

- **Force apply on**: the signer signs once and the same signature is placed on every
  signature field. The goal is speed and one identical signature everywhere. It fits documents
  where every field means the same thing, such as a signature repeated on each page.
- **Force apply off**: nothing is placed unless the signer acts on that field or page. The
  goal is a deliberate confirmation for each place. It fits documents where the fields mean
  different things, or where a separate act is required for each one.

The sample shows this explanation under the case buttons, in English and Arabic.

## The four cases

Pick a case with the numbered buttons at the top. Each case can be viewed in two experiences:
**Current (UAT)** and **Proposed**.

| # | Case | Current (UAT) | Proposed |
|---|------|---------------|----------|
| 1 | Saved signature, force apply **on** | The signature dialog opens on the first field with the saved signature shown and the note "will be added to all N signature fields". Confirming fills them all. | A banner offers the saved signature and initials for all 400 fields in one press, or "Change it". Every fill shows a count and **Undo**. |
| 2 | Saved signature, force apply **off** | The dialog opens for every field, with the saved signature shown. After each confirm the next field's dialog opens by itself: 400 confirmations. | The signer chooses the reach: this field only, all pages, or specific pages. One by one stays available through **Sign and next**. |
| 3 | No signature yet, force apply **on** | The dialog opens (type / draw / upload). Confirming fills every field of that type. | The same, with the number on the confirm button, initials suggested from the name, and Undo. |
| 4 | No signature yet, force apply **off** | The dialog opens on the first field, then again on every following field, one by one. | The dialog opens once. The signer picks the reach there, or continues one by one without the dialog. |

**Guided cycle** (the tick box "After each fill, move to the next empty field", on by default):
after a fill, focus and scroll move to the next empty field in document order. With force apply
off this turns 400 fields into a loop of Enter, Enter, Enter with the count going down; with
force apply on, one adoption fills all 200 fields of that type and the cycle moves straight to
the first field of the other type. Zoho documents "automatic field navigation" as a sender
setting, so this option is available in both experiences.

### Force apply off: the signer chooses the reach

Force apply off means the sender does not force one signature onto every field. It does not
have to mean 400 clicks. In the Proposed experience the signer decides, in the signature
dialog, how far the signature goes:

| "Apply to" | What it does |
|---|---|
| **This field only** | Signs the clicked field. The signer continues one by one (the fixed **Sign and next** button, press or hold). |
| **All pages** | Signs every field of that type in one step. The dialog states the number first. |
| **Specific pages** | The signer types pages or ranges, for example `1-20, 35, 40-60` (Arabic digits work), or presses "From this page to the end". Only those pages are signed. |
| **Everywhere it is already placed** | Offered when changing a signature: every field that already carries it gets the new one, and empty fields stay empty. This is how a signature is edited without visiting 200 fields. |

Two buttons in the top bar make the same choices available at any time: **Apply to pages**
(spread the signature in use to all or to chosen pages, optionally with the initials) and
**Change signature**. Every action can be undone.

### Force apply off on 200 pages: eight ways to go one by one

When the signer keeps "This field only", going one by one still has to be fast. The
Proposed experience offers eight ideas instead, selectable under "Idea for force apply off".
They work the same whether the signer has a saved signature or creates one first; a missing
signature or initials always opens the dialog before anything is signed.

| | Idea | How it works | Presses for 200 pages | Good for |
|---|------|--------------|----------------------|----------|
| A | **Press or hold** | A fixed button signs one field per press and brings the next one into view. Holding it keeps signing field after field; releasing stops. | 400 presses, or a hold of about a minute | Signers who must see every field |
| B | **Page by page** | One press signs everything on the current page (signature and initials), then moves to the next page. Hold to keep going. | 200 presses, or a hold of about half a minute | "I confirm this page" documents |
| C | **Auto-run with pause** | Start once: fields are signed one after another on screen until the signer pauses or everything is done. | 1 press to start | Long standard contracts, hands-free |
| D | **Pick pages** | A strip shows all 200 pages. The signer marks pages by clicking, dragging across or Shift-clicking a range, then signs the marked pages. Signed pages turn green. | A few drags | Signing in chunks, or leaving some pages for later |
| E | **Tick to accept** | Every page has a box "I have read and accept this page". Ticking it signs that page. Works with Tab and Space. | 200 ticks | A familiar consent pattern; keyboard users |
| F | **Overview grid** | Pages are shown as small cards, many per screen. A click on a card signs that page, and signed cards show the signature. | 200 clicks with very little scrolling | Seeing progress across the whole document |
| G | **Tap the page** | A click anywhere on a page signs that page. The whole page is the target. | 200 clicks, no aiming | Mouse and touch users scrolling at their own pace |
| H | **Sign as I read** | Turned on once; each page is signed after it has been in view for a moment while the signer scrolls. Stop at any time. | 1 press, then scrolling | Proof that every page was shown before it was signed |

In every idea a run is undone as one step, Skip (or leaving a page unmarked) keeps a field for
later, and the count of fields left is always visible.

### Movable and resizable fields

Tick "Fields can be moved and resized by the signer" to see the case where the sender allows
it. Each field then shows a move handle (top corner) and a resize handle (bottom corner); both
also work with the arrow keys. A field can be moved anywhere on its own page, not off it, and
its size stays inside fixed limits. A typed signature scales with the field.

| | Force apply on | Force apply off |
|---|---|---|
| **Move** | That field only. Pages have different layouts, so a position is never copied. | That field only. |
| **Resize, Current (UAT)** | That field only, no message. | That field only, no message. |
| **Resize, Proposed** | That field changes, and the message offers "Use this size for all N" in one press. One Undo reverts both. | That field only, with Undo. |

In Proposed, a filled field's menu also has "Restore position and size". Zoho documents that
signers "can be given the flexibility of moving or resizing signer fields"
([Zoho Writer signer fields](https://help.zoho.com/portal/en/kb/writer/automation-guide/sign-setup/articles/how-do-i-add-a-signer-fields-and-configure-signers));
how that interacts with several fields is not documented, so the table above is this sample's
design.

Rules that hold in every case:

- A signature never fills initials fields and initials never fill signature fields. "Apply to
  all" works per field type.
- With force apply off, no field is ever filled without its own click.
- The signer always sees how many fields are left.

### What Proposed adds

- **Scope before commit**: the dialog says how many fields will be filled, and the confirm
  button carries the number.
- **Undo** for every fill, clear and "use saved" action, from a message that stays until
  dismissed (it does not time out, so keyboard and screen-reader users can reach it).
- **Per-field escape**: a filled field opens a small menu: "Use a different one here only",
  "Change all N fields" (force apply on), "Remove from this field". A field changed on its own
  is marked "This field only" and is skipped by later apply-to-all actions.
- **Saved signature is offered, not imposed**: use it or change it, before anything is placed.
- **Initials suggested from the typed name** (one tick in the dialog), kept as a separate value.
  With force apply on, that tick also fills every initials field, so a first-time signer
  completes a 200-page document (400 fields) from a single dialog.
- **"Keep on file for next time"** when adopting a new signature.
- **Progress per type**, "Next empty field", and "Go to page" for the long document.
- **Keyboard and screen reader**: every field is a button with a full label ("Signature field
  80 of 200, page 80, empty"), dialogs are native modal dialogs (focus is trapped and returned to
  the field), tabs follow the arrow-key pattern, messages are announced through a live region,
  and the Type tab is a pointer-free alternative to drawing.
- **Arabic (right-to-left) and English**, light and dark themes.

## What Zoho Sign does: findings

Source: Zoho's public help pages and release notes, read on 30 November 2026. The live signing
screen was **not** examined (no public demo was tried, and no account was used), so everything
below is from documentation only.

### Confirmed in Zoho's documentation

| Behaviour | Source |
|-----------|--------|
| A signer adopts a signature through a "signature wizard" with Type, Draw and Upload. The sender decides which of these modes are allowed, and which pen colours. | [Recipient experience](https://help.zoho.com/portal/en/kb/zoho-sign/admin-guide/account-settings/recipient-experience/articles/recipient-experience-in-zoho-sign), [Multiple signature options](https://www.zoho.com/sign/features-and-benefits/multiple-signature-options.html) |
| A signer with a Zoho Sign account has a signature profile (signature, initials, stamp). The default profile is applied when they sign. | [Signature profile](https://help.zoho.com/portal/en/kb/zoho-sign/user-guide/getting-started/articles/setting-up-your-zoho-sign-account-signature-profile) |
| That signer can change the signature for the document in hand: click the field, choose Edit, pick a profile, Use. Edits made while signing are **not** written back to the saved profile. | Same page |
| Initials are entered separately from the signature in the profile (they are not derived from the name). | Same page |
| Recipients with an account can autofill all fields that use profile data (signature, initial, stamp, name, company and others) "in just a single click". | [Release notes](https://www.zoho.com/sign/release-notes-whats-new.html), June 2025 |
| Several signature profiles can be kept; one is the default that prefills fields, and the signer can switch while signing. | Release notes, September 2026 |
| The sender can turn on a signer hint box and automatic navigation between fields. | Recipient experience page; release notes, August 2023 |
| An initials field is meant for places too small for a signature. A stamp is uploaded or dragged in, and can be kept in the profile. | [Signer fields](https://www.zoho.com/sign/api/how-tos/signer-fields.html); release notes, December 2020 |
| Text fields that share a data label are filled automatically after the first one is filled. | [Send for signatures](https://help.zoho.com/portal/en/kb/zoho-sign/user-guide/sending-a-document/articles/send-for-signatures) |

### Not stated in Zoho's documentation

These points could not be confirmed either way. They need a test on a real Zoho Sign document.

- Whether a signature adopted on one field is applied to the signer's other signature fields
  automatically, or whether each field needs its own click. (The data-label rule above is
  described for text fields; the pages do not say it covers signature fields.)
- Whether the sender has a setting equivalent to "force apply". None of the nine settings
  listed on the Recipient experience page controls this.
- Whether the signer sees a count of fields left.
- Whether a guest signer (no account) has a signature remembered between documents.
- Whether an "apply to all" action can be undone.

### The two experiences in this sample

- **Current (UAT)** follows how the product's signing screen behaves today: the signature
  dialog opens for each field, a force-apply field fills every field of its type in one
  confirm, and without force apply each field is confirmed on its own, with the next field's
  dialog opening automatically.
- **Proposed** is this sample's design. Its look (colours, fonts, buttons, field and dialog
  styling, labels) follows the product's signing screen so the two can be compared fairly.

The Zoho findings above are background research; nothing in the sample claims to be Zoho's
behaviour.

## Open design questions

- Force apply off never offers "apply to all" here (decided: it would cancel the setting).
  Guided signing with press-and-hold is the proposal instead. Is the hold speed (about seven
  fields a second) right, and should a held run pause at each page that has a full signature?
- Should "Keep on file" need a signed-in account, and where is the saved signature shown and
  deleted?
- Stamps are not in this sample. They would follow the signature rules with upload only.

## Run it

Requires Node 22 or later.

```
npm install
npm start
```

Open http://localhost:4200.

```
npm test -- --watch=false
```

The tests cover the apply rules in [`src/app/signing/apply-logic.ts`](src/app/signing/apply-logic.ts):
which fields are filled in each mode, that signature and initials never cross, the per-field
override, reuse of an adopted value, the remaining count and the next-field order.

## Project layout

```
src/app/signing/apply-logic.ts     pure rules (no framework imports), with apply-logic.spec.ts
src/app/signing/signing-store.ts   signals store: scenario, fields, adopt / undo flow, 200-page layout
src/app/signing/adopt-dialog.*     draw / type / upload (and "on file") dialog
src/app/signing/signature-view.ts  renders a typed or image signature
src/app/app.*                      case switcher, progress bar, document pages
src/app/i18n.ts                    English and Arabic strings
src/styles.css                     design tokens (colours, font sizes) for light and dark, and all shared styles
src/icons/                         icon asset files (used as CSS masks)
```

Angular 21, standalone components, signals, zoneless. No runtime dependencies beyond Angular.

## Deploy to GitHub Pages

Live: https://oriebalzyuot96.github.io/signature-apply-sample/

The workflow in `.github/workflows/pages.yml` runs on every push to `main`: it tests, builds
with the repository name as the base path, and pushes the built site to the `gh-pages` branch.

One-time setup in the repository: Settings, Pages, **Source: Deploy from a branch**, branch
`gh-pages`, folder `/ (root)`.

To build by hand: `npx ng build --base-href "/<repository>/"`; the output is in
`dist/signature-apply-sample/browser`.
