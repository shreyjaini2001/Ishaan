# Phase five: recorded family connections

This increment brings recorded family connections into the local connected service and the shared Hindi/English interface. It does not import relationships from profiles, attachments, the demo graph, or matching names.

## Try it locally

1. From `apps/ishaan`, start `npm run server:dev` and `npm run web` in separate terminals. Open the localhost app, then **Settings → Connect to local service**. Sign in as a fictional candidate using the [API guide](../apps/ishaan/server/README.md) and displayed development code. No SMS is sent.
2. Open **Family circle**. Search by name, city, or Ishaan ID before choosing **Record a person**. Use a fictional name, optional city, and known or unknown life status. Review the sharing explanation and save. Existing candidate records are present without inferred relatives.
3. Open one person's connections, search for another person, and choose **Choose as second person**. Select **Record a relationship**, choose the precise relation and parent type where relevant, and check the sentence describing its direction before saving. The report identifies the contributor.
4. Select **Find a connection**. Confirmed links are used by default. Enable reported links to review a route through newly recorded relatives, and enable family friends separately for social introductions. Every step retains its own status and direction. A long or incomplete route is not treated as evidence that two families are unrelated.
5. To review candidate confirmation, record a fictional relation between two seeded candidate records. Sign in to each candidate separately and confirm from their own account. A full manager can contribute but cannot make either confirmation. Disputing or withdrawing the report removes it from connection results.

The same screens and Hindi translations are included in the Android and iOS exports. Native exports do not establish physical-device behavior.

## Agreed scope and review contract

- Each candidate has a stable person record. Additional people can be recorded without a login, including deceased relatives and people whose life status is unknown. Name and optional city provide context. Selecting an existing record reuses that identity reference; it never claims an account or merges records.
- New records belong to a candidate's family workspace. The candidate and currently approved full managers may contribute. Reader and restricted representatives may browse. A member sees a record only while its originating candidate is active, or while they own/manage that candidate. Withdrawing a relative hides the record and its links while preserving history.
- Every relationship records its actual contributor and originating candidate. Supported facts are mother, father, unspecified parent, sibling, spouse, family friend, and an extended relationship with explicit wording. Parent kind can be unknown, biological, adoptive, or step. Multiple spouses are allowed. A spouse does not imply parentage. Extended assertions never supply missing intermediate steps in a path.
- Relationships start as reported. Only two registered candidate endpoints can establish a confirmed link in this increment, after both candidates explicitly confirm it from their own accounts. Managers cannot confirm for candidates. Links involving an unregistered/deceased person remain reported pending a future steward/identity-review workflow. This is member confirmation, not independent genealogical verification.
- Either candidate endpoint, or the originating candidate, may dispute a link. A dispute cannot be cleared by another confirmation. The contributor with current write access or originating candidate can withdraw it. Corrections use withdrawal and a new report, with history retained. These actions never alter candidate management permissions.
- Connection search uses visible confirmed family links by default. Reported links and social introductions are separate opt-ins. Disputed/withdrawn links and extended assertions are excluded. Results show every person, direction, relationship, and status, with bounded traversal. A missing path means no route was found in the permitted recorded information.
- Candidate names/cities come from their current profile. Unregistered records may be corrected by the originating candidate/full manager. No sign-in phone, email, private inbox, or hidden candidate appears in suggestions or paths.

## Integration contract

All routes require a current member session. Mutation authorization is rechecked after reading the body and inside the transaction. Creation uses the existing `Idempotency-Key` mechanism. Unknown authority/status/identity fields are rejected.

Person projection: `{ id, candidateId: string|null, originCandidateId, name, city, lifeStatus: 'living'|'deceased'|'unknown', canEdit, canWithdraw }`. Candidate records are edited through the existing profile form and cannot be withdrawn through the family API. Optional visible relationship context accompanies suggestions without exposing hidden people.

Relationship projection: `{ id, originCandidateId, from, to, relation, parentKind, detail, status, contributor: {name}, createdAt, confirmations, permissions: {confirm, dispute, withdraw} }`. `from` and `to` are person projections. Relation means **to is the stated relative of from**; for example, `mother` means to is from's mother. Confirmation entries identify candidate person IDs, not authentication contacts.

| Route | Contract |
| --- | --- |
| `GET /api/family/people` | Optional `q`, `candidateId` (origin workspace), `limit` (max 30), `offset`. `{items,total,limit,offset}`. Search names, city and candidate ID; suggestions never auto-select. |
| `GET /api/family/people/:id` | Optional `limit` (max 30), `offset`. `{person,relationships,total,limit,offset}` for visible incident links, including disputes/withdrawals for review. |
| `POST /api/family/people` | `{originCandidateId,name,city,lifeStatus}` -> `{person}`. No account ownership or candidate eligibility is created. |
| `PATCH /api/family/people/:id` | `{name?,city?,lifeStatus?}` or `{action:'withdraw'}` -> `{person}` or `{ok:true}`. |
| `POST /api/family/relationships` | `{originCandidateId,fromPersonId,toPersonId,relation,parentKind?,detail?}` -> `{relationship}`. Both endpoints must be visible; at least one must belong to the originating workspace. |
| `POST /api/family/relationships/:id/decision` | `{action:'confirm'|'dispute'|'withdraw'}` -> `{relationship}`. A dispute cannot be cleared by confirmation; an authorized contributor may still withdraw it. A withdrawn report cannot be restored. An authorized withdrawal by known report ID remains possible when an endpoint is hidden, returning only `{ok:true}`. |
| `GET /api/family/path` | `from`, `to`, optional `includeReported`, `includeSocial` as `true`/`false`. `{status:'found'|'not_found'|'limit',people,steps,limits}`. Steps contain `relationshipId,from,to,relation,direction:'forward'|'reverse',parentKind,detail,status,kind:'family'|'social'`. At most 8 steps, 200 visited people and 1000 examined links. |

The client API and connected-session methods are `listFamilyPeople(query)`, `getFamilyPerson(id,query)`, `createFamilyPerson(input)`, `updateFamilyPerson(id,input)`, `createFamilyRelationship(input)`, `decideFamilyRelationship(id,action)`, and `findFamilyPath(query)`. API create methods take an additional request-key argument; the session supplies stable retry keys. Results stay in component memory and are invalidated by the existing session/authority scope on logout, member switch, or known access changes.

Schema 4 adds people, reports, confirmations, and change history. Migration preserves profiles, bookmarks, media, approvals, and interests, assigning a stable person ID to each candidate. Development limits are 500 person records and 2,000 relationship reports per originating candidate, including withdrawn records. Successful family mutations are limited to 120 per account and 1,000 across the service per 15 minutes. Parent-cycle validation is bounded to 1,000 ancestor records. These limits bound the local workflow; they are not a production capacity claim.

Parent consistency checks consider all live recorded parent facts, including records the caller cannot view. A conflict involving only hidden information returns a generic rejection, without identifying a route, person, or count. The distinction between acceptance and rejection can still reveal that a consistency constraint exists; this is not a guarantee that hidden information can never influence a response. Paths, suggestions, pagination totals, and visible context use only permitted records. A hidden report is absent from the current screen; withdrawal by its previously known ID is supported by the API without disclosing its hidden endpoints.

## Deferred integrations

Production verification and deployment, person-account claims, duplicate merging, steward corroboration of unregistered people, alias/catalogue administration, OCR, and AI query translation remain separate increments. The hosted Site remains a fictional demo unless separately released. This local family implementation does not establish production readiness.

## Verification

TypeScript passed, along with 85 app tests and 87 server tests (172 total). The new coverage includes stable IDs and migration, distinct same-name people, precise directions, multiple spouses without inferred parentage, visibility before pagination, permission changes, candidate-only confirmations, withdrawal, bounded traversal, and retry/session races. A real connected-client/API journey verifies the full five-link mama/mausi-style route and reuse of a person across family workspaces. Withdrawing a link removes the route, and revoking a helper removes their connected access.

Independent security review found and verified fixes for overly specific hidden-ancestry errors and withdrawal of reports whose endpoints became hidden. Interface review also fixed stale path results after changing search options, effect remount guards, and editing a person from another authorized family workspace. Generic consistency rejection retains the limitation described above.

The web export and Android/iOS Hermes exports passed from the integrated shared source. Browser control was attempted twice, but this turn's tool reported that its access host was unavailable. The new screens therefore have not been interactively verified in Chrome or on physical devices. Exports and automated API tests do not establish those behaviors. No live identity provider, public API, or Sites deployment was released in this increment.
