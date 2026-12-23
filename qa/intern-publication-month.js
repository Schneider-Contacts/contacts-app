// Isolated browser regression: actual app bundle, synthetic XLSX, no network or writes.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("../vendor/xlsx.full.min.js");
const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const appPath = html.match(/<script src="([^"?]*\bapp\.js)(?:\?[^"]*)?"/)[1];
const app = fs.readFileSync(path.join(root, appPath), "utf8");
assert.match(app, /\ninit\(\);\s*$/);

function workbook(name, sheet) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ["שם", "טלפון", "מחלקה"], ["מאי בדיקה", "0500000000", "מיון"],
    ["יוני בדיקה", "0500000001", "ילדים"]
  ]), sheet);
  return { name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" })) };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
  try {
    const page = await browser.newPage({ timezoneId: "America/Los_Angeles", locale: "he-IL" });
    page.setDefaultTimeout(4000);
    await page.route("**/*", route => route.abort());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-23T10:00:00Z"));
    await page.setContent(html.match(/<div id="monthlyInternsAdminModal"[\s\S]*?id="monthlyInternsAdminBody"[^>]*><\/div>/)[0]);
    for (const file of ["intern-import.js", "vendor/xlsx.full.min.js"]) {
      await page.addScriptTag({ path: path.join(root, file) });
    }
    await page.addScriptTag({ content: app.replace(/\ninit\(\);\s*$/, "") });
    await page.evaluate(() => {
      currentUserIsAdmin = true;
      db = {};
      firebaseApi = {};
      window.confirmations = [];
      requestAdminConfirmation_ = async ({ message }) => {
        confirmations.push(message);
        return false;
      };
      openMonthlyInternsAdmin_();
    });
    const month = page.locator("#internPublicationMonth");
    const submit = page.locator('button[onclick="publishMonthlyInterns_()"]');
    const upload = async (file, sheet = "שיבוץ") => {
      await page.locator("#monthlyInternsWorkbookInput").setInputFiles(workbook(file, sheet));
      await month.waitFor();
      assert.equal(await page.locator(".internPreviewRow").count(), 2);
    };
    const blocked = async () => {
      await submit.click();
      assert.equal(await month.inputValue(), "");
      assert.match(await page.locator(".internImportError").textContent(), /יש לבחור חודש/);
      assert.deepEqual(await page.evaluate(() => confirmations), []);
    };
    await upload("ינואר.xlsx");
    assert.equal(await month.inputValue(), "2027-01");
    await month.evaluate(field => { field.value = ""; }); // No change event, stale state.
    await blocked();
    await upload("שיבוץ.xlsx");
    assert.equal(await month.inputValue(), "");
    await blocked();
    await upload("ינואר 2027.xlsx", "דצמבר 2026");
    assert.equal(await month.inputValue(), "");
    await blocked();
    await month.fill("2027-02");
    await submit.click();
    const messages = await page.evaluate(() => confirmations);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /פברואר 2027/);
    assert.deepEqual(errors, []);
    console.log("PASS: January, cleared field, missing month, conflict, manual confirmation (cancelled).");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
