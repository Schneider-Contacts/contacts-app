// Run with node --test tests/intern-publication-month.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { inferMonthYear } = require("../intern-import.js");

const december = "2026-12-23T10:00:00Z";
const january = "2027-01-04T10:00:00Z";
const publish = (name, tables = [], instant = december) =>
  inferMonthYear(name, tables, new Date(instant), { requireMonth: true });

for (const [label, expected, now = december] of [
  ["סטאזרים ינואר", "2027-01"],
  ["interns_JANUARY", "2027-01"],
  ["דצמבר", "2026-12", january],
  ["December", "2026-12", january],
  ["דצמבר", "2026-12"],
  ["נובמבר", "2026-11"],
  ["פברואר", "2027-02", january],
  ["ינואר 2026", "2026-01"],
  ["January_2028", "2028-01"],
  ["דצמבר 2027", "2027-12", january],
  ["עותק של סטאזרים אוגוסט1 2026", "2026-08"],
  ["2027_1", "2027-01"],
  ["02-2026", "2026-02"],
  ["31.12.2026", "2026-12"],
  ["2027-01-31", "2027-01"],
  ["ינואר 2027 January 2027", "2027-01"],
  ["ינואר פברואר", ""],
  ["ינואר 2026 2027", ""],
  ["2027-01 2027-02", ""],
  ["דצמבר 2026-01", ""],
  ["ינואר 27", ""],
  ["2026-13", ""],
  ["00-2026", ""],
  ["ינואר 1999", ""],
  ["ינואר 2100", ""],
  ["2026", ""],
  ["ללא חודש", ""],
  ["טיפול נמרץ ילדים", "", "2026-03-12T00:00:00Z"],
  ["maybe", "", "2026-05-12T00:00:00Z"],
  ["יוני", ""],
  ["פברואר", ""],
  ["ינואר", "", "invalid"],
  ["ינואר 2027", "2027-01", "invalid"]
]) {
  test(label + " at " + now, () => assert.equal(publish(label + ".xlsx", [], now), expected));
}

for (const [description, file, tables, expected] of [
  ["sheet name", "", [{ name: "שיבוץ ינואר" }], "2027-01"],
  ["title cell", "", [{ rows: [["שיבוץ ינואר 2028"]] }], "2028-01"],
  ["date cell", "", [{ rows: [["01.01.2027"]] }], "2027-01"],
  ["same date in different formats", "ינואר", [{ name: "2027-01" }], "2027-01"],
  ["conflicting sheets", "", [{ name: "ינואר" }, { name: "דצמבר" }], ""],
  ["conflicting title", "ינואר 2027", [{ rows: [["12/2026"]] }], ""],
  ["conflicting years", "ינואר 2027", [{ name: "January 2026" }], ""],
  ["unrelated year", "ינואר", [{ name: "ארכיון 2026" }], ""],
  ["no numeric pairing across cells", "", [{ rows: [[1, 2027]] }], ""],
  ["ignore roster dates", "ינואר", [{ rows: [
    ["שם", "טלפון", "תאריך"], ["מאי בדיקה", "0500000000", "31.12.2026"]
  ] }], "2027-01"],
  ["ignore headerless names", "ינואר", [{ rows: [["יוני בדיקה", 500000000]] }], "2027-01"],
  ["no date from name", "", [{ rows: [["מאי בדיקה", "0500000000"]] }], ""]
]) {
  test(description, () => assert.equal(publish(file, tables), expected));
}

// The same instant must yield the same suggestion regardless of the host TZ.
// An upcoming month two months away enters the permitted window at midnight.
for (const [instant, current, label, expected] of [
  ["2026-12-31T21:59:59.999Z", "2026-12", "פברואר", ""],
  ["2026-12-31T22:00:00.000Z", "2027-01", "פברואר", "2027-02"],
  ["2026-06-30T20:59:59.999Z", "2026-06", "אוגוסט", ""],
  ["2026-06-30T21:00:00.000Z", "2026-07", "אוגוסט", "2026-08"],
  ["2028-02-29T21:59:59.999Z", "2028-02", "אפריל", ""],
  ["2028-02-29T22:00:00.000Z", "2028-03", "אפריל", "2028-04"]
]) {
  test("Israel at " + instant, () => {
    assert.equal(inferMonthYear("roster.xlsx", [], new Date(instant)), current);
    assert.equal(publish(label, [], instant), expected);
  });
}
