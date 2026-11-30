# Phase two: persistent API and richer candidate entry

This increment builds a durable local development backend, expands the bilingual candidate form from the reviewed event-form structure, and establishes independent review and GitHub CI. Live SMS/email/Google providers, public API hosting, PDF extraction, and language-model search remain separate integrations.

## Acceptance scope

- A local API persists account, candidate, access-grant, and interest data across restarts.
- The server derives the acting account from its authenticated session. A request cannot choose another sender or grant itself management access.
- Candidate-private exchanges are excluded from managers' API responses. Each candidate pair has three outgoing pings per side, shared by representatives, with retry-safe handling.
- Development verification is explicit and cannot be started as production authentication. Tokens, OTP values, and private verification contacts do not appear in published profile responses.
- The form supports height units, independent work location, named published contacts with WhatsApp availability, optional sibling summaries/children details, and source-qualified event IDs.
- Unknown, unanswered, zero, and not-disclosed states remain distinct. Event codes retain leading zeros. Summary counts do not create graph people.
- Client verification contacts are separate from published contact choices. A manager cannot edit a candidate's login identity.
- Existing demo data can migrate without losing saved profiles, pings, or family links.

## Release boundaries

The hosted website remains a fictional local-state demonstration during this phase. The development API is a separately runnable foundation for future client integration; it must not imply real SMS delivery or production account security. Native JavaScript/Hermes exports are build checks, not app-store releases.

The root GitHub repository is public. Private requirement notes and family source material stay local; the application and tests use fictional data. The Sites source checkout remains distinct from the GitHub repository, and releases use their respective supported workflows.

## Review record

- Integrated the SQLite-backed local API, memory-only session client adapter, and bilingual extended profile form. Historical event codes, names, and years are searchable with English or Hindi digits without merging duplicate codes.
- Independent review caught and resolved retained children details after withholding, inconsistent international contact-number validation, and missing event-ID search. Published contacts remain separate from verification identity and manager permissions.
- TypeScript checks passed. All 56 app tests and 29 server tests passed, including 15 independently authored integration regressions and 14 independent security tests. The security cases cover sender spoofing, private audiences, approval boundaries, OTP/session handling, request limits, and shared transactional quotas. A separate multi-connection concurrency test accepted exactly three of sixteen competing pings.
- The final web export and Android/iOS Hermes exports passed. Browser interaction could not be verified because the browser automation host was unavailable; native exports do not establish device behavior or app-store readiness.
- GitHub CI uses locked dependencies and checks TypeScript, app tests, server tests, and web export. The release engineer reviewed the public-source allowlist and excluded private source notes, family biodatas, credentials, databases, and build artifacts.

The API is deliberately loopback-only development software. Development OTPs do not send SMS or prove real ownership of a telephone number. The website still uses local demo state; the HTTP adapter is exercised by integration tests and is not automatically connected to the UI. Provider-backed authentication, assisted publication/approval as one transaction, hosted durable files, durable family-network records, and production operations remain the next integration work.
