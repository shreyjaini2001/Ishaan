import test from "node:test";
import assert from "node:assert/strict";
import * as d from "../src/domain.mjs";
import { exampleBiodata } from "../src/biodata.mjs";
const initial = () => d.createInitialState();
const as = (s, id, candidate) => ({
  ...s,
  activeAccountId: id,
  representedCandidateId: candidate ?? d.representedOptions(s, id)[0]?.id ?? "",
});
const ping = (s, id = "first", recipientId = "ananya") =>
  d.sendPing(s, {
    requestId: id,
    recipientId,
    toCandidateId: "ISH-1002",
    templateId: "interest",
  });

test("outreach records retain names and relationships after later profile edits", () => {
  const sent = ping(as(initial(), "suresh"), "snapshot", "neeta");
  const edited = d.updateProfile(as(sent, "aarav"), "ISH-1001", {
    name: "Changed candidate name",
  });
  assert.equal(edited.pings[0].senderName, "Suresh Jain");
  assert.equal(edited.pings[0].relation, "father");
  assert.equal(edited.pings[0].fromCandidateName, "Aarav Jain");
  assert.equal(edited.pings[0].recipientName, "Neeta Jain");
  assert.equal(edited.pings[0].recipientRelation, "mother");
  assert.equal(edited.pings[0].toCandidateName, "Ananya Jain");
});

test("private exchanges remain hidden from full and reader managers on both sides", () => {
  const s = ping(initial());
  assert.deepEqual(d.visiblePings(s, "suresh"), []);
  assert.deepEqual(d.visiblePings(s, "rekha"), []);
  assert.deepEqual(d.visiblePings(s, "neeta"), []);
  assert.equal(d.visiblePings(s, "aarav").length, 1);
  assert.equal(d.visiblePings(s, "ananya").length, 1);
});
test("candidate can see representative exchanges, unrelated managers cannot", () => {
  const s = ping(as(initial(), "suresh"), "father-ping", "neeta");
  assert.equal(d.visiblePings(s, "aarav").length, 1);
  assert.equal(d.visiblePings(s, "ananya").length, 1);
  assert.equal(d.visiblePings(s, "suresh").length, 1);
  assert.equal(d.visiblePings(s, "neeta").length, 1);
  assert.equal(d.visiblePings(s, "rekha").length, 0);
  assert.equal(s.pings[0].relation, "father");
});
test("three-ping quota is shared across senders and recipients, with a separate opposite-side allowance", () => {
  let s = ping(initial(), "1");
  s = ping(as(s, "suresh"), "2", "neeta");
  s = ping(as(s, "aarav"), "3", "ananya");
  assert.equal(d.quotaUsed(s, "ISH-1001", "ISH-1002"), 3);
  assert.throws(() => ping(as(s, "suresh"), "4", "neeta"), /quota/);
  s = d.sendPing(as(s, "ananya"), {
    requestId: "reply",
    recipientId: "aarav",
    toCandidateId: "ISH-1001",
    templateId: "call",
  });
  assert.equal(d.quotaUsed(s, "ISH-1002", "ISH-1001"), 1);
});
test("a retried request is idempotent even at the quota limit", () => {
  let s = ping(initial(), "1");
  s = ping(s, "2");
  s = ping(s, "3");
  assert.equal(ping(s, "3").pings.length, 3);
});
test("reader cannot send, edit or upgrade their grant", () => {
  const s = as(initial(), "rekha");
  assert.throws(() => ping(s), /permission/);
  assert.throws(
    () => d.updateProfile(s, "ISH-1001", { job: "changed" }),
    /permission/,
  );
  assert.throws(() => d.decideGrant(s, "g2", "full"), /permission/);
});
test("a manager cannot approve their own access, revoke another grant, or close the candidate profile", () => {
  const s = as(initial(), "suresh");
  assert.throws(() => d.decideGrant(s, "g1", "full"), /permission/);
  assert.throws(
    () => d.decideGrant(s, "g2", "reader", "revoked"),
    /permission/,
  );
  assert.throws(
    () => d.updateProfile(s, "ISH-1001", { status: "closed" }),
    /permission/,
  );
});
test("full manager can edit ordinary fields while keeping the permanent profile ID", () => {
  const s = d.updateProfile(as(initial(), "suresh"), "ISH-1001", {
    id: "NEW",
    job: "Architect",
  });
  assert.equal(s.profiles[0].id, "ISH-1001");
  assert.equal(s.profiles[0].job, "Architect");
});
test("pending representative gains no delegated access until candidate approves", () => {
  let s = d.requestManager(initial(), {
    name: "Demo uncle",
    relation: "mama",
    level: "restricted",
    candidateId: "ISH-1001",
    phone: "+91 00000 00100",
    verified: true,
  });
  const g = s.grants.at(-1);
  assert.throws(() => ping(as(s, g.accountId, "ISH-1001")), /permission/);
  s = d.decideGrant(s, g.id, "restricted");
  assert.equal(ping(as(s, g.accountId, "ISH-1001")).pings.length, 1);
});
test("candidate must exist and representative must complete demo verification", () => {
  assert.throws(
    () =>
      d.requestManager(initial(), {
        name: "Parent",
        relation: "father",
        level: "full",
        candidateId: "missing",
        phone: "1234567890",
        verified: true,
      }),
    /invalid/,
  );
  assert.throws(
    () =>
      d.requestManager(initial(), {
        name: "Parent",
        relation: "father",
        level: "full",
        candidateId: "ISH-1001",
        phone: "1234567890",
        verified: false,
      }),
    /invalid/,
  );
});
test("revocation stops future sending while preserving past attribution", () => {
  let s = ping(as(initial(), "suresh"), "1");
  s = d.decideGrant(as(s, "aarav"), "g1", "full", "revoked");
  assert.throws(() => ping(as(s, "suresh", "ISH-1001"), "2"), /permission/);
  assert.equal(s.pings[0].senderName, "Suresh Jain");
  assert.equal(s.pings[0].relation, "father");
});
test("recipient must belong to the target profile and self-outreach is rejected", () => {
  assert.throws(() => ping(initial(), "1", "kavya"), /recipient/);
  assert.throws(
    () =>
      d.sendPing(initial(), {
        requestId: "x",
        recipientId: "aarav",
        toCandidateId: "ISH-1001",
        templateId: "interest",
      }),
    /invalid/,
  );
});
test("declining closes further outreach in both directions", () => {
  let s = ping(initial());
  s = d.respond(as(s, "ananya"), "first", "declined");
  assert.throws(() => ping(as(s, "aarav"), "next"), /closed/);
  assert.throws(
    () =>
      d.sendPing(as(s, "ananya"), {
        requestId: "other",
        recipientId: "aarav",
        toCandidateId: "ISH-1001",
        templateId: "call",
      }),
    /closed/,
  );
});
test("only recipient or their candidate may respond, never unrelated full manager", () => {
  const s = ping(initial());
  assert.throws(
    () => d.respond(as(s, "suresh"), "first", "interested"),
    /permission/,
  );
  assert.throws(
    () => d.respond(as(s, "neeta"), "first", "interested"),
    /permission/,
  );
});
test("accepted interests cannot be changed by revoked or reader recipients, or while the target is paused", () => {
  for (const restriction of ["revoked", "reader", "paused"]) {
    let state = ping(as(initial(), "suresh"), `accepted-${restriction}`, "neeta");
    const pingId = state.pings[0].id;
    state = d.respond(as(state, "neeta"), pingId, "interested");
    state = restriction === "paused"
      ? d.updateProfile(as(state, "ananya"), "ISH-1002", { status: "paused" })
      : d.decideGrant(as(state, "ananya"), "g3", restriction === "reader" ? "reader" : "full", restriction === "revoked" ? "revoked" : "approved");
    const history = structuredClone({ pings: state.pings, responses: state.responses, blockedPairs: state.blockedPairs });
    for (const response of ["interested", "later", "declined"]) {
      assert.throws(() => d.respond(as(state, "neeta", "ISH-1002"), pingId, response), /permission/, `${restriction}: ${response}`);
      if (restriction === "paused") assert.throws(() => d.respond(as(state, "ananya"), pingId, response), /permission/);
      assert.deepEqual({ pings: state.pings, responses: state.responses, blockedPairs: state.blockedPairs }, history);
    }
    assert.equal(d.visiblePings(state, "neeta").length, 1, "former recipients retain historical access");
    if (restriction === "paused") state = d.updateProfile(as(state, "ananya"), "ISH-1002", { status: "active" });
    const answered = d.respond(as(state, "ananya"), pingId, "later");
    assert.equal(answered.responses[0].actorId, "ananya");
    assert.equal(answered.responses[0].response, "later");
    assert.deepEqual(answered.blockedPairs, []);
  }
});
test("paused profiles keep IDs and family nodes but cannot send or appear in discovery", () => {
  let s = d.updateProfile(initial(), "ISH-1001", { status: "paused" });
  assert.equal(s.profiles[0].id, "ISH-1001");
  assert.ok(s.nodes.find((n) => n.id === "ISH-1001"));
  assert.throws(() => ping(s), /inactive/);
  s = as(s, "ananya");
  assert.ok(!d.searchProfiles(s, {}).find((p) => p.id === "ISH-1001"));
});
test("birthdays are computed without a year-only age approximation", () => {
  assert.equal(d.ageAt("1998-12-01", new Date("2026-11-29T00:00:00Z")), 27);
  assert.equal(d.ageAt("1998-11-29", new Date("2026-11-29T00:00:00Z")), 28);
});
test("aliases resolve only approved community spellings", () => {
  assert.equal(d.canonicalSamaj("  PORWAAD  "), "Porwad");
  assert.equal(d.canonicalSamaj("Parwar"), null);
});
test("English and Hindi search produce equivalent supported filters", () => {
  assert.deepEqual(
    d.parseQuery("women in Pune aged 25–30").filters,
    d.parseQuery("पुणे में 25–30 साल की महिला").filters,
  );
  assert.equal(d.parseQuery("wealthy women in Pune").unparsed, "wealthy");
  assert.equal(d.parseQuery("salary above 30 lakh").unsupported, true);
});
test("search supports exact ID, former ID, name, branch, status and numeric height", () => {
  const s = initial();
  assert.equal(d.searchProfiles(s, {}, "ISH-1002")[0].name, "Ananya Jain");
  assert.equal(d.searchProfiles(s, {}, "54")[0].id, "ISH-1002");
  assert.equal(
    d.searchProfiles(s, { family: "Baraslay", city: "Pune" }).length,
    1,
  );
  assert.equal(
    d.searchProfiles(s, { marital: "divorced" })[0].name,
    "Rhea Jain",
  );
  assert.ok(
    d.searchProfiles(s, { minHeight: 170 }).every((p) => p.height >= 170),
  );
});
test("same former WhatsApp number never overwrites a distinct candidate", () => {
  const s = initial();
  s.profiles[2].formerId = "54";
  assert.equal(d.searchProfiles(s, {}, "54").length, 2);
});
test("family path includes each precise intermediate relationship and reverses correctly", () => {
  const s = initial();
  assert.deepEqual(
    d.findPath(s, "ISH-1001", "ISH-1002").map((e) => e.label),
    ["mother", "brother", "wife", "sister", "daughter"],
  );
  assert.equal(d.findPath(s, "ISH-1002", "ISH-1001").at(-1).label, "son");
});
test("social links are opt-in and never mislabeled as kinship", () => {
  const s = initial();
  assert.equal(d.findPath(s, "ISH-1001", "ISH-1006"), null);
  const path = d.findPath(s, "ISH-1001", "ISH-1006", { social: true });
  assert.equal(path.at(-1).kind, "social");
});
test("reported relationships are excluded until explicitly included", () => {
  let s = d.addRelationship(initial(), {
    from: "ISH-1001",
    to: "ISH-1003",
    relation: "sister",
  });
  assert.equal(d.findPath(s, "ISH-1001", "ISH-1003"), null);
  assert.equal(
    d.findPath(s, "ISH-1001", "ISH-1003", { reported: true })[0].status,
    "reported",
  );
});
test("self links, duplicate edges and ancestry cycles are rejected", () => {
  assert.throws(
    () =>
      d.addRelationship(initial(), {
        from: "ISH-1001",
        to: "ISH-1001",
        relation: "father",
      }),
    /invalid/,
  );
  assert.throws(
    () =>
      d.addRelationship(initial(), {
        from: "ISH-1001",
        to: "mother1",
        relation: "mother",
      }),
    /duplicate/,
  );
  const s = initial();
  s.edges.push(
    {
      id: "desc1",
      from: "ISH-1003",
      to: "ISH-1004",
      forward: "father",
      reverse: "daughter",
      kind: "family",
      status: "confirmed",
    },
    {
      id: "desc2",
      from: "ISH-1004",
      to: "ISH-1001",
      forward: "father",
      reverse: "daughter",
      kind: "family",
      status: "confirmed",
    },
  );
  assert.throws(
    () =>
      d.addRelationship(s, {
        from: "ISH-1001",
        to: "ISH-1003",
        relation: "father",
      }),
    /cycle/,
  );
});
test("candidate creation requires reviewed essentials, demo verification and a primary image choice", () => {
  const empty = { name: "Test", dob: "1999-01-01" };
  assert.ok(d.validateDraft(empty).includes("verify"));
  assert.ok(d.validateDraft(empty).includes("photo"));
  assert.throws(() => d.createCandidate(initial(), empty));
});
test("new candidates receive permanent distinct IDs and separate account identities", () => {
  const draft = {
    name: "Test Person",
    dob: "1999-01-01",
    gender: "female",
    marital: "never",
    city: "Pune",
    education: "B.A.",
    work: "studying",
    phone: "+91 00000 00100",
    verified: true,
    primaryDemo: true,
    contacts: [{ name:"Test Parent", relation:"father", phone:"+91 00000 00200", preferred:true, whatsapp:false }],
  };
  const s = d.createCandidate(initial(), draft);
  assert.equal(s.profiles.at(-1).id, "ISH-1008");
  assert.equal(s.accounts.at(-1).candidateId, "ISH-1008");
  assert.equal(s.activeAccountId, s.accounts.at(-1).id);
  assert.equal(s.nextId, 1009);
  assert.equal(s.accounts.at(-1).verificationPhone,draft.phone);
  assert.equal(s.profiles.at(-1).phone,undefined);
  assert.equal(s.profiles.at(-1).contacts[0].phone,"+91 00000 00200");
});

test("managers cannot modify candidate verification contacts or inject arbitrary profile fields",()=>{
  const s=as(initial(),"suresh");
  assert.throws(()=>d.updateProfile(s,"ISH-1001",{phone:"+91 00000 00300",verified:true}),/permission/);
  const edited=d.updateProfile(s,"ISH-1001",{company:"New company",admin:true,verificationPhone:"+91 00000 00300"});
  assert.equal(edited.profiles[0].company,"New company");
  assert.equal(edited.profiles[0].admin,undefined);
  assert.equal(edited.profiles[0].verificationPhone,undefined);
  assert.equal(edited.accounts[0].verificationPhone,s.accounts[0].verificationPhone);
});

test("version one migration preserves activity without claiming a family contact as login identity",()=>{
  const s=ping(initial());s.version=1;s.profiles[0].phone="+91 00000 00300";delete s.accounts[0].verificationPhone;
  const migrated=d.migrateState(s);
  assert.equal(migrated.version,d.SCHEMA_VERSION);
  assert.equal(migrated.pings.length,1);
  assert.deepEqual(migrated.saved,s.saved);
  assert.equal(migrated.profiles[0].phone,undefined);
  assert.equal(migrated.accounts[0].verificationPhone,undefined);
  assert.equal(migrated.profiles[0].contacts[0].preferred,true);
});

test("preferred published contact drives contact pings without exposing verification phone",()=>{
  let s=initial();
  s.profiles[0].contacts=[{name:"First",relation:"father",phone:"+91 00000 00001",preferred:false},{name:"Second",relation:"mother",phone:"+91 00000 00002",preferred:true}];
  s=d.sendPing(s,{requestId:"preferred",toCandidateId:"ISH-1002",recipientId:"ananya",templateId:"contact"});
  assert.equal(s.pings[0].contact.name,"Second");
  assert.notEqual(s.pings[0].contact.phone,s.accounts[0].verificationPhone);
});
test("unknown marital status is never assumed to mean never married; invalid dates are rejected", () => {
  const draft = {
    name: "Test",
    dob: "2000-02-31",
    gender: "female",
    marital: "",
    city: "Pune",
    education: "B.A.",
    work: "studying",
    phone: "1234567890",
    verified: true,
    primaryDemo: true,
  };
  assert.ok(d.validateDraft(draft).includes("marital"));
  assert.ok(d.validateDraft(draft).includes("dob"));
});
test("optional email requires separate demo verification", () => {
  const draft = {
    name: "Test",
    dob: "1999-01-01",
    gender: "female",
    marital: "never",
    city: "Pune",
    education: "B.A.",
    work: "studying",
    phone: "1234567890",
    verified: true,
    primaryDemo: true,
    email: "sample@example.com",
  };
  assert.ok(d.validateDraft(draft).includes("emailVerify"));
});
test("only the seeded demo steward can approve review items", () => {
  assert.throws(
    () => d.reviewRequest(initial(), "r1", "approved"),
    /permission/,
  );
  assert.equal(
    d.reviewRequest(as(initial(), "steward"), "r1", "approved").requests[0]
      .status,
    "approved",
  );
});
test("sample biodata is a valid structured PDF with a fictional label", () => {
  const pdf = exampleBiodata(initial().profiles[1]);
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.match(pdf, /FICTIONAL DEMO/);
  assert.ok(pdf.includes("Height: 5 ft 5 in \\(165 cm\\)"));
  assert.ok(exampleBiodata({ ...initial().profiles[1], height: null }).includes("Height: Unknown"));
  assert.ok(!exampleBiodata({ ...initial().profiles[1], height: null }).includes("Unknown cm"));
  assert.match(pdf, /startxref\n\d+\n%%EOF$/);
  const offset = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(offset, offset + 4), "xref");
});
