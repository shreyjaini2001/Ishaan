import test from "node:test";
import assert from "node:assert/strict";
import { emptyProfileExtras, normalizeSocialLink, normalizeProfileExtras, validateProfileExtras, safeProfileExtras } from "../src/profile-extras.mjs";
import { normalizeAdditionalProfileFields, validateAdditionalProfileFields } from "../src/profile-fields.mjs";
import { profilePayload } from "../src/connected-session.mjs";
import { createInitialState, updateProfile, migrateState } from "../src/domain.mjs";

const populated = () => ({
  socialLinks: { linkedin: "https://www.linkedin.com/in/example-profile", instagram: "https://www.instagram.com/example.profile", facebook: "https://www.facebook.com/example.profile" },
  parentWork: { father: { type: "retired", role: "Fictional teacher", organization: "Example school" }, mother: { type: "business", role: "Fictional owner", organization: "Example workshop" } },
  familyBusiness: { status: "yes", name: "Example family workshop", details: "Fictional example description." },
});

test("social profile links canonicalize approved exact hosts and retain only a Facebook profile identifier", () => {
  assert.equal(normalizeSocialLink("linkedin", " HTTPS://LINKEDIN.COM/in/Example-profile/?trk=public#about "), "https://www.linkedin.com/in/Example-profile");
  assert.equal(normalizeSocialLink("instagram", "https://instagram.com/Example.profile/?utm_source=test#bio"), "https://www.instagram.com/Example.profile");
  assert.equal(normalizeSocialLink("facebook", "https://m.facebook.com/Example.profile/?ref=public"), "https://www.facebook.com/Example.profile");
  assert.equal(normalizeSocialLink("facebook", "https://facebook.com/profile.php?ref=public&id=001234#about"), "https://www.facebook.com/profile.php?id=001234");
  for (const platform of ["linkedin", "instagram", "facebook"]) assert.equal(normalizeSocialLink(platform, ""), "");
});

test("form validation returns precise optional field paths without requiring any optional detail", () => {
  const fresh = emptyProfileExtras();
  assert.deepEqual(validateProfileExtras(fresh), { valid: true, errors: [] });
  fresh.parentWork.father.type = "retired";
  assert.equal(emptyProfileExtras().parentWork.father.type, "");
  const invalid = {
    socialLinks: { instagram: "https://www.instagram.com/reel/example" },
    parentWork: { father: { type: "invented", role: "x".repeat(121) } },
    familyBusiness: { status: "yes", details: "x".repeat(501) },
  };
  assert.deepEqual(validateProfileExtras(invalid).errors.sort(), ["socialLinks.instagram", "parentWork.father.type", "parentWork.father.role", "familyBusiness.details"].sort());
  assert.deepEqual(validateAdditionalProfileFields({ ...invalid, contacts: [], marital: "never" }, { requireContact: false }).sort(), validateProfileExtras(invalid).errors.sort());
});

test("nested partial details preserve the other parent and platform and explicit clearing stays narrow", () => {
  const previous = populated(), original = structuredClone(previous);
  const updated = normalizeProfileExtras({ socialLinks: { instagram: "" }, parentWork: { father: { organization: "New example school" } } }, previous);
  assert.equal(updated.socialLinks.instagram, "");
  assert.equal(updated.socialLinks.linkedin, previous.socialLinks.linkedin);
  assert.equal(updated.parentWork.father.type, "retired");
  assert.equal(updated.parentWork.father.role, previous.parentWork.father.role);
  assert.deepEqual(updated.parentWork.mother, previous.parentWork.mother);
  assert.deepEqual(updated.familyBusiness, previous.familyBusiness);
  assert.deepEqual(previous, original);
});

test("unanswered, no and unknown family business discard stale detail without inferring a candidate job", () => {
  for (const status of ["", "no", "unknown"]) {
    const result = normalizeProfileExtras({ familyBusiness: { status } }, populated());
    assert.deepEqual(result.familyBusiness, { status, name: "", details: "" });
    assert.equal("work" in result, false);
    const yesAgain = normalizeProfileExtras({ familyBusiness: { status: "yes" } }, result);
    assert.deepEqual(yesAgain.familyBusiness, { status: "yes", name: "", details: "" });
  }
  const normal = normalizeAdditionalProfileFields({ ...populated(), marital: "never", work: "employed", contacts: [] });
  assert.equal(normal.parentWork.mother.type, "business");
  assert.equal("work" in normal, false);
});

test("connected payload normalizes supplied details without inventing clearing values in a partial patch", () => {
  const social = profilePayload({ socialLinks: { linkedin: "https://linkedin.com/in/Example-Profile/?trk=test" } });
  assert.deepEqual(social.socialLinks, { linkedin: "https://www.linkedin.com/in/Example-Profile" });
  assert.equal("parentWork" in social, false);
  assert.equal("familyBusiness" in social, false);
  const parent = profilePayload({ parentWork: { mother: { organization: "  New example studio  " } } });
  assert.deepEqual(parent.parentWork, { mother: { organization: "New example studio" } });
  const business = profilePayload({ familyBusiness: { details: "  Updated\r\nexample description  " } });
  assert.deepEqual(business.familyBusiness, { details: "Updated\nexample description" });
  assert.deepEqual(profilePayload({ familyBusiness: { status: "no" } }).familyBusiness, { status: "no" });
  assert.throws(() => profilePayload({ socialLinks: { actorId: "someone-else" } }), error => error.code === "validation");
});

test("demo updates use the same merge rules and saved legacy links are safe when loaded", () => {
  let state = createInitialState();
  state = updateProfile(state, "ISH-1001", populated());
  state = updateProfile(state, "ISH-1001", { parentWork: { mother: { role: "New example role" } }, socialLinks: { facebook: "" } });
  const profile = state.profiles.find(item => item.id === "ISH-1001");
  assert.equal(profile.parentWork.mother.role, "New example role");
  assert.equal(profile.parentWork.mother.organization, "Example workshop");
  assert.equal(profile.parentWork.father.type, "retired");
  assert.equal(profile.socialLinks.facebook, "");
  assert.equal(profile.socialLinks.linkedin, populated().socialLinks.linkedin);
  profile.socialLinks.facebook = "javascript:alert(1)";
  profile.parentWork.father.organization = "Misleading\u202e name";
  const loaded = migrateState(state).profiles.find(item => item.id === "ISH-1001");
  assert.equal(loaded.socialLinks.facebook, "");
  assert.equal(loaded.socialLinks.linkedin, populated().socialLinks.linkedin);
  assert.equal(loaded.parentWork.father.organization, "");
  assert.equal(loaded.parentWork.father.role, "Fictional teacher");
  assert.deepEqual(safeProfileExtras({ socialLinks: [], parentWork: null, familyBusiness: "invalid" }), emptyProfileExtras());
});
