# Short replies after mutual interest

The owner chose optional typed replies after mutual interest. This increment adds them to the Hindi/English demo and the connected development service. The existing three-template-ping allowance remains unchanged.

## Member experience

Send a template introduction to a named candidate or representative. The recipient or receiving candidate chooses **Interested**. Open **Short replies / छोटे जवाब** on that introduction to exchange brief plain-text messages. Each message identifies the signed-in writer and their relationship to the candidate. A person representing more than one participant must use an explicitly selected candidate side.

Messages have a limit of 300 Unicode code points. Each candidate side may send ten text replies to the other candidate side per India calendar day, shared across their representatives and introductions. This separate allowance resets at midnight in India. The composer shows its remaining allowance and length count. Hindi and emoji are accepted; controls, directional overrides and malformed text are rejected. Messages render as plain text without rich formatting, automatic links or attachments.

The conversation states its audience before composing. Either eligible side can close that introduction's text conversation permanently; its history stays readable. A new message creates a private in-app notification without a message-body preview. Notification links open the specific conversation.

## Consent and privacy

Mutual interest belongs to one introduction: its original outgoing template is the sender's interest, and the latest **Interested** response supplies the receiving side's assent. An acceptance on a different introduction, including a family exchange, does not unlock a private candidate conversation. **Later**, a decline, an inactive profile or lost sending authority prevents further replies. A decline blocks the candidate pair's further outreach. Closing text replies applies only to that introduction.

The audience remains the original sender, named recipient and both candidate owners, with duplicates removed. Candidate-only conversations remain visible only to the two candidates. A representative's conversation remains visible to those two candidates and the specific participating representative(s). Other relatives, new managers and the wider community receive neither its text nor its notifications.

Only an original sender/recipient or a candidate owner may write for their corresponding side, and they must still have current sending permission. If an original participant loses that permission, the conversation freezes for everyone. Former representatives retain the historical messages they participated in; no new content enters that frozen conversation while they are ineligible. A currently eligible side can still close it. Shared login credentials cannot establish who is physically typing; the displayed identity is always the signed-in account.

## Service contract

| Route | Behavior |
| --- | --- |
| `GET /api/pings/:id/replies?limit&offset` | Authorized chronological page and current reply context. |
| `POST /api/pings/:id/replies` | `{ fromCandidateId, body }` with required `Idempotency-Key`; returns `{ message, context }`. |
| `POST /api/pings/:id/replies/close` | `{ fromCandidateId }`; closes this introduction's text conversation and returns `{ context }`. |

Context includes `pingId`, `mutual`, `closed`, `audience`, `maxLength`, `dailyLimit`, and only the historical sides the actor can represent. Each side includes `candidateId`, `candidateName`, `sender`, `canSend`, `canClose`, `reason` and `remaining`. The server supplies actual writer identity and relationship; the client cannot override them. Message projections retain that identity at sending time. Inaccessible introduction IDs return 404.

Schema 6 adds `reply_threads` and `ping_replies`. Authentication, immutable audience, current authority, consent, closure, daily allowance, retry deduplication and insertion are checked within a write transaction. A retry reuses its key after uncertain delivery, and recovers an already confirmed message at the quota boundary only while current permissions and consent still allow the conversation. Reusing a key for different content fails. Notification events use `message:<id>` and the existing account-private read markers.

Client replies stay inside the focused account-scoped screen. Logout and known authority changes discard that view. Late results cannot populate a later login. The composer clears after a confirmed write, before any fallible refresh; a refresh failure cannot silently repeat the message.

## Try locally

1. Open the fictional demo or connect the localhost app to the development API.
2. As Aarav, send a template interest to Ananya. Before acceptance, the text composer is locked.
3. Switch demo member, or sign out and sign in separately in connected mode, as Ananya. Choose **Interested** and open **Short replies**.
4. Send a brief reply. Return as Aarav and open its notification. Confirm the actual writer and audience.
5. Inspect the inbox as an unrelated relative: that private conversation is absent. Repeat with a named parent to inspect the separate family audience.
6. Close the text conversation. History remains, and both sides lose the composer.

Connected sign-in remains explicit development OTP simulation; no SMS is sent. No production service or mobile-store release is part of this increment. The hosted Site is unchanged.

## Verification

The integrated suite passes **120 app tests and 128 server tests (248 total)** plus TypeScript. Independent tests cover exact audiences, candidate-private versus family conversations, later manager elevation, both-side representatives, revocation and reader downgrades, paused profiles, closure, concurrent database connections, retry keys, India-day limits, Unicode, notifications, streamed logout and stale client responses. Migration fixtures cover earlier supported schemas, and schema-five upgrade tests preserve messages, receipts and closure across restart.

Independent review found two interface/domain issues, both fixed and rechecked: revoked representatives can open their authorized history, and they cannot change an accepted interest response after losing sending permission. The reviewer reported no remaining findings.

Web export and Android/iOS Hermes exports passed from the final source. The local API was restarted and reports schema 6; the localhost website and its updated short-reply bundle return HTTP 200. Browser control still reports that its host is unavailable, so interactive browser and physical-device verification remain unperformed. These exports are not mobile-store binaries. No hosted Site deployment was made.
