import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSocialLink, normalizeProfileExtras, validateProfileExtras, safeProfileExtras } from "../src/profile-extras.mjs";
import { profilePayload } from "../src/connected-session.mjs";

const invalid = error => error?.code === "validation";
const base = () => ({
  socialLinks: { linkedin: "https://www.linkedin.com/in/example-member", instagram: "https://www.instagram.com/example.member", facebook: "https://www.facebook.com/example.member" },
  parentWork: { father: { type: "employed", role: "Example teacher", organization: "Example school" }, mother: { type: "business", role: "Example proprietor", organization: "Example studio" } },
  familyBusiness: { status: "yes", name: "Example enterprise", details: "Fictional stationery business." },
});

test("social profile normalization removes tracking and fragments and keeps only approved profile destinations", () => {
  for (const [platform, url, expected] of [
    ["linkedin", "https://linkedin.com/in/example-member/?trk=campaign#about", "https://www.linkedin.com/in/example-member"],
    ["instagram", "https://instagram.com/example.member/?igsh=campaign#about", "https://www.instagram.com/example.member"],
    ["facebook", "https://m.facebook.com/example.member?tracking=campaign#about", "https://www.facebook.com/example.member"],
    ["facebook", "https://facebook.com/profile.php?id=123456789&ref=campaign#about", "https://www.facebook.com/profile.php?id=123456789"],
  ]) assert.equal(normalizeSocialLink(platform, url), expected);
  for (const platform of ["linkedin", "instagram", "facebook"]) assert.equal(normalizeSocialLink(platform, ""), "");
});

test("all social platforms reject wrong schemes, host lookalikes, userinfo, ports, separators and invisible characters", () => {
  const hosts = { linkedin: "linkedin.com", instagram: "instagram.com", facebook: "facebook.com" };
  for (const [platform, host] of Object.entries(hosts)) {
    const path = platform === "linkedin" ? "in/example-member" : "example.member";
    const values = [
      `http://${host}/${path}`, `//${host}/${path}`, `javascript:alert(1)`, `data:text/html,example`,
      `https://${host}.evil.example/${path}`, `https://${host}@evil.example/${path}`, `https://evil.example@${host}/${path}`,
      `https://${host}:443/${path}`, `https://${host}:8443/${path}`, `https://${host}./${path}`, `https://www.${host}.evil.example/${path}`,
      `https://${host}\\@evil.example/${path}`, `https://${host}/${path}\\other`, `https://${host}/${path}%2fother`, `https://${host}/${path}%5cother`,
      `https://${host}/${path}%252fother`, `https://${host}/./${path}`, `https://${host}/foo/../${path}`, `https://${host}/%2e%2e/${path}`,
      `https://${host}/${path}\u0000`, `https://${host}/${path}\n`, `https://${host}/${path}\u202e`, `https://${host}/${path}\u2066`,
      `https://${host}/${path}\u200b`, `https://${host}/${path}\ud800`, `https://${host}/${path}%ZZ`, `https://${host}/ ${path}`,
    ];
    for (const value of values) assert.throws(() => normalizeSocialLink(platform, value), invalid, `${platform}: ${JSON.stringify(value)}`);
  }
  assert.throws(() => normalizeSocialLink("linkedin", "https://www.lınkedin.com/in/example-member"), invalid);
  assert.throws(() => normalizeSocialLink("instagram", "https://www.instagrаm.com/example.member"), invalid);
});

test("redirect, content, settings and malformed profile paths cannot become social buttons", () => {
  const forbidden = {
    linkedin: ["https://www.linkedin.com/redir/redirect?url=https://evil.example", "https://www.linkedin.com/feed", "https://www.linkedin.com/company/example", "https://www.linkedin.com/in/example/extra", "https://www.linkedin.com/in/"],
    instagram: ["https://www.instagram.com/p/example", "https://www.instagram.com/reel/example", "https://www.instagram.com/accounts/login", "https://www.instagram.com/direct/inbox", "https://l.instagram.com/?u=https://evil.example", "https://www.instagram.com/"],
    facebook: ["https://www.facebook.com/l.php?u=https://evil.example", "https://www.facebook.com/sharer.php?u=https://evil.example", "https://www.facebook.com/profile.php", "https://www.facebook.com/profile.php?id=", "https://www.facebook.com/profile.php?id=1&id=2", "https://www.facebook.com/profile.php?id=javascript:alert(1)", "https://www.facebook.com/profile.php?id=123%2f456", "https://www.facebook.com/"],
  };
  for (const [platform, values] of Object.entries(forbidden)) for (const value of values) assert.throws(() => normalizeSocialLink(platform, value), invalid, value);
  assert.throws(() => normalizeSocialLink("unknown", "https://www.linkedin.com/in/example-member"), invalid);
});

test("extras patch semantics preserve siblings, support explicit clearing and never restore non-applicable business details", () => {
  const previous = normalizeProfileExtras(base());
  const patch = normalizeProfileExtras({ socialLinks: { linkedin: "" }, parentWork: { mother: { role: "" } }, familyBusiness: { status: "unknown" } }, previous);
  assert.equal(patch.socialLinks.linkedin, ""); assert.equal(patch.socialLinks.instagram, previous.socialLinks.instagram);
  assert.deepEqual(patch.parentWork.father, previous.parentWork.father);
  assert.equal(patch.parentWork.mother.role, ""); assert.equal(patch.parentWork.mother.organization, "Example studio");
  assert.deepEqual(patch.familyBusiness, { status: "unknown", name: "", details: "" });
  assert.deepEqual(normalizeProfileExtras({ familyBusiness: { status: "yes" } }, patch).familyBusiness, { status: "yes", name: "", details: "" });
  assert.deepEqual(normalizeProfileExtras({}, previous), previous);
  assert.equal(base().familyBusiness.name, "Example enterprise");
});

test("validation rejects unknown nested data, type confusion and controls without mutating supplied values", () => {
  const invalidInputs = [
    { socialLinks: [] }, { socialLinks: { linkedin: 5 } }, { socialLinks: { linkedin: "", ownershipVerified: true } },
    { parentWork: [] }, { parentWork: { father: [] } }, { parentWork: { father: { type: "forged" } } }, { parentWork: { father: { income: 100 } } },
    { parentWork: { mother: { role: "hidden\u202etext" } } }, { familyBusiness: [] }, { familyBusiness: { status: "forged" } },
    { familyBusiness: { status: "yes", details: "hidden\u0000text" } }, { familyBusiness: { status: "yes", name: "x".repeat(5000) } },
  ];
  for (const input of invalidInputs) {
    const before = structuredClone(input); const result = validateProfileExtras(input);
    assert.equal(result.valid, false, JSON.stringify(input)); assert.ok(result.errors.length > 0); assert.deepEqual(input, before);
  }
});

test("legacy projection sanitizes each social destination independently and exposes only known extras fields", () => {
  const legacy = base();
  legacy.socialLinks = { linkedin: "https://evil.example/example", instagram: "https://www.instagram.com/example.member/?tracking=1", facebook: { unsafe: true }, privateToken: "fictional-secret" };
  legacy.parentWork.father.internalNote = "fictional-secret"; legacy.familyBusiness.internalNote = "fictional-secret";
  const safe = safeProfileExtras(legacy);
  assert.equal(safe.socialLinks.linkedin, ""); assert.equal(safe.socialLinks.facebook, "");
  assert.equal(safe.socialLinks.instagram, "https://www.instagram.com/example.member");
  assert.ok(!JSON.stringify(safe).includes("fictional-secret")); assert.ok(!JSON.stringify(safe).includes("evil.example"));
});

test("connected profile payload carries optional extras without carrying identity, staff or arbitrary nested fields", () => {
  const draft = { name: "Fictional Member", ...base(), staffRoles: ["matchmaker"], accountId: "forged", verified: true, token: "fictional-secret" };
  const payload = profilePayload(draft);
  assert.deepEqual(payload.socialLinks, normalizeProfileExtras(base()).socialLinks);
  assert.deepEqual(payload.parentWork, base().parentWork); assert.deepEqual(payload.familyBusiness, base().familyBusiness);
  for (const field of ["staffRoles", "accountId", "verified", "token"]) assert.ok(!Object.hasOwn(payload, field));
});

test("connected payload keeps a nested patch partial and sends explicit empty values only when requested", () => {
  const patch = profilePayload({ socialLinks: { linkedin: "" }, parentWork: { father: { role: "Updated fictional role" } }, familyBusiness: { name: "Updated fictional enterprise" } });
  assert.deepEqual(patch.socialLinks, { linkedin: "" });
  assert.deepEqual(patch.parentWork, { father: { role: "Updated fictional role" } });
  assert.deepEqual(patch.familyBusiness, { name: "Updated fictional enterprise" });
  const unrelated = profilePayload({ about: "An unrelated update." });
  for (const key of ["socialLinks", "parentWork", "familyBusiness"]) assert.ok(!Object.hasOwn(unrelated, key));
});
