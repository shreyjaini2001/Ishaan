# Optional family photos and profile completion

The profile editor has a required Personal photos section and an optional Family / extra photos section. The dedicated family upload accepts either a family photo or another photo of the candidate. Its category describes the section, not who appears in the image. At least one personal photo is required before publication. A paused preparation can be saved before uploading that photo. An unpublished profile without a portrait uses a neutral placeholder. The first photo in Personal photos is the candidate's main photo; photos in Family / extra photos do not automatically become the portrait or satisfy that requirement.

Members can upload up to five photos in total across both sections, with a 2 MiB limit per JPEG/PNG image. They can add a plain-text caption of up to 160 characters, move photos earlier or later within their section, remove them, and choose a personal photo as the main portrait. A caption does not identify people or create family-network relationships. Existing personal photos retain their category and order when the local service migrates.

## Required and optional fields for owner review

Incomplete device drafts can be saved. Creating a complete profile requires the essentials below; connected publication also retains candidate verification, ownership, and approval checks. An optional field may be blank, but a supplied value must still be valid.

| Required essentials | Rule |
| --- | --- |
| Candidate's full name | Preserve the member's spelling; Hindi alternate spelling is optional |
| Date of birth | Explicit date; the prototype supports ages 18–100 and derives age |
| Gender | Explicit selection, never inferred from name or photo |
| Marital status | Explicit never married, divorced, or widowed selection |
| Current city | Current residence, distinct from birthplace and full addresses |
| Education summary | A supplied answer; detailed qualifications may follow |
| Work category | Employed, business, freelance, studying, homemaker, not working, other, or unknown |
| Samaj | Porwad for the initial community |
| Published contact | At least one named contact with a relationship and usable phone number; exactly one preferred contact |
| Personal photo | At least one personal image before publication; a family photo cannot satisfy this requirement |
| Verified candidate mobile | Separate from published family contacts; development OTP remains explicitly simulated |

| Optional information | Notes |
| --- | --- |
| Additional personal photos and family photos | One personal portrait is required for publication; all other photos and captions are optional. The dedicated family section also accepts another personal photo |
| Height | Centimetres or feet/inches; unknown can remain blank |
| Parents' names and Hindi spellings | No fake person record is created for an unknown name |
| Parivaar affiliations | Unknown allowed for each family branch |
| Job title, organization and work city | Work category is required; these descriptions can follow |
| Parent occupations and family business | Voluntary details; no household wealth score |
| Birth time, its precision and birthplace | Known/approximate time requires a valid time; unknown is supported |
| Jain practice/sect and gotra | Separate from Porwad samaj; not inferred from surname |
| Education history | Up to ten qualifications, with institution, specialization, city and year |
| Addresses | Up to five purpose-labeled addresses; share only intended details |
| Extended relatives | Up to thirty descriptive entries with precise relation, spouse name, work, city and origin notes |
| Other profile details | Optional sibling/children summaries, about text, social links, biodata and historical identifiers |
| Account email | Optional; verification is required if added to the account |

Once an optional education row is added, it needs a qualification. An address row needs its purpose and city. A relative row needs a name and precise relationship; “Other” also needs an explanation. Empty rows can be removed. These descriptive relatives and spouse names do not create graph nodes or confirmed relationship edges.

Hindi and English labels are provided. Members may enter reviewed Hindi spellings for candidate and parent names; absent translations retain the original name. The system does not invent translations or infer relationships from Hinglish text.

## Scope retained for later work

Automatic reviewed PDF/OCR extraction, designed biodata generation, and choosing one published download between an uploaded and generated document remain planned. Income, Manglik status and separate parent portraits remain undecided. This increment does not import private sample biodatas or publish real people.

Publication checks apply to every connected activation route, including approval-and-publish. Removing the last personal photo from an active profile is blocked; pause the profile first. Existing explicitly labeled fictional seed illustrations are accepted only as a preview exception, using trusted stored state that API clients cannot assign. New connected profiles must upload a personal image.

## Verification

The family/extra upload clarification changes bilingual labels and guidance only. Typecheck, all 168 app tests, 13 independently run gallery/publication tests, and web/Android/iOS exports passed. Full server runs encountered intermittent local port/network errors in different tests; all three affected tests passed when rerun individually. No server behavior or stored photo categories changed.

For the initial gallery increment, typecheck, all 168 app tests, all 199 server tests, and web/Android/iOS bundle exports passed. Independent security tests cover publication rollback, category limits, metadata validation, role/session changes during requests, and private reads. Independent UI source review covers bilingual labels, precise relatives, image display and publication guidance. The local schema-9 migration was backed up and verified with unchanged table counts and a successful SQLite integrity check.

Browser control was unavailable for this increment, so visual interaction and physical-device testing are not claimed. Native exports are bundles, not signed installable app releases. Authentication remains the explicitly labeled local development service; this increment does not connect live SMS or production providers.
