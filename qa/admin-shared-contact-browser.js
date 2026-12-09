// Synthetic route, clipboard and login. No real service calls, including no submission.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<link\b[^>]*href="https?:[^>]*>/gi, '');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace(/\ninit\(\);\s*$/, '\n// Init blocked');
(async()=>{
const browser=await chromium.launch({headless:true, ...(process.env.CHROME_EXECUTABLE ? {executablePath:process.env.CHROME_EXECUTABLE} : {})});
try {
  for(const [admin,mobile] of [[true,390],[false,390],[true,960]]) {
    const page=await browser.newPage({viewport:{width:mobile,height:800}});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    const seed='SCHNEIDER CONTACT V1\nנועה\nסינתטית\n050-555-0123';
    await page.route('**/*', route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='http://regression.test') return route.abort();
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:html});
      const file=path.resolve(root,'.'+url.pathname);
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return route.abort();
      return route.fulfill({path:file});
    });
    await page.goto('http://regression.test/#admin-share-contact');
    await page.addScriptTag({content:app});
    await page.addScriptTag({path:path.join(root,'dialog-accessibility.js')});
    const state={admin,seed};
    await page.evaluate(({admin,seed})=>{
      window.reads=0;
      window.payload=seed;
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>{window.reads++;return window.payload;} }});
      auth={currentUser:{uid:'fake',email:'synthetic@example.invalid'}};
      currentUserHasAppAccess=false;
      currentUserIsAdmin=admin;
      currentAdminEmail='synthetic@example.invalid';
      openAdminSharedContactFromShortcut_();
      window.retainedForLogin=location.hash==='#admin-share-contact';
      currentUserHasAppAccess=true;
      loadUserRequestStatuses_=async()=>{};
      document.getElementById('login').style.display='none';
      document.getElementById('app').style.display='block';
      openAdminSharedContactFromShortcut_();
    },state);
    assert(await page.evaluate(()=>window.retainedForLogin));
    assert(await page.evaluate(()=>location.hash===''));
    assert.equal(await page.evaluate(()=>window.reads),0);
    const modal=page.locator('#contactAddModal'), box=page.locator('#adminSharedContactBox'), paste=page.locator('#adminSharedContactPasteBtn');
    assert.equal(await modal.isVisible(),admin);
    assert.equal(await box.isVisible(),admin);
    assert.equal(await page.getByText('בחירה מאנשי הקשר במכשיר').isVisible(),false);
    if(admin){
      await paste.click();
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'נועה');
      assert.equal(await page.locator('#contactAddLastName').inputValue(),'סינתטית');
      assert.match(await page.locator('#contactAddPhone').inputValue(),/050/);
      assert.equal(await page.evaluate(()=>window.reads),1);
      assert.equal(await page.locator('#contactAddEmail').inputValue(),'');
      assert.equal(await page.locator('#contactAddSubmitBtn').textContent(),'שליחה לבדיקה');
      await page.evaluate(()=>{window.payload='private clipboard text'});
      await paste.click();
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'נועה');
      assert.match(await page.locator('#contactAddStatus').textContent(),/לא נמצא/);
      await page.evaluate(()=>{currentUserIsAdmin=false;updateAdminEntryVisibility_()});
      assert.equal(await box.isVisible(),false);
      await page.evaluate(()=>pasteAdminSharedContact_());
      assert.equal(await page.evaluate(()=>window.reads),2);
    } else {
      // A supported Android-style picker is unaffected for regular users.
      await page.evaluate(()=>{
        Object.defineProperty(window,'isSecureContext',{configurable:true,value:true});

        Object.defineProperty(navigator,'contacts',{configurable:true,value:{select:async()=>[{name:['שם בדוי'],tel:['0505550123']}] }});
        window.loadUserRequestStatuses_=async()=>{};
        openContactAddModal_();
      });
      assert.equal(await box.isVisible(),false);
      assert.equal(await page.getByText('בחירה מאנשי הקשר במכשיר').isVisible(),true);
      await page.locator('#contactPickerBtn').click();
      assert.equal(await page.locator('#contactAddFirstName').inputValue(),'שם');
    }
    assert.deepEqual(errors,[]);
    console.log(mobile+'px admin='+admin+': route, role, explicit clipboard, review and standard form verified');
    await page.close();
  }
} finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
