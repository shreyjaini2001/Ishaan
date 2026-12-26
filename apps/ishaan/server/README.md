# Ishaan development API

This service provides durable local storage and a server authorization boundary for the app's connected development mode. The separate demo remains available. Connected mode signs in to this API instead of using the demo actor selector. This server does not send SMS, verify real ownership of a phone, deliver external notifications, or run in production. Use fictional information only.

## Run and test

From `apps/ishaan`, with Node 24.14 or newer:

```powershell
node server/index.mjs --dev-auth --seed
node --test --test-isolation=none server/*.test.mjs
```

The API binds `127.0.0.1:8787`. Set `ISHAAN_API_PORT` to another local port if necessary. `--dev-auth` explicitly enables local OTP simulation; omitting it disables login endpoints. `--seed` initializes fictional members only when the accounts table is empty. Data lives in ignored `server/data/ishaan.sqlite`, with SQLite WAL companion files. Schema 10 adds generated biodata drafts and one selected profile document, retaining existing uploaded selections and the earlier family, catalogue, staff, gallery and messaging data. Older supported databases upgrade in one transaction. Back up the database before upgrading; stop the API before manually copying or replacing its database files. Keep databases and authentication artifacts outside source commits.

Node's built-in SQLite API is experimental in the installed Node 24.14 runtime; this foundation adds no database package dependency. The SQL statements use parameters, foreign keys, schema versioning, WAL, and full durability. This synchronous SQLite design is intended for local development and small-scale verification, not a claim of production capacity. See [Node 24.14 SQLite documentation](https://nodejs.org/download/release/v24.14.0/docs/api/sqlite.html) for the versioned API.

## Fictional sign-ins

| Member | Development phone | Role |
| --- | --- | --- |
| Aarav | +19995550101 | Candidate ISH-1001 |
| Ananya | +19995550102 | Candidate ISH-1002 |
| Kavya | +19995550103 | Candidate ISH-1003 |
| Rhea | +19995550104 | Candidate ISH-1004 |
| Nisha | +19995550105 | Candidate ISH-1005 |
| Dev | +19995550106 | Candidate ISH-1006 |
| Mihir | +19995550107 | Candidate ISH-1007 |
| Suresh | +19995550108 | Aarav's approved full manager |
| Rekha | +19995550109 | Aarav's approved reader |
| Neeta | +19995550110 | Ananya's approved full manager |

These synthetic sign-in numbers are distinct from published fictional profile contacts. A new synthetic number creates a setup-only account after local verification. It cannot browse published profiles until it owns a candidate or receives an approved candidate link. Visitor eligibility remains a product decision.

## Authentication boundary

The latest service uses schema 8 for separately provisioned matchmaker roles and addressed support requests. Staff can use the connected **Admin workspace** without a candidate profile. Catalogue review and addressed matchmaker help are independent duties; neither grants private candidate access. See the [staff workspace guide](../../../project-docs/staff-workspace.md) for local role provisioning and the support-request API. Personal operator accounts stay in the ignored local database.

Schema 7 added the reviewed parivaar catalogue, private submissions, reviewer authority and decision history. Schema 6 added short replies and introduction-level text-conversation closure to schema 5's per-account notification read receipts. Earlier supported databases upgrade transactionally. `GET /api/notifications` returns only existing interest-audience activity, response updates and text-reply events, with private counts and pagination. `POST /api/notifications/:id/read {}` marks one authorized event read. `GET /api/pings/:id` opens a specific authorized historical interest. Read markers persist; no external notification delivery is configured. See the [notification contract](../../../project-docs/hindi-inbox-notifications.md), [short-reply contract](../../../project-docs/short-replies.md), and [catalogue contract](../../../project-docs/phase-six.md).

1. `POST /api/dev/otp/request` with `{ "phone": "+19995550101" }` returns `{ challengeId, devCode, expiresAt, verificationMode, delivery }`. The code is shown only because this is an explicitly enabled local adapter; no SMS is sent.
2. `POST /api/dev/otp/verify` with `{ "challengeId": "...", "code": "...", "name": "Fictional member" }` returns `{ token, expiresAt, account }`. Existing account names are not changed by login.
3. Send `Authorization: Bearer <token>` for all other API calls. Keep the token in memory in the client. There is no actor selector or send-as-candidate parameter.
4. `POST /api/auth/logout` with `{}` revokes the current session. `GET /api/me` returns the signed-in account projection, membership state, grants this person can inspect, and their owned/approved candidate representations. It never returns another member's authentication contact or private messages.

Phone input must include its country prefix, is normalized before lookup/rate limiting, and is stored separately from profile contacts. Published contacts never establish account identity. The OTP expires after five minutes, is consumed once, and is stored only as a challenge-specific SHA-256 hash. Five unsuccessful attempts lock that challenge. New requests invalidate older challenges for that phone. Request limits are five per phone and 30 per socket IP every 15 minutes; verification attempts are limited to 60 per socket IP every 15 minutes. Counters persist across restarts. A session expires after 24 hours and is stored only as a hash of an unpredictable 256-bit bearer token. Sign-in contact details are absent from member/profile responses.

The server refuses startup in `NODE_ENV=production`, only exposes a loopback listener, rejects non-loopback peers and unrecognized Host headers, and allows only explicitly configured loopback CORS origins. All mutation requests require `application/json`. Default browser origins are localhost/127.0.0.1 at ports 8081 and 3717. There are no credential cookies. Responses use `Cache-Control: no-store`; errors do not echo input bodies, SQL, tokens, or paths. These are development protections, not a substitute for a real authentication provider.

## API contract

All mutations accept JSON objects; unknown actor, ownership, verification, or privilege fields are rejected. Errors use `{ "error": { "code": "...", "fields": ["optional field names"] } }`. IDs are opaque to clients. Do not derive an account ID from an Ishaan ID.

| Method and route | Input / result |
| --- | --- |
| `GET /api/health` | Public local readiness and explicit development-auth status |
| `GET /api/me` | `{ account, membership, grants, represented }`; owned/approved representations only |
| `GET /api/profiles` | Query `q`, gender, city, family, marital, work, education, minAge/maxAge, minHeight/maxHeight, limit/offset; returns `{ items, total, limit, offset }` |
| `GET /api/profiles/:id` | `{ profile, recipients }`; unpublished profiles visible only to their candidate/approved managers |
| `GET /api/profiles/:id/interest-context` | Required query `fromCandidateId`; returns permitted sender, recipients, audience previews, aggregate quota and send capability |
| `POST /api/biodata/preview` | `{ data }` with base64 PDF; authenticated field suggestions for review |
| `GET /api/profiles/:id/media` | `{ photos, biodata }`; authenticated metadata in gallery order |
| `POST /api/profiles/:id/media` | `{ kind, data }` with base64 photo or PDF; returns updated manifest |
| `GET /api/profiles/:id/media/:fileId` | `{ mimeType, data }`; current profile visibility and matching file ID required |
| `PATCH /api/profiles/:id/media/:fileId` | `{ action: remove/makePrimary }`; returns updated manifest |
| `POST /api/profiles` | Validated profile; required `Idempotency-Key` header; returns `{ profile }` with permanent server ID |
| `PATCH /api/profiles/:id` | Partial validated public fields; candidate or approved full manager; status changes candidate-only |
| `GET /api/grants` | `{ items }`; only applicant's own grants or grants for candidate's own profile |
| `POST /api/profiles/:id/manager-requests` | `{ relation, level, relationDetails? }`; only authenticated applicant; returns pending `{ grant }` |
| `POST /api/grants/:id/decision` | `{ status: approved/declined/revoked, level: reader/restricted/full, publish?: boolean }`; candidate owner only; `publish: true` requires approval and publishes atomically |
| `GET /api/saved` | `{ items: [publicProfile] }`; private bookmarks filtered by current membership and profile visibility |
| `POST /api/saved/:id` | `{ saved: boolean }` sets/clears own bookmark idempotently; returns `{ candidateId, saved }` |
| `POST /api/pings` | `{ fromCandidateId, toCandidateId, recipientId, templateId, requestId }`; returns `{ ping, remaining }` |
| `GET /api/pings` | `{ items, limit, offset }`; server-filters by stored audience before pagination |
| `POST /api/pings/:id/response` | `{ response: interested/later/declined }`; selected recipient or receiver candidate; returns `{ response }` |
| `GET /api/pings/:id/replies` | Query `limit/offset`; authorized chronological `{ items, total, limit, offset, context }` |
| `POST /api/pings/:id/replies` | `{ fromCandidateId, body }`; required `Idempotency-Key`; returns `{ message, context }` |
| `POST /api/pings/:id/replies/close` | `{ fromCandidateId }`; closes only this text conversation; returns `{ context }` |
| `POST /api/auth/logout` | `{}`; revokes bearer session |

Profile input requires name, adult DOB (`YYYY-MM-DD`), gender (`female`/`male`), marital (`never`/`divorced`/`widowed`), city, education, work type, and at least one explicit published contact. Contacts have name, precise relation, country-prefixed phone with 10–15 digits, WhatsApp boolean, and preferred boolean; exactly one is preferred. Devanagari digits are normalized. A country prefix and the published contact are entered explicitly. Heights are centimetres (100–230) or `null`. The client converts feet/inches before submitting. The optional `primaryPhotoId` points to the first photo. Profiles without a photo use an illustrated variant.

Optional fields include work city, parents' names, four parivaar branches, surname, about, former WhatsApp ID, sibling summary counts, reviewed children details, and `{ code, eventName, year }` event ID. Event and WhatsApp IDs remain strings and preserve leading zeros. Unknown sibling/child counts are `null`, distinct from zero. Withheld child details are cleared. Complexion and weight fields are not accepted. Community spelling resolves through the existing Porwad alias helper. Parivaar selections can include `familyIds` mapping the four branch keys to approved entry IDs or `null`; unknown text remains usable without adding a shared catalogue entry.

Signed-in accounts, including setup-only members, can browse `/api/catalogue/parivaars` and submit missing names through `/api/catalogue/submissions`. Submission lists are private to their author. `/api/catalogue/review` and submission decisions require separately provisioned reviewer authority. `node server/catalogue-admin.mjs --dev-auth grant aarav` grants that role to an existing fictional account; use `revoke aarav` to remove it. No HTTP role-grant route exists. Every reviewer decision records its actor and is checked again inside the write transaction. Catalogue roles grant no candidate-private messaging or profile-management access. See the [phase six walkthrough](../../../project-docs/phase-six.md).

## Photos and biodatas

Generated biodata uses `POST /api/profiles/:id/biodata/generate` with `{template: "classic" | "modern", language: "en" | "hi"}`. It creates a private candidate-owned draft from saved profile fields and the first personal photo. `POST /api/profiles/:id/biodata/select` with `{fileId}` explicitly selects a stored uploaded/generated file, or `{fileId: null}` withdraws the download. Generation and later profile edits never silently replace the selected document.

Media manifests expose only the selected `biodata` to other eligible members. Only the owner receives `biodataOptions` containing the uploaded original and latest generated draft; alternate file IDs are not download authorization. Generated metadata includes design, language, creation date and stale-source state. A new draft must match the saved source before selection. See [phase seven](../../../project-docs/phase-seven.md) for retention, permissions and the candidate workflow.

Media visibility follows current profile visibility. An eligible member can read files on an active candidate profile. Paused and closed profiles are limited to the candidate and approved representatives. Setup-only accounts can preview their own supplied PDF. Photos can be managed by the candidate or a current full manager. Only the candidate can attach, replace or remove their original biodata. The client keeps preview and attachment as separate actions, with an explicit review and sharing choice before attachment.

Uploads use bounded base64 JSON. Each profile can hold five photos up to 2 MiB each and one uploaded PDF up to 5 MiB. Generated storage additionally retains the latest draft and, when different, the selected generated snapshot, each limited to 5 MiB. JPEG and PNG inputs are checked and re-encoded as JPEG with a maximum side of 1,200 pixels. Source photo metadata is discarded. The first personal photo is the main portrait; family/extra photos remain supplemental. Duplicate uploads of the same normalized content are safe. Replacement and ordering changes are transactional. Manifest metadata contains an opaque ID, MIME type, byte size and date; photos also include category/caption, and generated PDFs include source/design/language/stale state. The client downloads against the file ID with its bearer session. The API rechecks candidate visibility and selected-document access on every read. Replacing an uploaded file makes its old ID unavailable; unselecting a retained variant hides it from other members. Members can keep copies they already downloaded.

The PDF preview reads text locally using PDF.js. It returns explicit label and value pairs for review, with a maximum of 12 pages and bounded worker time and text extraction. Password-protected or unreadable files may be rejected. PDFs without a readable text layer return a manual-entry state. The preview stores no copy or extracted text and does not save, verify, link or publish a profile. Attaching the PDF stores the original bytes, so members should check the entire PDF before choosing to share it.

New profiles default to paused, and the candidate can explicitly choose active after review. The account must first complete local verification; create never accepts a client `verified` flag. A candidate may have one profile. Parent-assisted drafts remain client-side until the candidate signs in and submits; a helper later requests a grant from their own session. Only the candidate can approve, increase, or revoke access. A published name/number in a biodata does not authorize management.

The candidate can approve a helper and publish the reviewed profile in a single grant-decision request using `publish: true`. Publication is valid only with `status: "approved"`. Validation, ownership checks, profile publication and grant activation happen together; any failure leaves both unchanged. The response remains `{ grant }`; refresh `/api/me` to receive the updated profile. `publish: false` leaves publication status unchanged.

Each `/api/me` representation is `{ profile, relation, relationDetails, level, permissions: { edit, send, publish, approve } }`. Owners use level `candidate`; other entries use the approved grant level. Pending, declined and revoked links never appear as representations. Only candidate owners receive `publish` and `approve`; full managers can edit routine public fields. `send` also requires an active source profile. Capabilities are advisory UI state and are checked again for every mutation.

The interest-context result is `{ fromCandidateId, toCandidateId, remaining, closed, canSend, sender, recipients }`. Sender/recipient entries contain only `{ id, name, candidateId, candidateName, relation, relationDetails }`; each recipient also includes `audience: [{ id, name }]`. The source must be owned or approved for the authenticated actor. Readers may inspect the context but cannot send. The target must be active and different from the source. `canSend` additionally reflects source status, remaining allowance and a closed pair. The aggregate remaining count includes all representatives without exposing their private ping IDs or contents. The preview uses the same audience rule as delivery. Sending always rechecks the current state, so an intervening revocation or competing send can still reject a submission.

Bookmarks belong to the signed-in account, including when that person represents a candidate. They are not automatically shared with the candidate or other representatives and consume no pings. Setting the same value repeatedly is safe. Read and write require current membership and profile visibility; a paused/closed profile is visible only to its owner or approved representatives. A bookmark for a now-hidden profile remains stored but is omitted from results, and mutations on that hidden profile return 404. Reappearance of a published profile restores the saved item. Losing the only approved link removes access to the bookmark API until membership is restored. Clients cannot choose another bookmark owner through a body or query parameter.

The three template IDs are `interest`, `call`, and `contact`. Contact uses the explicitly preferred published contact. Recipient options come from candidate ownership and approved restricted/full grants. Actual sender names and relationship snapshots are generated by the server; clients cannot choose them. `relationDetails` and `recipientRelationDetails` retain precise relationship explanations at sending time, so later grant edits cannot rewrite history. Old pings without those details return empty strings rather than guessing a historical relationship. Candidate-to-candidate pings are visible only to those candidates. Pings involving representatives are visible to those representatives and the two candidates, without opening them to other managers. Revocation prevents future delegated activity but preserves the participant's own historical exchanges.

Each pair has a separate three-ping allowance per originating candidate. One SQLite `BEGIN IMMEDIATE` transaction covers grant checks, request deduplication, quota increment, ping, and audience insertion. Unique actor/request keys plus a quota table with a `used <= 3` constraint protect retries and multiple database connections. Idempotency keys are 8–128 ASCII letters, digits, underscores, or hyphens. Reusing a key with a different payload returns 409. Identical retries return the original result. A `requestId` in the body and `Idempotency-Key` header must match if both are supplied. Responses do not consume pings; declining closes the pair for further pings. The three-template-ping allowance never automatically resets, and there is no counterparty-wide private inbox export.

Short text replies require an **Interested** response on that exact introduction. They keep its original audience, require current sending authority and active profiles, and freeze if either original participant loses eligibility. Each candidate side shares ten replies per India calendar day across all its representatives and introductions to that candidate pair. Reply bodies are normalized plain text of up to 300 Unicode code points. Each write rechecks authentication, audience, current authority, consent, closure, retry key and quota inside a transaction. Candidates and named participants can close the conversation while still authorized on their own side. Closure is permanent for that introduction. New managers do not gain historical access. Full details, projections and retry behavior are in the [short-reply guide](../../../project-docs/short-replies.md).

## Verification and remaining work

`backend.test.mjs` exercises real HTTP calls, simultaneous quota submissions, two independently running worker connections contending for the same quota, persistent retries across database connections, stable IDs, grant approval/revocation, audience privacy, OTP expiry/attempt limits, and restart persistence. `connected-backend.test.mjs` adds representation scopes, audience previews, snapshot retention, bookmark isolation/visibility, atomic approval/publication, and v1 migration preservation. `security.test.mjs` and `connected-security.test.mjs` are maintained by the independent reviewer and add adversarial checks. Tests use temporary databases and synthetic contacts.

Production integration still needs a provider-owned SMS challenge adapter, optional verified email/Google flows, secure recovery, HTTPS and deployment origin policy, abuse monitoring, encrypted storage and backups, malware handling for original uploads, person-account claims and steward review, broader operational audit records, and operational testing. Provider verification must produce a trusted verified identity inside the service. Replace the development challenge delivery boundary before enabling any remotely reachable deployment. Much of the app still reads the prototype domain state in one query; use targeted repository queries before scaling. The local development database is plaintext and can retain data in SQLite pages, WAL and backups. Use fictional information only.

## Recorded family network

The connected family API separates person records, relationship reports, candidate profiles, and management grants. Candidate records refer to their current profile name/city. Adding a relative creates a stable record without a login. A matching name is a suggestion for review and never establishes identity. The API does not import the fictional demo graph or infer relationships from parent fields, contacts, photos, PDFs, or sibling counts.

The candidate and approved full managers can create or correct unregistered records in that candidate's workspace. Visibility follows the originating profile's current visibility. Relationship reads also require both endpoint people and the report's origin to be visible. Withdrawing a person hides them and incident links from the graph; retained database history is not a physical erasure guarantee.

Every report retains its actual contributor and origin. Reports can describe a parent (including a supplied biological/adoptive/step type), sibling, spouse, friend, or explicitly worded extended relationship. Parent links reject self-parentage and cycles. Marriage and sibling assertions do not invent parent links. Only a report between two registered candidates can become confirmed here, after both candidate owners explicitly confirm. Managers cannot confirm on their behalf. Unregistered/deceased-person reports await a later corroboration workflow. Disputes cannot be cleared by confirmation, and withdrawn reports cannot be restored.

The path endpoint searches currently visible confirmed links by default. Reported and social links are separately opt-in. It excludes extended assertions, disputed reports, and withdrawals. It returns the complete person sequence and directional steps rather than guessing a cousin or uncle label. Search is bounded to eight steps, 200 people, and 1,000 links; reaching a bound is distinguished from finding no recorded route. Suggestions, paths, and errors never return sign-in contacts.

See [phase five](../../../project-docs/phase-five.md) for route and projection contracts. Family creation uses `Idempotency-Key`; retries recheck current permissions and return current projections of the original record. Client family results remain in memory and are discarded on logout, member changes, and known authorization changes. No family operation can approve a manager, merge identities, or change candidate eligibility.
