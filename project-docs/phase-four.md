# Phase four: photos and biodata review

Connected Ishaan profiles can now show a gallery of uploaded photos and offer the original biodata PDF for download. A separate review step can suggest draft fields from the text of a PDF before a candidate saves their profile. These journeys use the local development service and the shared Hindi and English screens.

## Try it locally

1. From `apps/ishaan`, start `npm run server:dev` and `npm run web` in separate terminals. On the local site, open **Settings → Connect to local service**. Sign in using a fictional candidate from the [API guide](../apps/ishaan/server/README.md) and the code shown by the local service.
2. Start or edit a candidate profile and choose a synthetic PDF with readable labels such as `Candidate name: Sample Candidate`, `Date of birth: 1998-06-12`, `Height: 165 cm`, or `Current city: Pune`. Review each suggestion, select the ones to apply, and correct them in the form before saving. Dates expressed ambiguously and conflicting values are left for manual entry. This action does not attach the document.
3. After saving, open **My profiles → Manage photos & biodata**. Add photos, choose the main photo, or remove a photo. The candidate can choose a PDF and confirm that the original is ready to share. Opening the profile from another eligible account shows the gallery and download. Since the PDF is shared as supplied, the candidate should review the entire document before attaching it.

## Permissions and limits

- Eligible members see files on active profiles. The candidate and currently approved representatives can also see their own paused or closed profile. The candidate and approved full managers can manage photos. The candidate controls which original PDF is shared.
- SQLite schema 3 adds the album and biodata without replacing existing profile, bookmark, approval or interest data. Gallery order and replacement are transactional. Each profile holds up to five JPEG/PNG photos, at 2 MiB per file, and one PDF, at 5 MiB. The service resizes and re-encodes the photos as JPEG and strips their source metadata.
- PDF review suggests only explicitly labeled name, birth date, height, residence and work cities, education, occupation, company, and parents' names. It does not set verification contacts, identity IDs, eligibility, publication status, or family-network links. A scan or unsupported layout can use manual entry. OCR and photographed-form import are deferred.
- File data is fetched on demand in the signed-in session. Account changes and known access changes discard stale responses, including responses for an earlier profile search. The original PDF remains in the local database only when deliberately attached. The hosted Site remains a fictional demo.

The local service is for fictional testing. Provider-backed verification, production file storage and backup, malware screening, and physical device testing are still needed for a member release.

## Verification

TypeScript and all 139 automated tests passed, including 79 app tests and 60 server tests. Independent tests verified file authorization across pauses, revocations and account changes, retained bookmarks during migration, safe PDF suggestions, and gallery order after a restart. Review caught and fixed races where old requests could restore a profile after access changed or leave private data in view after session expiry.

The web export and Android/iOS Hermes bundle exports completed. Chrome opened the hosted demo and the local connected build. The local check switched between two gallery photos, switched the interface to Hindi, confirmed sign-out hid the profile, and downloaded a synthetic PDF that matched the original byte for byte. Native picker and sharing behavior remain unverified on physical devices.
