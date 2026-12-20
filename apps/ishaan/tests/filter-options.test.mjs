import test from "node:test";
import assert from "node:assert/strict";
import { ageFilterOptions, heightFilterOptions, setFilterBound } from "../src/filter-options.mjs";

test("age dropdowns have bounded canonical values and localized labels", () => {
  const en = ageFilterOptions("en"), hi = ageFilterOptions("hi");
  assert.equal(en.length, 84);
  assert.deepEqual(hi.map((item) => item.value), en.map((item) => item.value));
  assert.equal(en[1].value, "18");
  assert.equal(en.at(-1).value, "100");
  assert.equal(hi.find((item) => item.value === "28").label, "२८ वर्ष");
  assert.equal(en[0].value, "");
});
test("height dropdowns retain exact cm while presenting whole feet and inches", () => {
  const en = heightFilterOptions("en", "152.4"), hi = heightFilterOptions("hi", "१५२.४");
  assert.deepEqual(hi.map((item) => item.value), en.map((item) => item.value));
  assert.equal(en.length, 133);
  assert.equal(en.find((item) => item.value === "152.4").label, "5 ft 0 in (152.4 cm)");
  assert.equal(hi.find((item) => item.value === "165").label, "५ फ़ीट ५ इंच (१६५ सेमी)");
  assert.ok(en.slice(1).every((item, index, items) => !index || Number(item.value) > Number(items[index - 1].value)));
  for (const bad of ["NaN", "Infinity", "99", "231", "<script>"]) assert.equal(heightFilterOptions("en", bad).length, 132);
});
test("changing filter bounds preserves unrelated filters and clears only contradictory opposite bounds", () => {
  const previous = { minAge: "25", maxAge: "30", minHeight: "152.4", maxHeight: "180", city: "Pune" };
  assert.deepEqual(setFilterBound(previous, "minAge", "३५"), { ...previous, minAge: "35", maxAge: "" });
  assert.deepEqual(setFilterBound(previous, "maxHeight", "150"), { ...previous, minHeight: "", maxHeight: "150" });
  assert.deepEqual(setFilterBound(previous, "maxHeight", "152.4"), { ...previous, maxHeight: "152.4" });
  assert.deepEqual(setFilterBound(previous, "minAge", ""), { ...previous, minAge: "" });
  assert.deepEqual(setFilterBound(previous, "minAge", "17"), { ...previous, minAge: "" });
  assert.equal(previous.minAge, "25");
  assert.equal(setFilterBound(previous, "city", "Other"), previous);
});
