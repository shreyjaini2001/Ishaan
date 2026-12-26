# Phase seven: biodata designs and one selected download

Candidates can create a PDF from their saved profile in either Hindi or English, choose a Classic or Modern layout, review the result privately, and explicitly select it as their profile's biodata. Their original uploaded PDF remains available. Other eligible members see a single download, whichever document the candidate selected.

## Candidate journey

In the local connected app, open **My profiles → Manage photos & biodata** as the candidate. Choose a design and document language, generate the draft, download it to review the text and layout, then confirm the review and select it for the profile. The document language is independent of the interface language. An uploaded original can be selected again, or the selected download can be withdrawn.

Generation uses the saved profile and its first personal photo. It does not import a historical biodata, identify anyone in a photo, translate a person's name by guesswork, or create family-network links. Hindi name fields are used when supplied; otherwise the original spelling is retained. Blank optional fields are omitted. Account verification contacts are not document contacts: the document uses explicitly published profile contacts.

## Sharing and revisions

- Only the candidate owner can generate, choose or withdraw a document. Full managers retain their existing photo/profile editing permissions without gaining access to private biodata drafts.
- Generating another draft does not replace the selected document. Profile edits also do not rewrite a PDF already shared.
- A changed profile or primary photo makes an earlier generated draft stale. Regenerate and review it before selecting it. The previously selected snapshot remains available until the candidate explicitly replaces or withdraws it.
- Nonowners cannot download an unselected original or private generated draft, even when they know the file identifier. Every download checks current profile visibility and authentication.
- The candidate can delete an unselected private alternative separately from withdrawing the shared download. The confirmation names the document being deleted.
- Storage keeps the uploaded original, latest generated draft and, when different, the selected generated snapshot. Retention is bounded; deleting or withdrawing the selected file never silently selects another one.

## API contract

| Route | Input and result |
| --- | --- |
| `POST /api/profiles/:id/biodata/generate` | `{template: "classic" \| "modern", language: "en" \| "hi"}`; creates a private generated draft and returns the media manifest |
| `POST /api/profiles/:id/biodata/select` | `{fileId: string \| null}`; selects a reviewed file or withdraws the download, returning the media manifest |
| `GET /api/profiles/:id/media` | Existing photos plus the single selected `biodata`; the owner also receives `biodataOptions.uploaded` and `biodataOptions.generated` |
| `GET /api/profiles/:id/media/:fileId` | Existing authenticated download route, including authorized generated documents |

Generated metadata records design, language, creation date and whether the source has changed. Existing uploaded documents retain their identifiers and selection during the schema-10 migration. Generation and selection recheck authority and source state at the write boundary.

## Scope

Generation runs in the local connected service and is shared by the web and native interfaces. The remotely shared static demo does not have a public backend. Development verification remains explicitly labeled; production authentication, storage, deployment, OCR and mobile store releases remain separate work. Native bundle export does not constitute physical-device verification.

## Verification

Validated on 26 December 2026:

- TypeScript check and all 178 app/domain/session tests passed.
- All 233 server tests passed, including independent authorization, private-alternative visibility, selection, deletion, stale-source and render-boundary checks.
- Web, Android and iOS bundle exports passed. The PDF engine remains server-side.
- Nine renderer tests cover both designs/languages, all Hindi seed profiles, rounded height, portrait validation, field allowlists, linked social profiles and long-page bounds. All 22 sample pages were visually inspected, including two nine-page overflow examples.
- The local schema-9 database was backed up and migrated to schema 10. Integrity and foreign-key checks passed; all 31 existing tables retained their row counts.

Fictional profiles and images are used throughout; private family biodatas are not public test fixtures. Browser control was unavailable, so interactive browser and physical-device verification remain outstanding. Automated HTTP checks and PDF raster inspection do not replace those checks.
