# Hindi display, candidate-first interests, and private notifications

This increment addresses the Hindi discovery and interest-inbox review after phase five. It is available in the shared web, Android and iOS source. The connected service remains local development with explicitly simulated verification.

## Try it

Choose Hindi. The wordmark reads **ईशान**, using the existing symbol. The fictional candidate Ananya appears as **अनन्या जैन**; her height reads **५ फ़ीट ५ इंच (१६५ सेमी)**. Profile cards and details show feet/inches alongside centimetres in both languages, with displayed inches rounded to the nearest whole inch and twelve inches carried into the next foot. Entered height precision is preserved. Ages, counts, contact-number labels and known catalogue values use Hindi display. Ishaan IDs remain unchanged. Inputs, stored phone numbers, verification codes and identifiers keep their canonical values. Age/height filters accept Hindi digits, and known displayed Hindi names, occupations and education labels are searchable.

Send an interest in the fictional demo, switch to the recipient, and open **Notifications / सूचनाएँ**. In connected mode, sign in separately as the recipient using the existing development workflow. Open the notification to view the authorized interest. Marking an event read affects only that account. Sign in again to verify that connected read status persists.

The inbox groups messages by candidate pair and puts the other candidate first for the candidate currently represented. Each message still identifies the actual sender, named recipient, relationship to the candidate, direction, and audience. A representative helping multiple candidates sees separate pair groups. Historical pairs outside the current representation show both candidate names.

## Language boundaries

`display.mjs` provides reviewed display labels for the fictional seed people and controlled examples. It does not use AI, automatically translate arbitrary prose, change a person's stored name, or establish identity. Unrecognized user-entered names and details retain their original wording. Member-confirmed alternative-script names and translated freeform fields require a later profile-data workflow. Family suggestions use the same curated aliases inside the existing visibility-filtered search, without merging records.

Original uploaded biodatas retain their original language. Template messages switch with the selected interface language. The wordmark is code/vector based and shares the existing symbol; no raster logo dependency was added.

## Interest privacy

- A candidate-to-candidate message is visible only to those two candidates.
- An exchange involving a representative is visible to its actual sender, named recipient, and the two candidates, with duplicate identities removed. Other relatives, other candidates and the community do not see it.
- Gaining management access does not reveal previous private candidate messages. A former representative retains their own historical exchanges but cannot send on a revoked grant.
- Grouping and notifications do not broaden message audiences. The demo account switcher is a fictional testing facility; connected authorization is enforced by the server.

The three-template-ping allowance remains shared by each candidate's side. The owner subsequently chose optional [short replies after mutual interest](short-replies.md), implemented as a separate increment with explicit participants and the same private audiences.

## Notification contract

Notifications cover interest activity and the latest reply. The person who performed the action receives no self-notification; other members of that exchange's existing audience may receive it, including a candidate whose representative acted for them. They are in-app notifications, not email, SMS, OS push, or a general activity feed. Approval, family-network and support notifications are outside this increment.

Connected notifications load on sign-in, refresh manually and poll every 30 seconds while the app is active. Their view is scoped to the current authenticated account and authority generation and is cleared on logout or a known permission change. Read status is account-private and durable. Demo read status stays in the device's fictional state, separately for each demo member.

| Route | Behavior |
| --- | --- |
| `GET /api/notifications?limit&offset` | Current account's events, total and unread count; visibility is applied before pagination and counts. |
| `POST /api/notifications/:id/read {}` | Idempotent read marker for an event the current account can access; inaccessible and superseded events return 404. |
| `GET /api/pings/:id` | A single historical interest for its stored audience; supports opening an older message from a recent reply notification. |

Schema 5 adds `notification_reads` without duplicating message content. Changed responses receive a stable revision; an identical response retry does not create a new unread event. Only the latest response is shown, matching the current inbox. Loading a notification's older interest does not advance the inbox pagination offset or skip intervening messages.

## Verification

The integrated suite passes 110 app tests and 101 server tests (211 total), plus TypeScript. Independent review covers all fictional account audiences, private notification counts, read isolation, new and revoked grants, response revisions, schema migration, session expiry during a streamed request, stale client results, and opening an older message without skipping a page. Review also corrected hidden messages after notification navigation and Hindi filter handling.

Web export and Android/iOS Hermes exports passed from the integrated source. The local backend was restarted with schema 5 and the web development server with the updated source. Chrome control reported that its browser host was unavailable, so no interactive browser or physical-device verification is claimed. The hosted Site has not been updated by this increment.
