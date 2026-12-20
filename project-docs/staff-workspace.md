# Staff workspace and addressed matchmaker help

The connected local app supports a separate staff account without creating a matchmaking candidate. Staff sign in through the same explicitly simulated development verification flow as other accounts. No staff access is granted by a name, a signup choice, a published phone number, or the device-demo member switcher.

## Available roles

| Role | Workspace access | Boundary |
| --- | --- | --- |
| Catalogue reviewer | Review proposed parivaar names and spellings using the existing catalogue queue | Does not grant candidate management or access to private interests |
| Matchmaker | Read and resolve help requests addressed to this account | Cannot read requests addressed to other matchmakers or unrelated candidate conversations |

The **Admin workspace / प्रशासन कार्यक्षेत्र** displays only the roles returned by the service. It is a name for the staff workspace, not a universal permission to browse or edit every account. An account with both roles can open catalogue reviews and its addressed help queue. Staff without a candidate or approved family link retain setup membership, and are not required to create a candidate to do staff work.

## Review locally

1. Open the localhost website, then **Settings → Connect to local service**. Keep the local API address and sign in with a synthetic development number. The verification code appears on screen; no SMS is sent.
2. A separately provisioned staff account opens **Admin workspace**. Its role badges show the enabled duties. Open the catalogue and select **Review queue** to review names.
3. Other signed-in members, including accounts still setting up, can open **Matchmaker help**. Choose an enabled matchmaker by name, a topic, and a short request. The confirmation identifies the recipient and the audience before sending.
4. The selected matchmaker sees that request in the staff workspace and can resolve it with a short response. The requester can read the response in their own help-request history. Requests and responses allow up to 500 Unicode code points, including Hindi and line breaks.

Help requests are personal support exchanges between the requester and the selected matchmaker. They do not send an interest to a candidate, share a candidate's existing conversation, grant a representative relationship, or automatically expose sign-in contacts. The existing three-ping and mutual-interest reply rules are unchanged. Matchmaker applications, assignment/reassignment by a separate administrator, and sending introductions on behalf of candidates remain future work.

## Local operator provisioning

Create the account through development sign-in first. Grant each duty explicitly to its existing account ID:

```powershell
cd apps/ishaan
node server/catalogue-admin.mjs --dev-auth grant EXISTING_ACCOUNT_ID
node server/staff-admin.mjs --dev-auth grant EXISTING_ACCOUNT_ID
```

Use `revoke` in place of `grant` to remove a duty. Both commands accept `--db PATH` for an existing local database, reject production use, and record grants/revocations. There is no HTTP role-grant endpoint. Personal operator accounts and their contact details belong only in the ignored local database, never in public seed data or source files.

Refresh the signed-in workspace after changing roles. Removing matchmaker access immediately removes the account from recipient choices and blocks its assigned queue and resolution writes, including retries. Requesters retain access to their own earlier requests and responses.

## Service contract

Schema 8 preserves the existing data and adds matchmaker grants, role history, and addressed support requests. `/api/me` includes `staffRoles` containing the enabled `catalogue_reviewer` and/or `matchmaker` roles; existing membership and representation rules remain separate.

| Route | Purpose |
| --- | --- |
| `GET /api/support/matchmakers` | Signed-in recipient list containing only enabled matchmaker account IDs and names |
| `GET /api/support/requests` | Requester's own history, paginated with `limit` and `offset` |
| `POST /api/support/requests` | `{matchmakerId,topic,body}` with an idempotency key; topic is `introduction`, `profile`, `catalogue`, or `other` |
| `GET /api/staff/requests` | Currently authorized matchmaker's addressed requests, with `limit` and `offset` |
| `POST /api/staff/requests/:id/resolve` | `{note}` with an idempotency key; only the selected currently authorized matchmaker |

Each request contains its ID, requester and matchmaker `{id,name}`, topic, body, `open`/`resolved` status, resolution, and millisecond timestamps. Reads apply the audience filter before pagination. Mutations recheck authentication, role and audience inside a transaction. The local limits are ten new requests per requester per fifteen minutes, twenty open requests per requester, and sixty resolutions per matchmaker per fifteen minutes. Retrying a confirmed operation with its original key does not consume another allowance.

This remains local development authentication. Production verification, recovery, hosted staff access and external notification delivery are not enabled by this increment.

## Verification

Typechecking, application and server regression tests, a real client-to-API staff journey, and web/Android/iOS bundle exports passed. Independent tests cover request audiences, role and session revocation during streamed writes, retry safety, quotas, concurrent resolution, migration preservation, and stale private responses after account switching. Browser visual verification was unavailable because the browser-access host was disconnected; physical-device testing remains outstanding.
