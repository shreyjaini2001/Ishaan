import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, parseQuery, searchProfiles } from "../src/domain.mjs";

test("Hindi search examples parse Devanagari age ranges and catalogue family labels", () => {
  const parsed = parseQuery("पुणे में २५–३० साल की महिला");
  assert.deepEqual(parsed.filters, { city: "Pune", gender: "female", minAge: 25, maxAge: 30 });
  assert.equal(parsed.unparsed, "");
  assert.equal(parseQuery("सत्तू परिवार").filters.family, "Sattu");
});

test("profiles can be found by displayed Hindi name, parent, occupation and degree without rewriting source", () => {
  const state = createInitialState();
  for (const query of ["अनन्या", "विनय जैन", "वास्तुकार", "बी.आर्क.", "ISH-१००२"])
    assert.ok(searchProfiles(state, {}, query).some((profile) => profile.id === "ISH-1002"), query);
  assert.equal(state.profiles.find((profile) => profile.id === "ISH-1002").name, "Ananya Jain");
  assert.ok(searchProfiles(state, { education: "वास्तुकला" }).some((profile) => profile.id === "ISH-1002"));
  assert.deepEqual(searchProfiles(state, { minAge: "२५", maxAge: "३०", minHeight: "१६०", maxHeight: "१८०" }),
    searchProfiles(state, { minAge: "25", maxAge: "30", minHeight: "160", maxHeight: "180" }));
});
