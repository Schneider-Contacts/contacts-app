// Optional companion to the Node tests. Same browser dependencies as qa/intern-publication-month.js.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), path = require('node:path');
const makeStore = require('./intern-firebase-double.cjs');
const root = path.resolve(process.env.ROSTER_ROOT || path.join(__dirname, '..'));
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const html = read('index.html');
const entry = html.match(/<script src="([^"?]*\bapp\.js)(?:\?[^"]*)?"/)[1];
const bundle = read(entry);
assert.match(bundle,/\ninit\(\);\s*$/);
const XLSX = require(path.join(root,'vendor/xlsx.full.min.js'));
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
  ['שם','טלפון','מחלקה'],['מאי בדיקה','0500000000','מיון'],['יוני בדיקה','0500000001','ילדים']
]),'שיבוץ');
const file = { name:'ינואר.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer:Buffer.from(XLSX.write(workbook,{type:'buffer',bookType:'xlsx'})) };
const markup = [
  html.match(/<div id="adminStatus"[^>]*><\/div>/)[0],
  html.match(/<div id="adminConfirmModal"[\s\S]*?\n<\/div>/)[0],
  html.match(/<div id="monthlyInternsAdminModal"[\s\S]*?\n<\/div>/)[0],
  html.match(/<section id="monthlyInternsView"[\s\S]*?<\/section>/)[0].replace(' hidden>','>')
].join('\n');
assert.doesNotMatch(markup,/<script/i);
if (process.argv.includes('--check-fixtures')) {
  assert.match(markup,/resolveAdminConfirmation_\(true\)/);
  assert.match(markup,/monthlyInternsWorkbookInput/);
  assert.match(markup,/monthlyInternsList/);
  assert.equal(XLSX.read(file.buffer).SheetNames[0],'שיבוץ');
  console.log('Fixture and markup preflight passed. No browser launched.');
  process.exit(0);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
  try {
    const context=await browser.newContext({serviceWorkers:'block',timezoneId:'America/Los_Angeles',locale:'he-IL'});
    const errors=[],requests=[];
    await context.route('**/*',route=>{requests.push(route.request().url());return route.abort()});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.clock.setFixedTime(new Date('2026-12-24T12:00Z'));
    await page.setContent('<style>.adminModal[aria-hidden="true"]{display:none}</style>'+markup);
    for(const src of ['intern-import.js','vendor/xlsx.full.min.js'])
      await page.addScriptTag({path:path.join(root,src)});
    await page.addScriptTag({content:bundle.replace(/\ninit\(\);\s*$/,'')});
    await page.addScriptTag({content:'window.makeTestStore = '+makeStore.toString()});
    await page.evaluate(async()=>{
      const check={ok(x){if(!x) throw Error('unexpected document')},equal(a,b){if(a!==b) throw Error('unexpected API argument')}};
      const {admin,december,november,firestore}=window.makeTestStore(check);
      window.rosterTest=firestore({active:december,previous:november});
      currentUserIsAdmin=true;currentAdminEmail=admin;db={};firebaseApi=rosterTest.api;
      renderAdminSystem_=()=>{};
      await loadAdminInternsData_();await loadCurrentMonthInterns_({force:true});openMonthlyInternsAdmin_();
    });
    const approve=async(label)=>{
      await page.locator('#adminConfirmActionBtn').waitFor();
      assert.ok((await page.locator('#adminConfirmMessage').textContent()).includes(label));
      await page.locator('#adminConfirmActionBtn').click();
    };
    const submit=async()=>{
      await page.locator('#monthlyInternsWorkbookInput').setInputFiles(file);
      await page.locator('#internPublicationMonth').waitFor();
      assert.equal(await page.locator('#internPublicationMonth').inputValue(),'2027-01');
      await page.locator('button[onclick="publishMonthlyInterns_()"]').click();
      await approve('ינואר 2027');
    };
    await page.evaluate(()=>{rosterTest.abort=true});
    await submit();await page.locator('.internImportError').waitFor();
    assert.equal(await page.evaluate(()=>rosterTest.commits),0);
    await page.evaluate(()=>{rosterTest.abort=false;openMonthlyInternsAdmin_()});
    await submit();await page.locator('.internImportSuccess').waitFor();
    assert.deepEqual(await page.evaluate(()=>[rosterTest.docs.active.monthKey,rosterTest.docs.previous.monthKey]),['2027-01','2026-12']);
    assert.equal(await page.locator('#monthlyInternsMonthLabel').textContent(),'דצמבר 2026');
    await page.locator('#monthlyInternsChooseMonth').click();
    assert.match(await page.locator('#monthlyInternsFreshnessHint').textContent(),/עתידי/);
    assert.equal(await page.locator('.monthlyInternItem').count(),2);
    await page.locator('#monthlyInternsCurrentMonth').click();
    await page.evaluate(()=>openMonthlyInternsAdmin_());
    await page.locator('button[onclick*="rollbackMonthlyInterns_"]').click();await approve('דצמבר 2026');
    await page.locator('#adminStatus.success').waitFor();
    assert.match(await page.locator('#monthlyInternsList').textContent(),/דנה בדיקה/);
    assert.deepEqual(await page.evaluate(()=>[rosterTest.docs.active.monthKey,rosterTest.docs.previous.monthKey,
      monthlyInternsState.version===rosterTest.docs.active.version,rosterTest.commits]),['2026-12','2027-01',true,2]);
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
    console.log('PASS: abort, approved publish, future view, approved restore and version');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
