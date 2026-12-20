# Ishaan application skeleton

A Hindi/English Porwad Jain matchmaking prototype built with Expo, React Native, and React Native Web. One source tree serves web, Android, and iPhone. The interface uses photo-left candidate cards, named family contacts, and a separate identity for every representative.

The website and native UI offer a fictional demo and a separate connected development mode. The [development API](server/README.md) stores profiles, photos, biodatas, private bookmarks, and interests in SQLite and enforces session and profile permissions. Connected mode uses this service deliberately and keeps its data separate from the demo. Verification is explicitly simulated and local only. All seeded people and illustrated portraits are fictional. The real family PDFs used for requirements work are kept outside this repository.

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
3. Open **My profiles** to create a profile or resume a draft. Choose a demo portrait or add photos, attach a PDF, and enter the fields manually. Height accepts centimetres or feet/inches; work city is separate from residence. Use the displayed UI demo code `123456` for mobile/optional email. Published contacts are entered explicitly with a country prefix, named relationship, WhatsApp availability, and one preferred contact. The demo attaches and downloads PDFs. Use connected mode for text suggestions.
4. Add a parent/relative access request. Approve it as the candidate, then use **Switch demo member** to try reader, restricted, or full access. This switcher is a testing tool with no real authentication.
5. Send a template interest to a named candidate or representative. Switch members to compare private candidate exchanges with representative activity. Each side of a candidate pair shares three outgoing pings across all representatives. After the recipient chooses **Interested**, open **Short replies** on that introduction. Each side shares ten text replies per India calendar day, up to 300 Unicode code points each. A decline closes further outreach in this prototype; closing a text conversation applies only to that introduction.
6. Open **Family circle** and explore Aarav to Ananya. Their path passes through Aarav's mother, her brother, his wife, her sister, and Ananya. Reported links and family-friend introductions are separately opt-in. Add a relative to record an unconfirmed link.
7. Expand optional family details to add the remaining branches, sibling summaries, children information for previous marriages, or an event candidate code with its event/year. Unknown, unanswered, and zero remain distinct. Change language or reset the local demo in Settings. The seeded community steward has a small local review desk.
8. Open **Parivaar catalogue** from the desktop sidebar or the mobile header to browse the four example names and spelling suggestions. Choose **Sign in for requests and review** to enter the connected workflow. The preview does not load or change the service's catalogue; approved live entries and private requests appear after connected sign-in. Hindi navigation uses **परिवार सूची**.

## Implemented boundaries

Separately provisioned staff can open the connected **Admin workspace** to review parivaar names or handle help requests addressed to them. Other signed-in accounts can select a matchmaker and send a private request through **Matchmaker help**. Staff do not need a candidate profile and gain no access to unrelated candidate interests. See the [staff workspace guide](../../project-docs/staff-workspace.md).

- Stable local Ishaan IDs; former WhatsApp IDs and source-qualified event codes remain separate. Search also accepts event code, event name, and year, including Hindi digits. Duplicate historical codes return separate candidates. A paused profile retains its identity.
- Candidate-approved management levels; managers cannot approve themselves or access candidate-private pings. Historical ping names and relationship labels are retained.
- Recipient selection shows the relationship to the candidate. Private bookmarks are separate from outward interest messages.
- Profile cards, profile details and generated English sample biodatas show feet/inches alongside centimetres. Displayed inches round to the nearest whole inch, carrying twelve inches into the next foot; entered height precision, canonical centimetres and filter behavior are unchanged. The profile form accepts either unit.
- Local PDF attachment/download, a primary image and photo gallery, device-local drafts and state persistence.
- Recorded relationship paths, new/existing-person selection, reported vs confirmed links, social-link distinction, and ancestry-cycle rejection.
- Reviewed parivaar entries with stable IDs, Hindi labels, approved aliases, explicit spelling suggestions and an Other option. Connected members can submit missing names or aliases for a separately authorized review queue. The canonical Porwad/Porwaad community alias remains distinct from parivaar identities.

The demo offers five suggested cities plus other-city entry and four example family names. Unknown values remain explicit. It does not yet implement every field in the product specification. Newly entered relatives, identity matching, and deceased-record editing need the fuller relationship-review workflow; the demo does not merge people automatically. Sibling summaries do not create anonymous people or family links.

## Development API

`npm run server:dev` starts the loopback-only service with fictional seed data and explicit development verification. It stores its database in ignored `server/data/`. See [server/README.md](server/README.md) for endpoints, fictional sign-ins, and the authentication boundary. Its generated verification code is separate from the UI demo code.

Start `npm run web` in a second terminal. On the localhost website, open **Settings → Connect to local service**, keep `http://127.0.0.1:8787`, and sign in with one of the fictional numbers in the API README. Use the displayed development code. No SMS is sent. Choose Hindi or English before sign-in; the language preference is the only connected-mode value saved on the device.

Connected mode supports discovery/filters, private saved profiles, profile creation/editing, family approvals, publication, and interest inboxes. An unsigned helper may prepare a memory-only draft; the candidate signs in and saves it paused. A parent/relative signs in separately and requests access using the candidate's Ishaan ID. The candidate can approve the requested relationship and access level and publish the paused profile in one action. Sign out and sign back in to change people; the candidate selector changes whom the signed-in person represents, never who is signed in.

The **Family** workspace records people and relationships in the local service. Search before adding a person, review the identifying context, and deliberately choose an existing record or add a separate one. Candidates and approved full managers can record relatives, including deceased people and unknown life status. Select the exact direction of a relationship and review who it describes before saving. Names in profile fields and PDFs do not create links. A candidate's management approval is separate from family-network confirmation. See the [phase five contract and walkthrough](../../project-docs/phase-five.md) for visibility, confirmation, and connection-search rules.

When filling in a profile as a candidate, choose a text PDF to review suggested fields. Check the fields you want to apply, correct them in the form, and save. Use **My profiles → Manage photos & biodata** to choose the main photo and attach the original PDF for eligible members to download. Attaching an original requires the candidate's explicit review and sharing action. Up to five photos and one original PDF are stored per profile. Scans and ambiguous layouts can still be entered manually. [Phase four walkthrough](../../project-docs/phase-four.md)

Interest previews show the authenticated sender, named recipient, exact audience, and shared remaining allowance. The server enforces these again when sending. Logout clears private UI data immediately, revokes the server session, and requires fresh verification. A session expiry also clears cached views. Former representatives retain their own historical exchanges, without delegated edit/send rights or candidate-private conversations. A network retry after uncertain delivery reuses its request key; a failed screen refresh after a confirmed write does not repeat that write.

`src/api-client.mjs` provides the HTTP adapter; `src/connected-session.mjs` manages the in-memory authenticated workspace. `logout()` revokes the server session; `clearSession()` clears only local memory. The hosted private Site explains this local workflow. Native simulators use the same screens, with loopback forwarding where needed.

## Before live member use

The standalone demo's state and permissions live on the device and can be changed by someone with access to it. They are not secure account isolation. Connected mode uses authenticated server sessions and candidate approval, but its development code does not prove ownership of a real phone. Live OTP/email/Google providers, account recovery, and hosted infrastructure are still required before real member use.

The local API now persists profiles, grants, sessions, interests, short replies, notification read markers, photos, biodatas, recorded family connections, and reviewed parivaar entries. Production integration still needs provider-backed identity, a deployed service, protected file storage with malware handling and retention rules, community-led catalogue curation, external notification delivery, and operational safeguards. Candidate verification contacts are separate from published contact details in both the UI model and API. Managers can update authorized profile contacts, while the candidate controls sign-in identity and the original PDF.

OCR for scans and photographed forms, live AI search, external notifications, support delivery, matchmaker assignments, additional community/gotra catalogues, person-account claims, duplicate merging, and steward review of unregistered relatives remain future work. The standalone demo's old review-desk approvals only update local request status; durable parivaar review uses the connected workspace. The demo search parser must eventually be replaced by validated structured queries that respect the exclusions for complexion and weight. Income, Manglik status, and parent portraits remain undecided.

See [phase six](../../project-docs/phase-six.md) for the parivaar catalogue and reviewer setup. The [member onboarding path](../../project-docs/member-onboarding.md) explains how a family can prepare a profile from a supplied WhatsApp biodata and which steps still need a real-member pilot. No automated WhatsApp import is configured.

Demo uploads are held in device storage, with a 3 MiB PDF limit. The local development API accepts PDFs up to 5 MiB and JPEG or PNG photos up to 2 MiB each. Original attached PDFs retain their content and language. Generated fictional PDFs use English text.

## Source guide

| File | Purpose |
| --- | --- |
| `src/App.tsx` | Responsive navigation, discovery, interests, family paths, settings, review desk |
| `src/AppShell.tsx` | Explicit transition from the demo to a local development service |
| `src/ConnectedApp.tsx` | Hindi/English authenticated member journeys using server projections |
| `src/connected-session.mjs` | Session lifecycle, private cache isolation, and retry-safe actions |
| `src/connected-i18n.ts` | Connected-mode interface and error translations |
| `src/forms.tsx` | Progressive candidate form and draft workflow |
| `src/catalogue.mjs` | Stable example parivaars, reviewed-label resolution and bounded spelling suggestions |
| `src/catalogue-ui.tsx` | Bilingual parivaar picker, private submissions and reviewer workspace |
| `server/catalogue-store.mjs` | Durable catalogue, current reviewer authority and transactional decisions |
| `src/profile-fields.mjs` | Shared extended-field validation and normalization |
| `src/api-client.mjs` | Explicit HTTP adapter with an in-memory session |
| `src/domain.mjs` | Shared local model, search, permissions, ping and graph rules |
| `src/replies.mjs` | Mutual-interest, audience and daily-limit rules for short replies |
| `src/short-replies.tsx` | Focused bilingual conversation, writer attribution and closure |
| `src/i18n.ts` | English/Hindi interface strings and relationship labels |
| `src/ui.tsx` | Shared controls and fictional SVG portraits |
| `src/connected-media.tsx` | Signed-in photo gallery, file controls, and field suggestions for review |
| `src/connected-family.tsx` | Focused family records, relationship review, and bounded connection paths |
| `src/family-i18n.ts` | English/Hindi family-workspace labels and directional relationship explanations |
| `src/media.ts` | Platform-specific picker and download/share adapters |
| `src/biodata.mjs` | Clearly marked fictional PDF examples |
| `tests/domain.test.mjs` | Domain acceptance tests |
| `server/` | Local HTTP service, SQLite persistence, API validation, developer and independent reviewer tests |

The narrowly scoped minimatch override applies only to Expo's fingerprint dependency, to avoid the reported advisory in its older transitive version. Revisit it when Expo updates that dependency.

## Verification

The [Hindi display, candidate-first inbox and notification guide](../../project-docs/hindi-inbox-notifications.md) describes the latest review changes. The notification bell shows account-private interest activity and replies in both demo and connected modes. It does not send push, SMS or email. Unknown user-entered names retain their original spelling until a member-confirmed Hindi version is available.

TypeScript, server and domain checks are provided by the commands above. See the current [short-reply contract and verification record](../../project-docs/short-replies.md). Native bundle exports establish bundling compatibility. Browser interaction, physical device and store release checks remain separate.

The private web deployment uses `.openai/hosting.json` and the Sites source/package workflow. `dist`, dependencies, generated native exports, environment files, and local runtime state are excluded from source control.
