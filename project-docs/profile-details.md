# Optional profile details and discovery controls

This increment adds optional professional/social links and family work information without expanding registration essentials. The same fields work in device demo and connected mode, with English/Hindi labels, validation, examples and profile display.

## Member experience

- Optional LinkedIn, Instagram and Facebook profile URLs appear as buttons on an active published profile only when present and valid. Empty/invalid legacy links are hidden. Web links open in a separate tab with `noopener noreferrer`; native links use the device's URL handler and report opening failures.
- Father and mother each have a work-type choice, role/occupation and employer/business name. Type can be unanswered, employed, business, retired, homemaker, not working, other or unknown.
- Family business is a separate unanswered/yes/no/unknown choice with optional name and details when yes. Changing away from yes clears its details. It never sets the candidate's occupation automatically.
- Minimum/maximum age and height use dropdowns. Ages range from 18 to 100; heights from 100 to 230 cm. Height labels show rounded whole feet/inches alongside centimetres; an exact current fractional filter value remains selectable. Setting a contradictory bound clears the opposite bound.
- Profiles allow five JPEG/PNG photos, up to 2 MiB per photo (displayed as 2 MB). Client checks count decoded bytes rather than base64 characters. The connected server independently validates and normalizes pixels, strips source metadata and enforces the count. Over-cap photo selections are explained without discarding existing images. The primary-photo and removal controls remain available.

## Data and authorization

The optional data groups are `socialLinks`, `parentWork` and `familyBusiness` inside the existing profile JSON; database schema stays at version 8. Nested updates preserve omitted platforms, parent fields and business fields; an explicit empty string clears that field. Unknown nested keys and invalid types are rejected atomically. Legacy projections sanitize invalid optional values independently so one malformed link cannot break a profile read.

Social URLs accept supported full HTTPS profile paths on exact provider domains. Tracking parameters/fragments are removed, except the numeric identifier needed by Facebook's `profile.php`. Profile-handle support is bounded to ASCII; LinkedIn company links, social posts/share links, redirects and arbitrary websites are not profile URLs. Validation checks the format and destination, not whether the account exists or belongs to the candidate. The app never fetches the destination during validation.

These fields use existing profile-edit permissions: candidates and approved full managers may edit; reader/restricted managers and unrelated staff do not gain editing rights. Adding social links does not grant access to private interest exchanges. Provider ownership verification and additional website types are outside this increment.

## Follow-up field work

Future optional form work includes birth time/place, separate community practice, freelance work category, structured addresses and education history, reviewed alternate-script names, and repeatable relatives with exact relationship and spouse context. Interface translation must not silently translate personal names or infer a relationship from a colloquial label.

Generated biodata templates remain planned. Members will choose a design/document language and explicitly select the uploaded original or generated version as the one profile download. Current connected mode shares one uploaded PDF; it does not generate bilingual designs or extract gallery photos from PDFs.

## Verification

Coverage includes nested patch preservation/clearing, persistence, demo/connected parity, malformed URL and legacy-data cases, editing permissions, delayed-request revocation, Hindi filter labels, fractional heights and the exact photo-byte boundary. On 20 December 2026, typecheck, all 155 application tests, all 178 server tests, web export and Android/iOS exports passed. Independent review contributed 14 optional-profile/security tests and found no unresolved issues.

The existing local development service was refreshed without a schema change; profile/account counts were preserved and health plus local web responses passed. The browser host remained unavailable, so this increment has no new interactive browser or physical-device verification. Bundle success is not a device interaction test. Production authentication and a hosted release are outside this increment.
