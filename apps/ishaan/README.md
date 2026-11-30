# Ishaan application skeleton

A Hindi/English Porwad Jain matchmaking prototype built with Expo, React Native, and React Native Web. One source tree serves web, Android, and iPhone. The interface uses photo-left candidate cards, named family contacts, and a separate identity for every representative.

The website and native UI are a local interactive demonstration. They do not contact anyone or automatically upload local information. A separately runnable [development API](server/README.md) now provides durable SQLite storage and server-enforced sessions, profile permissions, and interest rules. Its verification is explicitly simulated and local only. All seeded people and illustrated portraits are fictional. The real family PDFs used for requirements work are not in this project.

## Run

Use Node.js 24 and npm. From this directory:

```powershell
npm ci
npm run web
```

Other commands:

```powershell
npm start
npm run android
npm run ios
npm run typecheck
npm test
npm run build
npm run preview
npm run server:dev
npm run test:server
```

`npm run preview` serves the web export at `http://localhost:3717`. Android/iPhone source is shared; a native runtime or development build is still required. An iOS simulator requires macOS. Neither a JavaScript export nor this web deployment is an App Store or Play Store binary.

## Review the demo

1. Choose English or Hindi. Explore the fictional candidates; open a profile and download its example biodata.
2. Search `ISH-1002`, a name, or a former WhatsApp ID. Try `women in Pune aged 25 to 32` or `पुणे में 25 से 32 साल की लड़की`. This is a finite local parser, with unsupported terms flagged. Conventional filters include age, height, city, parivaar, marital status, work type, and education.
3. Open **My profiles** to create a profile or resume a draft. Choose a demo portrait or add photos, attach a PDF, and enter the fields manually. Height accepts centimetres or feet/inches; work city is separate from residence. Use the displayed UI demo code `123456` for mobile/optional email. Published contacts are entered explicitly with a country prefix, named relationship, WhatsApp availability, and one preferred contact. PDFs are attached and downloaded; extraction is not implemented.
4. Add a parent/relative access request. Approve it as the candidate, then use **Switch demo member** to try reader, restricted, or full access. This switcher is a testing tool with no real authentication.
5. Send a template interest to a named candidate or representative. Switch members to compare private candidate exchanges with representative activity. Each side of a candidate pair shares three outgoing pings across all representatives. A decline closes further outreach in this prototype.
6. Open **Family circle** and explore Aarav to Ananya. Their path passes through Aarav's mother, her brother, his wife, her sister, and Ananya. Reported links and family-friend introductions are separately opt-in. Add a relative to record an unconfirmed link.
7. Expand optional family details to add the remaining branches, sibling summaries, children information for previous marriages, or an event candidate code with its event/year. Unknown, unanswered, and zero remain distinct. Change language or reset the local demo in Settings. The seeded community steward has a small local review desk.

## Implemented boundaries

- Stable local Ishaan IDs; former WhatsApp IDs and source-qualified event codes remain separate. Search also accepts event code, event name, and year, including Hindi digits. Duplicate historical codes return separate candidates. A paused profile retains its identity.
- Candidate-approved management levels; managers cannot approve themselves or access candidate-private pings. Historical ping names and relationship labels are retained.
- Recipient selection shows the relationship to the candidate. Private bookmarks are separate from outward interest messages.
- Local PDF attachment/download, a primary image and photo gallery, device-local drafts and state persistence.
- Recorded relationship paths, new/existing-person selection, reported vs confirmed links, social-link distinction, and ancestry-cycle rejection.
- Controlled example dropdowns and a tested canonical Porwad/Porwaad alias rule. Fuzzy catalogue suggestions, submissions, and full catalogue expansion remain pending.

The demo offers five suggested cities plus other-city entry and four example family names. Unknown values remain explicit. It does not yet implement every field in the product specification. Newly entered relatives, identity matching, and deceased-record editing need the fuller relationship-review workflow; the demo does not merge people automatically. Sibling summaries do not create anonymous people or family links.

## Development API

`npm run server:dev` starts the loopback-only service with fictional seed data and explicit development verification. It stores its database in ignored `server/data/`. See [server/README.md](server/README.md) for endpoints, fictional sign-ins, and the authentication boundary. Its generated verification code is separate from the UI demo code.

`src/api-client.mjs` provides an explicit HTTP adapter for the service. Instantiate it with a loopback base URL, request and verify a development OTP with a display name, and then call profile/grant/interest endpoints. Bearer tokens stay in memory. `logout()` revokes the server session; `clearSession()` clears only local memory. The website does not automatically use this adapter or transmit its local demo data. Independent HTTP integration tests exercise the adapter against the real service.

## Before live member use

The current state and permissions live on the device and can be changed by someone with access to it. They are not secure account isolation. Replace the demo switcher/code with authenticated server sessions, candidate reauthentication, and real OTP/email/Google providers. The assisted parent flow also needs its combined candidate ownership, publication, and management-approval transaction.

The local API now persists profiles, grants, sessions, and interests; allocates stable IDs; and enforces the ping allowance transactionally. Production integration still needs provider-backed identity, a deployed service, controlled files, durable relationship/alias records, notifications, operational safeguards, and consistent authorization for every export/download. Candidate verification contacts are separate from published contact details in both the UI model and API. Managers can update authorized profile contacts but cannot edit candidate verification identity.

PDF extraction/OCR, live AI search, real notifications, support delivery, matchmaker assignments, catalogue mutation after review, and UI-to-backend mode are not connected. Review-desk approvals only update local request status. The local parser must eventually be replaced by validated structured queries without reintroducing excluded complexion/weight criteria. Income, Manglik status, and parent portraits remain undecided and are not added by this increment.

Uploads are held as local data and subject to device/browser storage limits (PDF up to 3 MB, up to five photos with a per-photo encoded-size limit). A storage warning is shown on failure; this is not a durable document store. Original uploaded PDFs retain their content and language. Generated fictional PDFs currently use English text.

## Source guide

| File | Purpose |
| --- | --- |
| `src/App.tsx` | Responsive navigation, discovery, interests, family paths, settings, review desk |
| `src/forms.tsx` | Progressive candidate form and draft workflow |
| `src/profile-fields.mjs` | Shared extended-field validation and normalization |
| `src/api-client.mjs` | Explicit HTTP adapter with an in-memory session |
| `src/domain.mjs` | Shared local model, search, permissions, ping and graph rules |
| `src/i18n.ts` | English/Hindi interface strings and relationship labels |
| `src/ui.tsx` | Shared controls and fictional SVG portraits |
| `src/media.ts` | Platform-specific picker and download/share adapters |
| `src/biodata.mjs` | Clearly marked fictional PDF examples |
| `tests/domain.test.mjs` | Domain acceptance tests |
| `server/` | Local HTTP service, SQLite persistence, API validation, developer and independent reviewer tests |

The narrowly scoped minimatch override applies only to Expo's fingerprint dependency, to avoid the reported advisory in its older transitive version. Revisit it when Expo updates that dependency.

## Verification

TypeScript and domain acceptance checks are provided by the commands above. Browser/device interaction must still be reviewed: the browser automation host was unavailable during this implementation. Native bundle exports establish bundling compatibility only, not device behavior or store readiness.

The private web deployment uses `.openai/hosting.json` and the Sites source/package workflow. `dist`, dependencies, generated native exports, environment files, and local runtime state are excluded from source control.
