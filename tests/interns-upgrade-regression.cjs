/* Standalone synthetic regression. No production Firebase config or endpoint.
   node tests/interns-upgrade-regression.cjs
   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tests/interns-upgrade-regression.cjs --emulator
   Emulator option requires firebase and @firebase/rules-unit-testing. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const local = fs.existsSync(path.join(__dirname, 'deployed-app.js'));
const root = local ? __dirname : path.resolve(__dirname, '..');
const clients = [path.join(root, 'app.js'), path.join(root, local ? 'deployed-app.js' : 'assets/signature-duration-20261212-2000/app.js')];
const rulesPath = local ? path.resolve(root, '../qa/source/1/firestore.rules') : path.join(root, 'firestore.rules');
const build = JSON.parse(fs.readFileSync(path.join(root,'interns-build.json'),'utf8')).build;
const A='monthlyInterns/active',P='monthlyInterns/previous',actor='admin@example.invalid',oldActor='prior@example.invalid';
const clone = value => JSON.parse(JSON.stringify(value));
const eq = (a,b) => assert.deepEqual(clone(a),clone(b));
const row=(id,n)=>({id,name:'QA '+id,phone:'+97250000000'+n,department:'QA'});
const rows=()=>[row('a',1),{...row('b',2),manuallyEdited:true,manuallyEditedAt:'2026-12-01T12:00:00Z',manuallyEditedBy:oldActor},row('c',3)];
const roster=(entries=rows(),monthKey='2026-12',version='dec_v01')=>({kind:'monthly_interns_active',schemaVersion:2,version,monthKey,monthLabel:monthKey,entries,recordCount:entries.length,sourceFileName:'synthetic.xlsx',publishedAt:'2026-12-01T00:00:00Z',publishedBy:oldActor});
const previous=(data=roster())=>({...data,kind:'monthly_interns_previous',snapshotSavedAt:'2026-12-06T00:00:00Z',snapshotSavedBy:actor});
const jan=()=>roster([row('a',1),row('j',4)],'2027-01','jan_v01');
const functions=['normalizePhone','normalizeSearchText','getCurrentMonthlyInternsDescriptor_','normalizeMonthlyInternEntry_','createMonthlyInternId_','getMonthlyInternById_','getMonthlyInternsDescriptorFromData_','isValidPhoneForRouting_','formatMonthlyInternMonthLabel_','openMonthlyInternEditor_','updateActiveMonthlyInterns_','saveMonthlyInternChanges_','deleteMonthlyIntern_','loadCurrentMonthInterns_','loadAdminInternsData_','sanitizePublishedInternEntries_','internCanonicalValue_','internRosterIdentity_','captureMonthlyInternContext_','requireMonthlyInternBuild_','monthlyInternsWriteError_','refreshMonthlyInternsAfterConflict_','refreshMonthlyInternsOnReturn_','applyCommittedInterns_','publishMonthlyInterns_','rollbackMonthlyInterns_','initVerificationReturnMonitor_'];
function extract(src,name){const m=src.match(new RegExp('^(?:async )?function '+name+'\\([^]*?^}', 'm'));assert.ok(m,'Missing function '+name);return m[0]}
function client(file,b){
 const inputs={},status=[],errors=[],listeners={},controls={remoteBuild:build,online:true,visible:true};
 const classList={contains:()=>controls.visible};
 const ctx=vm.createContext({
   console:{error:(...e)=>errors.push(e.map(x=>x?.message||String(x))),warn:()=>{}},
   document:{getElementById:id=>inputs[id]||null,visibilityState:'visible',addEventListener:(n,fn)=>listeners[n]=fn},
   window:{addEventListener:(n,fn)=>listeners[n]=fn},navigator:{get onLine(){return controls.online}},
   fetch:async()=>({ok:true,json:async()=>({build:controls.remoteBuild})}),AbortController,setTimeout,clearTimeout,
   currentUserHasAppAccess:true,currentUserIsAdmin:true,currentAdminEmail:actor,db:{},firebaseApi:b.api,
   MONTHLY_INTERNS_COLLECTION_NAME:'monthlyInterns',MONTHLY_INTERNS_ACTIVE_DOCUMENT_ID:'active',MONTHLY_INTERNS_PREVIOUS_DOCUMENT_ID:'previous',MONTHLY_INTERNS_SCHEMA_VERSION:2,MONTHLY_INTERNS_MAX_RECORDS:500,MONTHLY_INTERNS_TIME_ZONE:'Asia/Jerusalem',MONTHLY_INTERNS_DOCUMENT_PREFIX:'interns_',CONTACT_DIRECTORY_COLLECTION_NAME:'contactDirectory',MONTHLY_INTERNS_CLIENT_BUILD:build,
   monthlyInternEditContext:null,internsBuildCheckPromise:null,internsReturnRefreshPromise:null,internsReturnRefreshAt:0,
   adminActiveTab:'system',adminInternsRevision:0,adminMonthlyInternsActive:null,adminMonthlyInternsPrevious:null,monthlyInternsLoadToken:0,monthlyInternsLoadPromise:null,monthlyInternsState:{entries:[]},monthlyInternsImportState:{phase:'preview',fileName:'synthetic.xlsx',parsed:{entries:[row('j',4),row('a',1)]}},
   refreshVerificationSessionAfterReturn_:()=>{},requestAdminConfirmation_:async()=>true,
   renderMonthlyInterns_:()=>{},renderAdminSystem_:()=>{},renderMonthlyInternsAdmin_:()=>{},
   setAdminStatus:(...x)=>status.push(x),setStatus:(...x)=>status.push(x),
   logAdminAction:async()=>{},closeAdminFocusSheet_:()=>{},setContactReportStatus_:async()=>{},requestAnimationFrame:()=>{},
   escapeHtml:x=>String(x),escapeJsString:x=>String(x),formatPhoneForDisplay:x=>x,
   openAdminFocusSheet_:()=>{}
 });
 vm.runInContext(functions.map(n=>extract(fs.readFileSync(file,'utf8'),n)).join('\n'),ctx);
 return {ctx,inputs,status,errors,listeners,controls,
   sync:async()=>{ await ctx.loadAdminInternsData_(); await ctx.loadCurrentMonthInterns_({force:true}) },
   open:(id='a',name='Modified')=>{ const entry=ctx.monthlyInternsState.entries.find(x=>x.id===id); assert.ok(entry);ctx.openMonthlyInternEditor_(id);assert.ok(ctx.monthlyInternEditContext);Object.assign(inputs,{monthlyInternEditName:{value:name},monthlyInternEditPhone:{value:entry.phone},monthlyInternEditDepartment:{value:'QA'},monthlyInternEditSaveBtn:{disabled:false},monthlyInternEditStatus:{},monthlyInternEditReloadBtn:{hidden:true},adminFocusSheet:{classList}}); if(file===clients[1])inputs.monthlyInternEditDeleteBtn={};},
   save:async(id='a')=>ctx.saveMonthlyInternChanges_(id),
   del:async(id='a')=>ctx.deleteMonthlyIntern_(id),
   pub:async()=>{inputs.internPublicationMonth={value:'2027-01'};await ctx.publishMonthlyInterns_()},
   restore:async()=>ctx.rollbackMonthlyInterns_(),
   error:code=>errors.some(e=>e.join(' ').includes(code))
 };
}
function mock(seed){
 let state=clone(seed),count=0,failRead=false,deny=false,attempts=0;
 const snap=x=>({exists:()=>x!=null,data:()=>clone(x)});
 return {state:async()=>clone(state),seed:async s=>{state=clone(s)},count:()=>count,attempts:()=>attempts,failRead:v=>failRead=v,deny:v=>deny=v,
   api:{doc:(_, ...p)=>p.join('/'),serverTimestamp:()=>'SERVER_TIME',getDocFromServer:async k=>{count++;if(failRead)throw Object.assign(Error('offline'),{code:'unavailable'});return snap(state[k])},
   runTransaction:async(_,fn)=>{attempts++;const before=clone(state),writes=new Map();const result=await fn({get:async k=>snap(before[k]),set:(k,v)=>writes.set(k,clone(v))});if(deny)throw Object.assign(Error('permission-denied'),{code:'permission-denied'});state={...state,...Object.fromEntries(writes)};return result;}}};
}
let env, sdk;
async function emulator(seed){
 const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
 sdk=require('firebase/firestore');
 env??=await initializeTestEnvironment({projectId:'demo-schneider-upgrade-regression',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(rulesPath,'utf8')}});
 const auth=env.authenticatedContext('qa-admin',{email:actor,email_verified:true}).firestore();
 const to=(x,write=false)=>x&&typeof x==='object'&&x.qaTimestamp?sdk.Timestamp.fromJSON(x.qaTimestamp):Array.isArray(x)?Array.from(x,v=>to(v,write)):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,write&&['publishedAt','snapshotSavedAt'].includes(k)&&v==='SERVER_TIME'?sdk.serverTimestamp():to(v,write)])):x;
 const from=x=>x instanceof sdk.Timestamp?{qaTimestamp:x.toJSON()}:Array.isArray(x)?x.map(from):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,from(v)])):x;
 const set=async s=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async ctx=>{const db=ctx.firestore();await sdk.setDoc(sdk.doc(db,'admins',actor),{active:true,role:'admin'});for(const [k,v] of Object.entries(s))await sdk.setDoc(sdk.doc(db,k),to(v))})};
 await set(seed);
 const state=async()=>{const result={};await env.withSecurityRulesDisabled(async ctx=>{for(const k of [A,P]){const s=await sdk.getDocFromServer(sdk.doc(ctx.firestore(),k));if(s.exists())result[k]=from(s.data())}});return result};
 const wrap=s=>({exists:()=>s.exists(),data:()=>from(s.data())});
 return {seed:set,state,api:{doc:(_, ...p)=>p.join('/'),serverTimestamp:()=>'SERVER_TIME',getDocFromServer:async k=>wrap(await sdk.getDocFromServer(sdk.doc(auth,k))),runTransaction:async(_,cb)=>sdk.runTransaction(auth,tr=>cb({get:async k=>wrap(await tr.get(sdk.doc(auth,k))),set:(k,v)=>tr.set(sdk.doc(auth,k),to(v,true))}))}};
}
(async()=>{
 const real=process.argv.includes('--emulator'),make=real?emulator:async s=>mock(s);let total=0,passed=0;
 for(const file of clients){
  if(real&&file===clients[0])continue; // served bundle on real SDK; both bundles against synthetic transaction model
  const name=file===clients[0]?'root':'served';
  async function test(title,fn,seed={[A]:roster()}){total++;try{const b=await make(seed),x=client(file,b);await x.sync();await fn(x,b);passed++;console.log('PASS',name,title)}catch(e){console.error('FAIL',name,title,e.stack)}}
  await test('edit preserves exact untouched metadata',async(x,b)=>{x.open();await x.save();const s=await b.state();assert.equal(s[A].entries[0].name,'Modified');eq(s[A].entries[1],rows()[1])});
  await test('delete preserves untouched metadata',async(x,b)=>{await x.del();const s=await b.state();eq(s[A].entries,rows().slice(1))});
  await test('stale edit after month rollover rejected, draft retained',async(x,b)=>{x.open();const after={[A]:jan(),[P]:previous()};await b.seed(after);await x.save();eq(await b.state(),after);assert.ok(x.error('INTERNS_CHANGED'));assert.equal(x.inputs.monthlyInternEditName.value,'Modified');assert.equal(x.inputs.monthlyInternEditReloadBtn.hidden,false)});
  await test('same-version metadata-only change rejected',async(x,b)=>{x.open();const after={[A]:roster()};after[A].entries[1].manuallyEditedAt='2026-12-24T12:00:00Z';await b.seed(after);await x.save();eq(await b.state(),after);assert.ok(x.error('INTERNS_CHANGED'))});
  await test('delete after confirmation race rejected',async(x,b)=>{const after={[A]:jan(),[P]:previous()};x.ctx.requestAdminConfirmation_=async()=>{await b.seed(after);return true};await x.del();eq(await b.state(),after);assert.ok(x.error('INTERNS_CHANGED'))});
  if(file===clients[1])await test('old editor deletion cannot rebind after refresh',async(x,b)=>{x.open();const after={[A]:jan(),[P]:previous()};await b.seed(after);await x.sync();await x.del();eq(await b.state(),after)});
  await test('publish January archives every December field',async(x,b)=>{await x.pub();const s=await b.state();assert.equal(s[A].monthKey,'2027-01');eq(s[P].entries,rows());assert.equal(s[P].version,'dec_v01')});
  await test('publication changed during confirmation blocked and preview retained',async(x,b)=>{const after={[A]:jan(),[P]:previous()};x.ctx.requestAdminConfirmation_=async()=>{await b.seed(after);return true};await x.pub();eq(await b.state(),after);assert.equal(x.ctx.monthlyInternsImportState.phase,'preview');assert.equal(x.ctx.monthlyInternsImportState.monthValue,'2027-01')});
  await test('backup-only race blocks publication',async(x,b)=>{const after={[A]:roster(),[P]:previous(jan())};x.ctx.requestAdminConfirmation_=async()=>{await b.seed(after);return true};await x.pub();eq(await b.state(),after)});
  await test('restore swaps exact previous and current',async(x,b)=>{await x.restore();const s=await b.state();assert.equal(s[A].monthKey,'2026-12');eq(s[A].entries,rows());assert.equal(s[P].monthKey,'2027-01')},{[A]:jan(),[P]:previous()});
  await test('restore rejects metadata-only change during confirmation',async(x,b)=>{const after={[A]:jan(),[P]:previous()};after[P].entries[1].manuallyEditedBy='changed@example.invalid';x.ctx.requestAdminConfirmation_=async()=>{await b.seed(after);return true};await x.restore();eq(await b.state(),after);assert.ok(x.error('INTERNS_CHANGED'))},{[A]:jan(),[P]:previous()});
  await test('first publish (no active or backup) succeeds',async(x,b)=>{await x.pub();const s=await b.state();assert.equal(s[A].monthKey,'2027-01');assert.equal(s[P],undefined)},{});
  await test('two sequential edits from newly opened forms work',async(x,b)=>{x.open('a','First');await x.save('a');delete x.inputs.monthlyInternEditDeleteBtn;x.open('c','Second');await x.save('c');const s=await b.state();assert.equal(s[A].entries[0].name,'First');assert.equal(s[A].entries[2].name,'Second');eq(s[A].entries[1],rows()[1])});
  await test('refresh retains draft and refuses stale write',async(x,b)=>{x.open();const after={[A]:jan(),[P]:previous()};await b.seed(after);await x.ctx.refreshMonthlyInternsAfterConflict_();assert.equal(x.ctx.monthlyInternsState.version,'jan_v01');assert.equal(x.inputs.monthlyInternEditName.value,'Modified');await x.save();eq(await b.state(),after)});
  await test('outdated build fails closed',async(x,b)=>{x.open();const before=await b.state();x.controls.remoteBuild='newer-deploy';await x.save();eq(await b.state(),before);assert.ok(x.error('INTERNS_CLIENT_OUTDATED'))});
  await test('offline mutation fails closed',async(x,b)=>{x.open();const before=await b.state();x.controls.online=false;await x.save();eq(await b.state(),before);assert.ok(x.error('INTERNS_OFFLINE'))});
  await test('actor changes during confirmation: no mutation',async(x,b)=>{const before=await b.state();x.ctx.requestAdminConfirmation_=async()=>{x.ctx.currentAdminEmail='other@example.invalid';return true};await x.del();eq(await b.state(),before)});
  if(!real){
   await test('server read unavailable leaves previous list read-only; reconnect recovers',async(x,b)=>{b.failRead(true);await x.ctx.loadCurrentMonthInterns_({force:true});assert.equal(x.ctx.monthlyInternsState.stale,true);assert.equal(x.ctx.monthlyInternsState.rosterIdentity,null);b.failRead(false);await x.ctx.loadCurrentMonthInterns_({force:true});assert.equal(x.ctx.monthlyInternsState.stale,undefined);assert.ok(x.ctx.monthlyInternsState.rosterIdentity)});
   await test('pageshow/visibility/online coalesce and refresh without rebinding form',async(x,b)=>{x.open();x.inputs.app={classList:{contains:()=>true}};x.ctx.initVerificationReturnMonitor_();await b.seed({[A]:jan()});const count=b.count();x.listeners.pageshow();x.listeners.visibilitychange();x.listeners.online();await x.ctx.internsReturnRefreshPromise;assert.equal(x.ctx.monthlyInternsState.version,'jan_v01');assert.ok(b.count()-count<=3);assert.equal(x.inputs.monthlyInternEditName.value,'Modified');await x.save();assert.equal((await b.state())[A].entries[0].name,'QA a')});
   await test('permission rejection does not mutate or clear draft',async(x,b)=>{x.open();b.deny(true);const before=await b.state();await x.save();eq(await b.state(),before);assert.equal(x.inputs.monthlyInternEditName.value,'Modified');assert.equal(x.inputs.monthlyInternEditSaveBtn.disabled,false)});
   await test('failed server read before publish is not interpreted as missing roster',async(x,b)=>{const before=await b.state();b.failRead(true);await x.pub();eq(await b.state(),before);assert.equal(b.attempts(),0)});
  }
 }
 console.log('TOTAL',total,'PASS',passed);if(passed!==total)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(env)await env.cleanup()});
