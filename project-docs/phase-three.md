# Phase three: connected member journeys

This increment connects the shared web/mobile interface to the local persistent API. The existing fictional demo remains available. Connected mode uses authenticated server projections and sends only deliberate form actions; it does not import demo accounts, drafts, uploaded files, or local demo state.

## Acceptance scope

- Separate candidate/relative sign-in with explicit development verification, an in-memory session, server logout, and fresh sign-in when changing people on a shared device.
- A helper can prepare a draft in memory. The candidate signs in, reviews it, and saves a paused profile. A relative requests access from their own account. The candidate can approve the precise relationship/level and publish the paused profile in one transaction.
- Server-backed discovery, filters, historical ID search, complete supported profile fields, editing, publication state, and private saved profiles.
- Candidate and approved representative choices come from the authenticated account's server response. Reader/restricted/full permissions do not come from a client role selector.
- Each interest shows the actual sender, named recipient and relationship, exact audience, and shared remaining allowance. Uncertain delivery retries reuse the request key. Confirmed writes are not retried merely because refreshing the screen failed.
- Candidate-private exchanges remain private. Former representatives can still read their own historical exchanges, without retaining delegated actions or gaining access to another person's inbox.
- Logout and account changes immediately clear cached private data. Late network responses cannot restore it. A newly learned revocation clears stale views and permissions even if a subsequent list request fails.
- Database schema two adds private bookmarks while retaining existing accounts, profiles, approvals, pings, quotas and retry records.

## Review locally

From `apps/ishaan`, run `npm run server:dev` in one terminal and `npm run web` in another. Open the printed localhost website, then Settings and **Connect to local service**. Keep the default `http://127.0.0.1:8787`. Choose Hindi or English, enter a fictional sign-in from the [API README](../apps/ishaan/server/README.md), and use the displayed development code. No SMS is sent. A new fictional number starts setup with no browsing rights until it owns a candidate or has approved access.

The phone app uses the same connected screens. The API remains bound to the development computer's loopback address. Simulator/device forwarding and manual device review are required; build exports alone are not device verification.

## Release boundaries

The published private Site remains a demo and exposes an explanation of how to review connected mode locally. It does not contact a local computer from a remote origin or deploy development OTP authentication publicly. Connected mode supports reviewed text fields and illustrated fictional portraits. Live SMS/email/Google, controlled photo/PDF storage and extraction, hosted API infrastructure, live AI search, and durable family graph records are still separate integrations.

Only the connected interface's language preference is stored on the device. Connected account tokens, OTP challenges, drafts, private saved-profile caches and inboxes are not persisted there. The local service database is development data and is excluded from source control. Public GitHub source contains fictional fixtures and sanitized project notes; private biodatas and source reviews remain local.

## Verification record

- TypeScript passed. All 73 app tests and 52 server tests passed (125 total).
- The final web export and Android/iOS Hermes bundle exports passed from the integrated source.
- Nine new independent tests use the real connected controller, HTTP client, loopback service and SQLite database. They cover paused signup/publication, representative approval and sender identity, readers, preview/delivery audiences, uncertain-delivery retries, confirmed writes with failed refresh, revoked-manager history, shared-device isolation and restart persistence.
- Eighteen new independent security tests cover the API and session boundaries. Review found and verified fixes for stale revoked views, permissions retained after partial refresh failure, superseded OTP requests, managed drafts losing their context, and unsafe mutation retries after successful writes.
- Backend developer tests verify schema-one migration, exact relationship snapshots, current bookmark visibility, and atomic approval/publication. The migration retains existing retry records without inventing historical relationship details.
- The browser automation host was unavailable. Browser interaction and device rendering have not been verified; bundle exports do not establish app-store readiness.

No blocking findings remain within the explicitly local development scope. Production identity and file storage are not represented as complete.
