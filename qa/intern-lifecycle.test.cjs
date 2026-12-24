// Run from a checkout with node --test qa/intern-lifecycle.test.cjs.
// ROSTER_ROOT may point to a separate source tree. No init(), SDK, network or disk writes.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(process.env.ROSTER_ROOT || path.join(__dirname, '..'));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');
const entry = html.match(/<script src="([^"?]*\bapp\.js)(?:\?[^"]*)?"/)[1];
const bundle = read(entry);
assert.match(bundle, /\ninit\(\);\s*$/);
const app = new vm.Script(bundle.replace(/\ninit\(\);\s*$/, ''), {filename:entry});
const importer = new vm.Script(read('intern-import.js'));
const XLSX = require(path.join(root,'vendor/xlsx.full.min.js'));
const copy = structuredClone;
const {DEC,JAN,december,november,admin,author,firestore} = require('./intern-firebase-double.cjs')(assert);
function book(name='ינואר.xlsx',sheet='שיבוץ') {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['שם','טלפון','מחלקה'],['מאי בדיקה','0500000000','מיון'],['יוני בדיקה','0500000001','ילדים']
  ]),sheet);
  const buf = XLSX.write(workbook,{bookType:'xlsx',type:'array'});
  return new File([buf],name,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
// Small contract double for the specific controls. Reads values from actual rendered markup.
function dom() {
  const nodes = {};
  function add(id,value='') {
    const classes = new Set();
    return nodes[id] = {id, value, hidden:false, dataset:{}, textContent:'', markup:'',
      classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k),
        toggle:(k,v)=>v?classes.add(k):classes.delete(k)},
      closest:()=>null,focus(){},setAttribute(k,v){this[k]=v},replaceChildren(){this.innerHTML=''},
      get innerHTML(){return this.markup},
      set innerHTML(s){
        this.markup=s;
        if(id==='monthlyInternsAdminBody') {
          delete nodes.internPublicationMonth;
          const input=s.match(/<input id="internPublicationMonth"[^>]*value="([^"]*)"/);
          if(input) add('internPublicationMonth',input[1]);
        }
      }};
  }
  for(const [,id] of html.matchAll(/id="((?:monthlyInterns|adminConfirm)\w+|adminStatus)"/g)) add(id);
  return {nodes, getElementById:id=>nodes[id]||null,addEventListener(){}};
}
async function setup(seed={active:december,previous:november}){
  let now=Date.parse('2026-12-24T12:00:00Z');
  class Clock extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
  const f=firestore(seed), document=dom(), ui=document.nodes, errors=[];
  const ctx=vm.createContext({Date:Clock,document,XLSX,api:f.api,addEventListener(){},
    console:{error:(...a)=>errors.push(a.join(' ')),warn:(...a)=>errors.push(a.join(' ')),log(){}},
    navigator:{userAgent:'offline'},location:{href:'https://example.invalid/'},URL,URLSearchParams});
  ctx.window=ctx;
  importer.runInContext(ctx); app.runInContext(ctx);
  const run=s=>vm.runInContext(s,ctx);
  run('db={};firebaseApi=api;currentUserIsAdmin=true;currentAdminEmail="'+admin+'";renderAdminSystem_=()=>{}');
  await run('loadAdminInternsData_()');
  if(seed.active) await run('loadCurrentMonthInterns_({force:true})');
  f.reads.length=0;
  const body=()=>ui.monthlyInternsAdminBody.innerHTML;
  async function upload(...args){
    ctx.file=book(...args);
    await run('openMonthlyInternsAdmin_();handleMonthlyInternsWorkbookSelected_({target:{files:[file]}})');
    assert.equal(run('monthlyInternsImportState.phase'),'preview', errors.join(' '));
    assert.equal((body().match(/class="internPreviewRow"/g)||[]).length,2);
    assert.match(body(),/onclick="publishMonthlyInterns_\(\)"/);
    return ui.internPublicationMonth.value;
  }
  async function confirm(action,ok=true,label='ינואר 2027'){
    const n=f.attempts.length;
    const done=run(action+'()');
    assert.equal(ui.adminConfirmModal['aria-hidden'],'false');
    assert.ok(ui.adminConfirmMessage.textContent.includes(label),ui.adminConfirmMessage.textContent);
    assert.equal(f.attempts.length,n);
    const handler="resolveAdminConfirmation_("+ok+")";assert.ok(html.includes('onclick="'+handler+'"'));
    run(handler);
    await done;
    assert.equal(ui.adminConfirmModal['aria-hidden'],'true');
  }
  async function publish(ok=true){assert.equal(await upload(),JAN);await confirm('publishMonthlyInterns_',ok)}
  async function restore(ok=true,label='דצמבר 2026'){
    run('openMonthlyInternsAdmin_()');
    assert.match(body(),/rollbackMonthlyInterns_\(\)/);
    run('closeMonthlyInternsAdmin_()');
    await confirm('rollbackMonthlyInterns_',ok,label);
  }
  return {ui,run,f,errors,body,upload,confirm,publish,restore,time:t=>{now=Date.parse(t)}};
}
test('01 XLSX -> approved January, December archived atomically',async()=>{
  const {f,publish,body,run,errors}=await setup();
  await publish();
  assert.deepEqual(errors,[]);
  assert.equal(f.commits,1);
  assert.deepEqual(f.attempts,[{reads:['active'],writes:['previous','active']}]);
  const {active:a,previous:p}=f.docs;
  assert.deepEqual(p,{...december,kind:'monthly_interns_previous',snapshotSavedAt:102,snapshotSavedBy:admin});
  assert.equal(a.monthKey,JAN);assert.equal(a.monthLabel,'ינואר 2027');
  assert.equal(a.sourceFileName,'ינואר.xlsx');assert.equal(a.recordCount,2);
  assert.deepEqual(a.entries.map(x=>x.name).sort(),['יוני בדיקה','מאי בדיקה'].sort());
  assert.deepEqual(a.entries.map(x=>x.phone).sort(),['+972500000000','+972500000001']);
  assert.equal(a.publishedAt,102);assert.equal(a.publishedBy,admin);
  assert.notEqual(a.version,december.version);assert.equal(run('monthlyInternsState.version'),a.version);
  assert.match(body(),/פורסמה בהצלחה/);assert.match(body(),/ינואר 2027/);
  assert.deepEqual(f.logs.map(x=>[x.action,x.targetId]),[['monthly_interns_publish',JAN]]);
});
test('02 Reader in December sees January only on request, never reads backup',async()=>{
  const {publish,ui,run,f}=await setup();await publish();
  run('openMonthlyInternsAdmin_()');
  assert.match(ui.monthlyInternsAdminBody.innerHTML,/ינואר 2027/);
  assert.match(ui.monthlyInternsAdminBody.innerHTML,/לחודש עתידי/);
  f.role='reader';f.reads.length=0;
  await run('currentUserIsAdmin=false;resetMonthlyInternsState_();loadCurrentMonthInterns_()');
  assert.equal(ui.monthlyInternsMonthLabel.textContent,'דצמבר 2026');
  assert.equal(ui.monthlyInternsList.innerHTML,'');assert.match(ui.monthlyInternsStatus.textContent,/לא הוזנו/);
  assert.match(ui.monthlyInternsMonthControls.innerHTML,/value="2027-01".*ינואר 2027/);
  run('chooseInternMonth_("2027-01")');
  assert.equal(ui.monthlyInternsMonthLabel.textContent,'ינואר 2027');
  assert.match(ui.monthlyInternsFreshnessHint.textContent,/לחודש עתידי/);
  assert.match(ui.monthlyInternsList.innerHTML,/מאי בדיקה/);
  assert.doesNotMatch(ui.monthlyInternsList.innerHTML,/דנה בדיקה|openMonthlyInternEditor_/);
  run('returnToCurrentInternMonth_()');
  assert.equal(ui.monthlyInternsList.innerHTML,'');assert.deepEqual(f.reads,['active']);
  await assert.rejects(f.api.getDoc('previous'),/permission-denied/);
});
test('03 Israel midnight, default month, count and reset of hint',async()=>{
  const {publish,ui,run,time}=await setup();await publish();
  time('2026-12-31T21:59:59.999Z');await run('loadCurrentMonthInterns_({force:true})');
  assert.equal(ui.monthlyInternsMonthLabel.textContent,'דצמבר 2026');assert.equal(ui.monthlyInternsList.innerHTML,'');
  time('2026-12-31T22:00:00Z');await run('loadCurrentMonthInterns_()');
  assert.equal(ui.monthlyInternsMonthLabel.textContent,'ינואר 2027');
  assert.equal(ui.monthlyInternsCount.textContent,'2');
  assert.equal(ui.monthlyInternsMonthControls.hidden,true);assert.equal(ui.monthlyInternsFreshnessHint.hidden,true);
  assert.match(ui.monthlyInternsList.innerHTML,/יוני בדיקה/);
});
test('04 Cancel publication and restore before any transaction',async()=>{
  const {publish,restore,f}=await setup();await publish(false);await restore(false,'נובמבר 2026');
  assert.equal(f.attempts.length,0);assert.equal(f.logs.length,0);
  assert.deepEqual(f.docs,{active:december,previous:november});
});
test('05 Conflicting Excel labels require explicit month, then commit chosen value',async()=>{
  const {upload,run,ui,confirm,f}=await setup();
  assert.equal(await upload('ינואר 2027.xlsx','דצמבר 2026'),'');
  await run('publishMonthlyInterns_()');assert.equal(f.attempts.length,0);
  assert.match(ui.monthlyInternsAdminBody.innerHTML,/יש לבחור חודש/);
  ui.internPublicationMonth.value=JAN;
  await confirm('publishMonthlyInterns_');
  assert.equal(f.docs.active.monthKey,JAN);
});
test('06 First publish without active has no phantom backup',async()=>{
  const {publish,run,body,f}=await setup({});await publish();run('openMonthlyInternsAdmin_()');
  assert.deepEqual(f.attempts[0].writes,['active']);assert.equal(f.docs.previous,undefined);
  assert.doesNotMatch(body(),/rollbackMonthlyInterns_/);
});
test('07 Abort after both writes staged leaves December and November unchanged',async()=>{
  const {publish,f,run,ui,body}=await setup();f.abort=true;await publish();
  assert.deepEqual(f.attempts[0].writes,['previous','active']);
  assert.equal(f.commits,0);assert.equal(f.logs.length,0);
  assert.deepEqual(f.docs,{active:december,previous:november});
  assert.match(body(),/הפרסום נכשל/);assert.match(ui.monthlyInternsList.innerHTML,/דנה בדיקה/);
  assert.equal(run('adminMonthlyInternsPrevious.version'),november.version);
  assert.equal(run('monthlyInternsState.version'),december.version);
});
test('08 Reader cannot invoke either admin operation',async()=>{
  const {upload,run,f}=await setup();await upload();f.role='reader';
  await run('currentUserIsAdmin=false;publishMonthlyInterns_()');await run('rollbackMonthlyInterns_()');
  assert.equal(run('adminConfirmationResolve'),null);assert.deepEqual(f.attempts,[]);assert.deepEqual(f.logs,[]);
});
for(const [i,role] of ['reader','unverified','mismatch'].entries()){
  test(String(9+i).padStart(2,'0')+' Server rejects '+role+' despite client admin flag',async()=>{
    const {publish,f,body,restore,ui,errors}=await setup();
    if(role==='reader') f.role='reader';
    if(role==='unverified') f.verified=false;
    if(role==='mismatch') f.email=author;
    await publish();assert.match(body(),/הפרסום נכשל/);
    await restore(true,'נובמבר 2026');assert.match(ui.adminStatus.textContent,/השחזור נכשל/);
    assert.equal(errors.filter(e=>e.includes('permission-denied')).length,2);
    assert.deepEqual(f.docs,{active:december,previous:november});assert.equal(f.commits,0);
    assert.equal(f.logs.length,0);
  });
}
test('12 Denied public read is unavailable, not an empty roster',async()=>{
  const {run,f,ui}=await setup();f.role='blocked';
  await run('currentUserIsAdmin=false;loadCurrentMonthInterns_({force:true})');
  assert.equal(run('monthlyInternsState.status'),'unavailable');
  assert.equal(ui.monthlyInternsList.innerHTML,'');assert.deepEqual(f.reads,['active']);
});
test('13 Restore December, archive January, restore January again',async()=>{
  const {publish,restore,f,ui,time,run}=await setup();await publish();
  const jan=copy(f.docs.active);time('2027-01-03T12:00Z');await restore();
  assert.deepEqual(f.attempts[1],{reads:['active','previous'],writes:['active','previous']});
  assert.equal(f.docs.active.monthKey,DEC);assert.equal(f.docs.active.restoredFromPrevious,true);
  assert.equal(f.docs.active.publishedBy,admin);assert.notEqual(f.docs.active.version,december.version);
  assert.deepEqual(f.docs.active.entries,december.entries);
  assert.deepEqual(f.docs.previous,{...jan,kind:'monthly_interns_previous',snapshotSavedAt:103,snapshotSavedBy:admin});
  assert.match(ui.adminStatus.textContent,/בהצלחה/);assert.equal(ui.monthlyInternsList.innerHTML,'');
  run('chooseInternMonth_("2026-12")');assert.match(ui.monthlyInternsFreshnessHint.textContent,/מחודש קודם/);
  assert.match(ui.monthlyInternsList.innerHTML,/דנה בדיקה/);
  await restore(true,'ינואר 2027');assert.deepEqual(f.docs.active.entries,jan.entries);
  assert.notEqual(f.docs.active.version,jan.version);assert.equal(f.docs.previous.monthKey,DEC);
  assert.deepEqual(f.logs.map(x=>x.targetId),[JAN,DEC,JAN]);
});
test('14 Restore abort after staging both writes is atomic',async()=>{
  const {publish,restore,f,ui,run}=await setup();await publish();const before=copy(f.docs);
  f.abort=true;await restore();assert.deepEqual(f.attempts[1].writes,['active','previous']);
  assert.deepEqual(f.docs,before);assert.equal(f.logs.length,1);
  assert.equal(run('monthlyInternsState.version'),before.active.version);
  assert.match(ui.adminStatus.textContent,/השחזור נכשל/);
});
test('15 Backup disappeared before restore',async()=>{
  const {publish,restore,f,ui}=await setup();await publish();delete f.docs.previous;
  const before=copy(f.docs);await restore();assert.deepEqual(f.docs,before);
  assert.deepEqual(f.attempts[1].writes,[]);assert.match(ui.adminStatus.textContent,/השחזור נכשל/);
});
test('16 Restore version equal in public state, admin cache and active',async()=>{
  const {publish,restore,f,run}=await setup();await publish();await restore();
  assert.deepEqual(run('[monthlyInternsState.version,adminMonthlyInternsActive.version].join("/")'),
    [f.docs.active.version,f.docs.active.version].join('/'));
});
test('17 Retry after concurrent publication keeps the winning backup locally',async()=>{
  const {publish,f,run}=await setup();
  f.conflict=d=>{d.active={...d.active,version:'dec-v2',entries:[{...d.active.entries[0],name:'גל בדיקה'}]}};
  await publish();assert.equal(f.attempts.length,2);assert.equal(f.commits,1);
  assert.equal(f.docs.previous.version,'dec-v2');assert.equal(f.logs.length,1);
  assert.equal(run('adminMonthlyInternsPrevious.version'),'dec-v2');
  assert.equal(run('adminMonthlyInternsPrevious.entries[0].name'),'גל בדיקה');
});
test('18 Reject a different backup on transaction retry after confirmation',async()=>{
  const {publish,restore,f,ui}=await setup();await publish();const jan=copy(f.docs.active);
  f.conflict=d=>{d.previous=copy(november)};
  await restore();assert.equal(f.attempts.length,3);
  assert.equal(f.docs.active.monthKey,JAN);assert.deepEqual(f.docs.active,jan);
  assert.deepEqual(f.docs.previous,november);assert.equal(f.logs.length,1);
  assert.match(ui.adminStatus.textContent,/השתנ|נכשל/);
});
for(const [i,operation] of ['publish','restore'].entries()){
  test((19+i)+' Late read cannot undo local '+operation,async()=>{
    const {publish,restore,f,run}=await setup();
    if(i) await publish();
    let release;f.delay=new Promise(resolve=>{release=resolve});
    const late=run('loadCurrentMonthInterns_({force:true})');
    await (i?restore():publish());release();await late;
    assert.equal(run('monthlyInternsState.descriptor.key'),f.docs.active.monthKey);
    assert.equal(run('monthlyInternsState.version'),f.docs.active.version);
  });
}
test('21 Backup changed within same month and version requires new approval',async()=>{
  const {publish,restore,f}=await setup();await publish();
  f.docs.previous.entries[0].name='שינוי בדיקה';
  const before=copy(f.docs);await restore();assert.equal(f.commits,1);assert.deepEqual(f.docs,before);
});
test('22 Delayed admin read cannot replace the new local backup',async()=>{
  const {publish,f,run}=await setup();
  let release;f.delay=new Promise(resolve=>{release=resolve});
  const late=run('loadAdminInternsData_()');await publish();release();await late;
  assert.equal(run('adminMonthlyInternsPrevious.version'),f.docs.previous.version);
  assert.equal(run('adminMonthlyInternsActive.version'),f.docs.active.version);
});
test('23 Confirmation derives month from key even with stale legacy label',async()=>{
  const {restore,f}=await setup({active:december,previous:{...november,monthLabel:'אוקטובר 2026'}});
  await restore(true,'נובמבר 2026');assert.equal(f.docs.active.monthLabel,'נובמבר 2026');
});
for(const [i,operation] of ['publish','restore'].entries()){
  test((24+i)+' Committed '+operation+' does not report failure if rendering throws',async()=>{
    const {publish,restore,f,run,body,ui}=await setup();if(i) await publish();
    run('renderMonthlyInterns_=()=>{throw new Error("render fault")}');
    await (i?restore():publish());
    assert.equal(f.commits,i+1);
    const message=i?ui.adminStatus.textContent:body();
    assert.doesNotMatch(message,/לא השתנתה|נכשל/);
    assert.match(message,/רענ|פורסמה|שוחזרה/);assert.equal(f.logs.length,i+1);
  });
}
test('26 Changed active before restore must not overwrite an unseen edit',async()=>{
  const {publish,restore,f}=await setup();await publish();
  f.docs.active.entries[0].name='בדיקה חדשה';
  const before=copy(f.docs);await restore();assert.equal(f.commits,1);assert.deepEqual(f.docs,before);
});
for(const [index,fn] of ['publishMonthlyInterns_', 'rollbackMonthlyInterns_'].entries()){
  test((27+index)+' Client admin revoked while awaiting approval: '+fn,async()=>{
    const {run,upload,f}=await setup();if(!index) await upload();
    const task=run(fn+'()');
    assert.equal(run('typeof adminConfirmationResolve'),'function');
    // SDK identity could still be valid locally. Do not even request a transaction.
    run('currentUserIsAdmin=false;resolveAdminConfirmation_(true)');await task;
    assert.equal(f.attempts.length,0);assert.equal(f.logs.length,0);
    assert.deepEqual(f.docs,{active:december,previous:november});
  });
}
test('29 A different signed-in admin cannot complete another account’s approval',async()=>{
  const {run,upload,f}=await setup();await upload();
  const task=run('publishMonthlyInterns_()');f.email=author;
  run('currentAdminEmail="'+author+'";resolveAdminConfirmation_(true)');await task;
  assert.equal(f.attempts.length,0);assert.equal(f.commits,0);
});
test('30 Restore retry with unchanged inputs commits once and logs once',async()=>{
  const {publish,restore,f}=await setup();await publish();f.conflict=()=>{};await restore();
  assert.equal(f.attempts.length,3);assert.equal(f.commits,2);assert.equal(f.logs.length,2);
  assert.equal(f.docs.active.monthKey,DEC);assert.equal(f.docs.previous.monthKey,JAN);
});
