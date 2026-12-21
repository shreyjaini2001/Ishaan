import test from "node:test";
import assert from "node:assert/strict";
import { emptyProfileDetails, normalizeProfileDetails, safeProfileDetails, validateProfileDetails, profileDetailsInput, displayProfileName, displayParentName } from "../src/profile-details.mjs";
import { createInitialState, createCandidate, updateProfile, migrateState, parseQuery, searchProfiles, validateDraft } from "../src/domain.mjs";
import { profilePayload } from "../src/connected-session.mjs";
import { profileInput, searchInput } from "../server/validation.mjs";
import { fictionalPhoto } from "../server/test-fixtures/media.mjs";

const populated = () => ({
  nameHi: "कल्पित उम्मीदवार", fatherHi: "कल्पित पिता", motherHi: "कल्पित माता",
  birthDetails: { timeStatus: "approximate", time: "06:30", place: "Fictional Birth City" },
  communityDetails: { sect: "other", sectOther: "Member-described practice", gotra: "Member-entered lineage" },
  educationHistory: [{ id: "education-one", qualification: "B.Arch", specialization: "Architecture", institution: "Example institute", city: "Pune", year: "2020" }],
  addresses: [{ id: "address-one", purpose: "family", line1: "Fictional address", locality: "Example area", city: "Pune", district: "Pune", state: "Maharashtra", country: "India", pin: "411001" }],
  relatives: [{ id: "relative-one", relation: "mausi", relationDetails: "", name: "Fictional Relative", nameHi: "कल्पित रिश्तेदार", salutation: "dr", livingStatus: "unknown", spouseName: "Fictional Spouse", spouseNameHi: "", occupation: "Retired teacher", organization: "Example school", city: "Pune", originNote: "Member-reported branch description" }],
});
const rejects = (input, field) => assert.ok(validateProfileDetails(input).errors.includes(field), JSON.stringify(validateProfileDetails(input)));

test("optional profile details retain blank defaults and manually supplied Hindi spellings", () => {
  assert.deepEqual(normalizeProfileDetails(), emptyProfileDetails());
  assert.deepEqual(validateProfileDetails(emptyProfileDetails()), { valid: true, errors: [] });
  const source = populated(), result = normalizeProfileDetails(source);
  assert.deepEqual(result, source);
  assert.equal(displayProfileName({ name: "Uncatalogued Name", nameHi: source.nameHi }, "hi"), source.nameHi);
  assert.equal(displayProfileName({ name: "Uncatalogued Name" }, "hi"), "Uncatalogued Name");
  assert.equal(displayProfileName({ name: "English Name", nameHi: source.nameHi }, "en"), "English Name");
  assert.equal(displayParentName({ father: "Uncatalogued Parent", fatherHi: source.fatherHi }, "father", "hi"), source.fatherHi);
  assert.equal(displayParentName({}, "unknown", "hi"), "");
});

test("nested patches preserve siblings and lists replace only when explicitly supplied", () => {
  const previous = populated(), copy = structuredClone(previous);
  const result = normalizeProfileDetails({ nameHi: "", birthDetails: { place: "Another example city" }, communityDetails: { gotra: "" } }, previous);
  assert.equal(result.nameHi, "");
  assert.equal(result.birthDetails.time, "06:30");
  assert.equal(result.birthDetails.timeStatus, "approximate");
  assert.equal(result.communityDetails.sectOther, previous.communityDetails.sectOther);
  assert.deepEqual(result.relatives, previous.relatives);
  assert.deepEqual(normalizeProfileDetails({ relatives: [] }, previous).relatives, []);
  assert.deepEqual(normalizeProfileDetails({ birthDetails: { timeStatus: "unknown" } }, previous).birthDetails, { timeStatus: "unknown", time: "", place: previous.birthDetails.place });
  assert.deepEqual(previous, copy);
  rejects({ birthDetails: null }, "birthDetails");
  rejects({ relatives: null }, "relatives");
});

test("birth time, education year and country-specific postal formats remain explicit", () => {
  assert.equal(normalizeProfileDetails({ birthDetails: { timeStatus: "known", time: "०६:३०" } }).birthDetails.time, "06:30");
  for (const value of ["24:00", "6:30", "06:61", "06:30am"]) rejects({ birthDetails: { timeStatus: "known", time: value } }, "birthDetails.time");
  rejects({ birthDetails: { timeStatus: "known" } }, "birthDetails.time");
  const education = populated().educationHistory[0], address = populated().addresses[0];
  assert.equal(normalizeProfileDetails({ educationHistory: [{ ...education, year: "२०२०" }] }).educationHistory[0].year, "2020");
  for (const year of ["1899", "2101", "20", 2020]) rejects({ educationHistory: [{ ...education, year }] }, "educationHistory.0.year");
  for (const country of ["India", "INDIA", "in", "भारत"]) {
    assert.equal(normalizeProfileDetails({ addresses: [{ ...address, country, pin: "४११००१" }] }).addresses[0].pin, "411001");
    rejects({ addresses: [{ ...address, country, pin: "41101" }] }, "addresses.0.pin");
  }
  assert.equal(normalizeProfileDetails({ addresses: [{ ...address, country: "Canada", pin: "A1A 1A1" }] }).addresses[0].pin, "A1A 1A1");
  rejects({ addresses: [{ ...address, city: "" }] }, "addresses.0.city");
  rejects({ educationHistory: [{ ...education, qualification: "" }] }, "educationHistory.0.qualification");
});

test("row identity, size, relation detail and plain Unicode validation reject malformed writes", () => {
  const source = populated(), relative = source.relatives[0];
  rejects({ relatives: [relative, { ...relative }] }, "relatives.1.id");
  rejects({ relatives: [{ ...relative, id: "" }] }, "relatives.0.id");
  rejects({ relatives: [{ ...relative, relation: "other", relationDetails: "" }] }, "relatives.0.relationDetails");
  rejects({ relatives: [{ ...relative, name: "" }] }, "relatives.0.name");
  rejects({ relatives: [{ ...relative, accountId: "privileged" }] }, "relatives.0");
  rejects({ relatives: [{ ...relative, spouseName: "name\u202e" }] }, "relatives.0.spouseName");
  rejects({ nameHi: "text\nnew line" }, "nameHi");
  rejects({ nameHi: "x".repeat(121) }, "nameHi");
  rejects({ birthDetails: { identityConfirmed: true } }, "birthDetails");
  for (const [key, max] of [["educationHistory", 10], ["addresses", 5], ["relatives", 30]]) {
    rejects({ [key]: Array.from({ length: max + 1 }, (_, i) => ({ ...source[key][0], id: `row-${i}` })) }, key);
  }
});

test("safe legacy reads drop invalid rows and strip unknown authority fields", () => {
  const source = populated();
  const safe = safeProfileDetails({ ...source, nameHi: { unsafe: true }, birthDetails: { timeStatus: "known", time: "noon", place: "Example place" }, relatives: [null, { ...source.relatives[0], verified: true, candidateId: "ISH-1002" }, { ...source.relatives[0], id: "bad", name: "" }] });
  assert.equal(safe.nameHi, "");
  assert.deepEqual(safe.birthDetails, { timeStatus: "unknown", time: "", place: "Example place" });
  assert.equal(safe.relatives.length, 1);
  assert.equal("verified" in safe.relatives[0], false);
  assert.equal("candidateId" in safe.relatives[0], false);
  const state = createInitialState();
  state.profiles[0] = { ...state.profiles[0], ...source, educationHistory: "bad", relatives: [null] };
  const migrated = migrateState(state);
  assert.deepEqual(migrated.profiles[0].educationHistory, []);
  assert.deepEqual(migrated.profiles[0].relatives, []);
  assert.deepEqual(migrated.nodes, state.nodes);
  assert.deepEqual(migrated.edges, state.edges);
});

test("form payload, API and demo updates preserve optional descriptions without graph or authority effects", () => {
  const state = createInitialState(), previous = state.profiles[0], source = populated();
  const updated = updateProfile(state, previous.id, { ...source, work: "freelance" });
  assert.deepEqual(profileDetailsInput(updated.profiles[0]), source);
  assert.deepEqual(updated.nodes, state.nodes);
  assert.deepEqual(updated.edges, state.edges);
  assert.deepEqual(updated.grants, state.grants);
  assert.equal(updated.accounts.length, state.accounts.length);
  const partial = { birthDetails: { time: "07:15" }, communityDetails: { gotra: "" }, relatives: [] };
  const payload = profilePayload(partial);
  assert.deepEqual(payload.birthDetails, { time: "07:15" });
  assert.deepEqual(payload.communityDetails, { gotra: "" });
  assert.deepEqual(payload.relatives, []);
  assert.equal("educationHistory" in payload, false);
  const api = profileInput({ ...source, work: "freelance" }, previous);
  const patched = profileInput(partial, api);
  assert.equal(patched.birthDetails.timeStatus, "approximate");
  assert.equal(patched.birthDetails.time, "07:15");
  assert.equal(patched.birthDetails.place, source.birthDetails.place);
  assert.deepEqual(patched.relatives, []);
  assert.deepEqual(patched.educationHistory, source.educationHistory);
  assert.equal(patched.work, "freelance");
  assert.throws(() => profileInput({ relatives: [{ ...source.relatives[0], accountId: "other" }] }, previous), error => error.code === "validation");
  assert.throws(() => profileInput({ complexion: "disallowed" }, previous), error => error.code === "unknown_fields");
  const draft = { ...previous, ...source, name: "New Fictional Candidate", verified: true, phone: "+19995550901", primaryDemo: true };
  const created = createCandidate(state, draft);
  assert.deepEqual(profileDetailsInput(created.profiles.at(-1)), source);
  assert.equal(created.nodes.length, state.nodes.length + 1);
  assert.equal(created.edges.length, state.edges.length);
});

test("freelance filters and manually supplied Hindi names can be searched without inferred translations", () => {
  const state = createInitialState();
  state.profiles[1] = { ...state.profiles[1], work: "freelance", nameHi: "कल्पित नाम", fatherHi: "कल्पित पिताजी" };
  assert.equal(parseQuery("Show freelance profiles in Pune").filters.work, "freelance");
  assert.equal(parseQuery("फ्रीलांस").filters.work, "freelance");
  assert.equal(searchInput({ work: "freelance" }).filters.work, "freelance");
  assert.equal(searchProfiles(state, { work: "freelance" }).length, 1);
  assert.equal(searchProfiles(state, {}, "कल्पित नाम")[0].id, "ISH-1002");
  assert.equal(searchProfiles(state, {}, "कल्पित पिताजी")[0].id, "ISH-1002");
});

test("a draft can omit photos but publication needs a personal photo rather than a family photo", () => {
  const state = createInitialState();
  const draft = {
    name: "Fictional Minimum Candidate", dob: "1998-01-02", gender: "female", marital: "never",
    city: "Pune", education: "Graduate", work: "unknown", samaj: "Porwad",
    phone: "+19995550901", verified: true,
    contacts: [{ name: "Fictional Named Contact", relation: "self", phone: "+19995550901", preferred: true, whatsapp: false }],
  };
  assert.deepEqual(validateDraft(draft, { requirePhoto: false }), []);
  assert.throws(() => createCandidate(state, draft), /photo/);
  const uri = `data:image/png;base64,${fictionalPhoto().toString("base64")}`;
  const familyOnly = { ...draft, photoGallery: [{ id: "family-only", category: "family", uri, caption: "" }] };
  assert.throws(() => createCandidate(state, familyOnly), /photo/);
  const created = createCandidate(state, { ...draft, photos: [uri] }), candidate = created.profiles.at(-1);
  assert.equal(candidate.primaryDemo, false);
  assert.deepEqual(candidate.photos, [uri]);
  assert.equal(candidate.photoGallery[0].category, "personal");
  assert.deepEqual(profileDetailsInput(candidate), emptyProfileDetails());
  assert.equal(candidate.height, null);
  assert.equal(candidate.father, "Unknown");
  assert.equal(candidate.mother, "Unknown");
  assert.equal(candidate.family, "Unknown");
  const illustrated = updateProfile(created, candidate.id, { primaryDemo: true });
  assert.equal(illustrated.profiles.at(-1).primaryDemo, true);
  const cleared = updateProfile(illustrated, candidate.id, { primaryDemo: false });
  assert.equal(cleared.profiles.at(-1).primaryDemo, false);
});

test("demo gallery writes stay strict and family-only images never become candidate portraits", () => {
  const state = createInitialState(), uri = `data:image/png;base64,${fictionalPhoto().toString("base64")}`;
  const gallery = [{ id: "family-photo-one", uri, category: "family", caption: "Fictional family picture" }];
  const updated = updateProfile(state, "ISH-1001", { photoGallery: gallery, primaryDemo: false, status: "paused" });
  assert.deepEqual(updated.profiles[0].photoGallery, gallery);
  assert.deepEqual(updated.profiles[0].photos, []);
  assert.deepEqual(updated.nodes, state.nodes);
  assert.deepEqual(updated.edges, state.edges);
  assert.equal(updated.profiles[0].primaryDemo, false);
  assert.throws(() => updateProfile(updated, "ISH-1001", { status: "active" }), /photo/);
  for (const photoGallery of [null, [{ ...gallery[0], uri: "https://example.invalid/private-photo.png" }], [{ ...gallery[0], category: "portrait" }], [{ ...gallery[0], accountId: "claimed-person" }]]) {
    assert.throws(() => updateProfile(state, "ISH-1001", { photoGallery }), error => error.code === "validation");
  }
  const personal = updateProfile(state, "ISH-1001", { photos: [uri], primaryDemo: false });
  assert.equal(personal.profiles[0].photoGallery[0].category, "personal");
  assert.deepEqual(personal.profiles[0].photos, [uri]);
  const corrupted = structuredClone(updated);
  corrupted.profiles[0].photoGallery[0].uri = "javascript:invalid";
  assert.deepEqual(migrateState(corrupted).profiles[0].photoGallery, []);
  const cleared = updateProfile(updated, "ISH-1001", { photoGallery: [] });
  assert.deepEqual(cleared.profiles[0].photoGallery, []);
  assert.equal(cleared.profiles[0].primaryDemo, false);
});
