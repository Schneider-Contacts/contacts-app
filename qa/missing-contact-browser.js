// Isolated UI regression: no live sign-in, data, or network calls.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<link\b[^>]*href="https?:[^>]*>/gi, '');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8')
  .replace(/\ninit\(\);\s*$/, '\n// Initialization deliberately blocked.');
(async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.CHROME_EXECUTABLE ? {executablePath:process.env.CHROME_EXECUTABLE} : {})});
  try {
    for (const [width,height] of [[320,740],[390,844],[960,800]]) {
      const page = await browser.newPage({viewport:{width,height}});
      const errors=[];
      page.on('pageerror', e=>errors.push(e.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://localhost') return route.abort();
        if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:html});
        const file = path.resolve(root, '.'+url.pathname);
        if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return route.abort();
        return route.fulfill({path:file});
      });
      await page.goto('http://localhost/');
      await page.addScriptTag({content:app});
      await page.evaluate(() => {
        auth={currentUser:{uid:'fake',email:'example@example.invalid'}};
        currentUserHasAppAccess=true;
        loadUserRequestStatuses_=async ()=>{};
        contacts=[{id:1,docId:'synthetic',first:'תומר',last:'סינתטי',role:'בדיקה',dept:'מעבדה',phone:'+97239251000'}];
        document.getElementById('login').style.display='none';
        document.getElementById('app').style.display='block';
        initMainDirectoryUx_();
        renderCurrentSearchResults();
      });
      await page.addScriptTag({path:path.join(root,'dialog-accessibility.js')});
      const input=page.locator('#searchInput'), offer=page.locator('#directoryMissingContact');
      const action=page.locator('#directorySuggestMissingContactBtn'), searchAll=page.locator('#directorySearchAllBtn');
      const modal=page.locator('#contactAddModal');
      assert.equal(await offer.isVisible(),false);
      await input.fill('תומר');
      assert.equal(await offer.isVisible(),false);
      await input.fill('נועה דגן');
      assert.equal(await offer.isVisible(),true);
      assert.equal(await searchAll.isVisible(),false);
      const heading = offer.getByRole('heading', { name: 'איש הקשר לא נמצא', exact: true });
      const invitation = offer.locator('p');
      assert.equal(await heading.isVisible(), true);
      assert.equal(await action.getAttribute('type'), 'button');
      assert.equal(await action.textContent(), 'להוספה לחץ כאן');
      assert.equal(await offer.getByRole('button', {name:'להוספה לחץ כאן', exact:true}).count(), 1);
      const arrow = action.locator('.directoryMissingContactArrow');
      assert.equal(await arrow.getAttribute('aria-hidden'), 'true');
      const buttonBox = await action.boundingBox();
      await page.mouse.move(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2);
      await page.mouse.down();
      await page.waitForFunction(() => new DOMMatrix(getComputedStyle(
        document.querySelector('.directoryMissingContactArrow')
      ).transform).m41 === -3);
      await page.mouse.move(1,1);
      await page.mouse.up();
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches && getComputedStyle(document.querySelector('.directoryMissingContactArrow')).transform === 'none');
      await page.mouse.move(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2);
      await page.mouse.down();
      assert(await arrow.evaluate(el => Number.parseFloat(getComputedStyle(el).transitionDuration) < 0.001));
      assert.equal(await arrow.evaluate(el => getComputedStyle(el).transform), 'none');
      await page.mouse.move(1,1);
      await page.mouse.up();
      assert.equal((await invitation.textContent()).trim(), 'השגתם את המספר? נשמח שתוסיפו אותו לספר 😊💚');
      const [headlineBox, invitationBox, actionBox] = await Promise.all([heading.boundingBox(), invitation.boundingBox(), action.boundingBox()]);
      assert(headlineBox.y + headlineBox.height <= invitationBox.y);
      assert(invitationBox.y + invitationBox.height <= actionBox.y);
      assert(await action.evaluate(el=>el.getBoundingClientRect().height>=44));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (width===390 && process.env.QA_SCREENSHOT_DIR) {
        await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,'contacts-search-no-result.png')});
      }
      await action.click();
      assert.equal(await modal.isVisible(),true);
      const titleChoice = page.getByRole('combobox', { name: 'תואר' });
      assert.equal(await titleChoice.isVisible(),true);
      assert.equal(await titleChoice.inputValue(),'');
      assert.deepEqual(await titleChoice.locator('option').allTextContents(), ['ללא תואר','ד״ר','פרופסור']);
      assert.equal(await page.locator('#contactAddTitlePrefix').isVisible(),false);
      for (const expectedTitle of ['ד״ר','פרופ׳','']) {
        await titleChoice.selectOption(expectedTitle);
        assert.equal(await page.evaluate(() => getContactAddFormValues_().titlePrefix), expectedTitle);
      }
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'נועה');
      assert.equal(await page.locator('#contactAddLastName').inputValue(),'דגן');
      assert.equal(await page.locator('#contactAddPhone').inputValue(),'');
      assert(await page.locator('#contactAddPhone').evaluate(el=>el.parentElement.previousElementSibling.querySelector('input').id==='contactAddLastName'));
      assert.equal(await page.locator('#contactAddSubmitBtn').textContent(),'שליחה לבדיקה');
      if (width===390 && process.env.QA_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,'contacts-search-suggestion-form.png')});
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'hidden'});
      assert.equal(await input.inputValue(),'נועה דגן');
      await page.waitForFunction(()=>document.activeElement.id==='directorySuggestMissingContactBtn');
      assert(await page.locator('#contactAddPhone').evaluate(el=>el.parentElement.nextElementSibling.querySelector('input').id==='contactAddEmail'));
      await input.fill('050-555-9876');
      await action.click();
      assert.equal((await page.locator('#contactAddPhone').inputValue()).replace(/\D/g,''),'0505559876');
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'');
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'hidden'});
      await input.fill('נועה 053');
      await action.click();
      assert.equal(await page.locator('#contactAddPhone').inputValue(),'');
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'');
      await page.keyboard.press('Escape');
      await modal.waitFor({state:'hidden'});
      await page.locator('#directoryScopeSelect').selectOption('labs');
      await input.fill('נועה דגן');
      assert.equal(await offer.isVisible(),false);
      assert.equal(await searchAll.isVisible(),true);
      await searchAll.click();
      assert.equal(await input.inputValue(),'נועה דגן');
      assert.equal(await offer.isVisible(),true);
      await input.fill('תומר');
      await page.evaluate(()=>{enterSelectionMode()});
      await input.fill('נועה דגן');
      assert.equal(await offer.isVisible(),false);
      await page.evaluate(()=>{exitSelectionMode(); isLoadingContacts=true; renderCurrentSearchResults()});
      assert.equal(await offer.isVisible(),false);
      assert.match(await page.locator('#statusMessage').textContent(),/מתעדכן/);
      await page.evaluate(()=>{isLoadingContacts=false; hasLoadError=true; renderCurrentSearchResults()});
      assert.equal(await offer.isVisible(),false);
      if (width === 390) {
        // Emulate a supported mobile picker; the browser itself remains desktop.
        await page.evaluate(() => {
          hasLoadError = false;
          renderCurrentSearchResults();
          window.pickerCalls = [];
          window.pickerMode = 'selected';
          Object.defineProperty(navigator, 'contacts', { configurable: true, value: {
            async select(fields, options) {
              window.pickerCalls.push({fields, options, active: navigator.userActivation.isActive});
              if (window.pickerMode === 'cancel') return [];
              if (window.pickerMode === 'error') throw new DOMException('Test picker error', 'InvalidStateError');
              return [{name:['דנה בדיקה'],tel:['050-555-9764'],email:[]}];
            }
          }});
        });
        await action.click();
        assert.deepEqual(await page.evaluate(() => window.pickerCalls), [
          {fields:['name','tel','email'],options:{multiple:false},active:true}
        ]);
        assert.equal(await modal.isVisible(),true);
        assert.equal(await page.locator('#contactAddFirstName').inputValue(),'דנה');
        assert.equal(await page.locator('#contactAddLastName').inputValue(),'בדיקה');
        assert.equal((await page.locator('#contactAddPhone').inputValue()).replace(/\D/g,''),'0505559764');
        assert.equal(await page.locator('#contactAddSubmitBtn').textContent(),'שליחה לבדיקה');
        page.once('dialog', dialog => dialog.accept());
        for (const [mode, message] of [['cancel',/לא נבחר/],['error',/ידנית/]]) {
          await page.keyboard.press('Escape');
          await modal.waitFor({state:'hidden'});
          await page.evaluate(mode => { window.pickerMode = mode; },mode);
          await action.click();
          await page.waitForFunction(() => !document.getElementById('contactPickerBtn').disabled);
          assert.equal(await modal.isVisible(),true);
          assert.equal(await page.locator('#contactAddFirstName').inputValue(),'נועה');
          assert.match(await page.locator('#contactAddStatus').textContent(),message);
        }
        await page.keyboard.press('Escape');
        await modal.waitFor({state:'hidden'});
        assert.equal(await page.evaluate(() => window.pickerCalls.length),3);
      }
      await page.evaluate(()=>{hasLoadError=false;currentUserHasAppAccess=false;renderCurrentSearchResults()});
      assert.equal(await offer.isVisible(),false);
      await page.evaluate(() => { contacts[0].title = 'תואר קיים'; openContactUpdateModal_(1); });
      assert.equal(await page.locator('#contactAddTitleChoice').isVisible(),false);
      assert.equal(await page.getByRole('textbox', {name:'תואר', exact:true}).inputValue(),'תואר קיים');
      assert.equal(await page.evaluate(() => getContactAddFormValues_().titlePrefix),'תואר קיים');
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(width+'px: missing-contact UI, prefill, cancel/focus, scope, permission/loading gates passed.');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
