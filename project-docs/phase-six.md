# Phase six: reviewed parivaar names

This increment adds a controlled Porwad parivaar catalogue to the connected development service. Members can select reviewed names, see close-spelling suggestions, and request a missing name or alias. A reviewer decides whether to create a distinct entry, attach an alias to an existing entry, or reject the request. Similar spelling never establishes that two families or people are the same.

## Member workflow

The default demo now has a **Parivaar catalogue / परिवार सूची** entry in the desktop sidebar and mobile header. It displays the four example entries and a **Sign in for requests and review** shortcut. The connected workspace uses the same catalogue title. Before this navigation correction, it was labeled **Parivaar names** and accessible only after connected sign-in.

1. Open the localhost app and connect to the local service. Sign in with a fictional account using the displayed development verification code.
2. Open **Parivaar catalogue** to browse approved names and their Hindi labels, aliases, and identifying context. Search suggestions require an explicit selection.
3. Submit a missing name or proposed spelling. Include a locality or ancestor qualifier when a broad family name could refer to different groups. Review notes are visible to the submitter and catalogue reviewers; they are not published in the shared catalogue.
4. Check the status under your requests. Approval either creates a stable entry or records the reviewed alias against the selected existing entry.
5. In the candidate form, use the catalogue for each of the four family branches. **Unknown** and **Other** remain available. An unreviewed value can stay on a profile without becoming a shared dropdown choice. Approval does not silently change that profile's identity references; select the reviewed entry when updating it.

The device-local demo uses the four example entries and spelling suggestions. Durable submissions and review require connected mode. Samaj, gotra and person identities remain separate from this catalogue.

## Review authority

No member can select the reviewer role at sign-in or grant it through the HTTP API. The local operator can grant or revoke this development-only role for an existing account:

```powershell
cd apps/ishaan
node server/catalogue-admin.mjs --dev-auth grant aarav
node server/catalogue-admin.mjs --dev-auth revoke aarav
```

`aarav` is an existing fictional account, not a default administrator. Refresh the connected workspace after a role change. Review screens require explicit confirmation, and every decision is checked against current server authority. Giving catalogue review access does not grant access to candidate-private interests, authentication contacts, profile management, or family-record confirmation.

## Data and API contract

An approved entry has `{id,name,nameHi,context,aliases}`. Its immutable ID is separate from display text. English/Hindi labels and approved aliases participate in exact matching; bounded spelling suggestions are deterministic and do not call an AI service. New requests do not enter shared suggestions until approved. Names are normalized for Unicode composition, whitespace and case. Collisions require review and a distinct qualifier, rather than silently combining entries.

Profile `family` and `branches` text remains compatible with existing clients. Optional `familyIds` contains a stable entry ID or `null` for each of `dada`, `dadi`, `nana`, and `nani`. An explicit ID must refer to an approved entry. Existing exact, unambiguous catalogue values can be linked during migration; unfamiliar names remain unreviewed. Stored unknown values and historical profiles are preserved.

| Route | Purpose |
| --- | --- |
| `GET /api/catalogue/parivaars` | Approved entries; available to signed-in members still preparing their first candidate profile. |
| `GET /api/catalogue/submissions` | Only the current account's requests, with `limit` and `offset`. |
| `POST /api/catalogue/submissions` | Propose `{name,nameHi?,context?,note?,targetEntryId?}` using an idempotency key. |
| `GET /api/catalogue/review` | Reviewer-only queue, with `status`, `limit`, and `offset`. |
| `POST /api/catalogue/submissions/:id/decision` | Reviewer-only `{action:'create'|'alias'|'reject',entryId?,name?,nameHi?,context?,note}` using an idempotency key. |

Submission and decision responses contain `{submission}`. Lists contain `{items,total,limit,offset}`. Decisions and catalogue changes commit together. A rejected or approved request cannot be decided a second time. Retries reuse the recorded operation and return the current submission status only while the caller retains the required authority. The development service permits 20 pending requests per account, 10 new submissions per account per 15 minutes, and 60 reviewer decisions per account per 15 minutes. Retries do not consume a second allowance.

Schema 7 adds catalogue entries, reviewed spellings, private submissions, reviewer grants and decision history. Existing profiles, family records, media, messages and notifications are retained. The connected client discards private review data on logout, account switching and known authority changes.

## Boundaries and verification

This phase does not implement production identity verification, a full community directory, gotra administration, identity claims, duplicate-person merging, automatic transliteration or WhatsApp import. Local development verification still does not send SMS or prove ownership of a real mobile number.

TypeScript, 131 app tests and 146 server tests passed (277 total), including a real client/session-to-API submission, approval, branch selection and Hindi/alias search journey. Independent tests cover role spoofing, private request projections, delayed-body session expiry/revocation, collision races, retry safety, limits and migration persistence. A separate security review found a multiline-note validation mismatch; it was corrected and independently retested. Reviewer authority was also checked against private messaging and candidate management permissions.

Web, Android and iOS exports passed. The standalone operator CLI was exercised through grant, revoke and audit verification using a separate fictional database. The existing local database was backed up and upgraded to schema 7 while retaining its seven candidate profiles. The localhost website and current bundle return HTTP 200; the API reports schema 7. Browser visual checks remain unavailable because the browser-access host is not connected in this session. Physical-device testing and native store binaries remain outstanding. The hosted Site was not redeployed in this increment.
