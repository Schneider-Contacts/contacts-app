// Synthetic queue, DOM, identity and Firestore doubles only. Never connects to real services.
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const app = fs.readFileSync(path.join(__dirname, '../assets/signature-duration-20261212-2000/app.js'), 'utf8');
const MODULE = fs.readFileSync(path.join(__dirname, '../assets/admin-home-queue-20261221/queue.js'), 'utf8');
function getFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  if (start < 0) throw Error('Missing production function: ' + name);
  const end = source.indexOf('\n}', start) + 2;
  return source.slice(start, end);
}
const CURRENT_HELPERS = ["getVerificationRequestByEmail_","getEffectiveVerificationRequestForUser_","getUserAccessState_","getLinkedJoinRequestForUser_","getPendingPasswordResetRequests_","getAdminAttentionItems_","normalizeEmail","normalizePhone","getAdminTimestampMillis_"].map(name => getFunction(app, name)).join('\n');
const ORIGINAL_HELPERS = CURRENT_HELPERS;
const PRODUCTION_OPEN = getFunction(app, 'openAdminPanel');

function makeHarness(data = {}, options = {}, baseline = false) {
  const calls = [], warnings = [], timers = new Map(), events = {}, observers = [];
  let sequence = 0, release;
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, { id, hidden: true, textContent: '', value: '',
      style: {}, focus() { env.focused = id; } });
    return nodes.get(id);
  }
  node('app').style.display = 'none'; node('adminPanel').style.display = 'none';
  node('login').style.display = 'block'; node('directoryWelcome').hidden = false;
  const gate = options.hold ? new Promise(resolve => { release = resolve; }) : null;
  const env = {
    document: { getElementById: node, visibilityState: 'visible',
      addEventListener(name, fn) { events[name] = fn; } },
    console: { warn(message) { warnings.push(message); } },
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} },
    addEventListener(name, fn) { events[name] = fn; },
    setTimeout(fn) { const id = ++sequence; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
    auth: { currentUser: null }, db: {},
    currentUserIsAdmin: false, currentUserHasAppAccess: false, currentAdminEmail: '',
    PASSWORD_RESET_REQUESTS_COLLECTION_NAME: 'passwordResetRequests',
    PROVISIONAL_ACCESS_DURATION_MS: 86400000,
    adminVerificationRequests: [], adminContactAddRequests: [], adminAllowedUsers: [],
    adminPasswordResetRequests: [], adminReports: [], adminManagers: [],
    adminPendingSummary: { loaded: false }, summaryReads: 0, opens: 0,
    adminActiveTab: 'people', adminActiveFilter: 'contacts', adminTabSearch: {},
    formatAdminTimestamp_: value => String(value || ''),
    getContactAddRequestTimestamp_: request => Number(request.createdAt) || 0,
    getReportTimestamp_: report => Number(report.createdAt) || 0,
    closePharmacologyView_() {}, resetAdminDataCache_() {}, syncAdminContactsFromDirectory_() {},
    resetAdminVisibleItems_() {}, updateAdminTabs() {}, scrollTo() {}, alert() {},
    async loadAdminPendingSummary_() { env.summaryReads++; return env.adminPendingSummary; },
    async loadAdminData() {},
    logout() { env.auth.currentUser = null; env.currentUserIsAdmin = false; },
    showLoginScreen() { node('app').style.display = 'none'; node('login').style.display = 'block'; },
    showAppForUser() { node('app').style.display = 'block'; node('login').style.display = 'none'; },
    updateAdminPendingBadges_() { node('adminPendingHomeCard').hidden = false;
      node('adminPendingHomeSummary').textContent = 'legacy cached count'; },
    updateAdminEntryVisibility_() {},
    firebaseApi: {
      collection(_db, name) { return {name}; },
      where(field, op, value) { return {field, op, value}; },
      query(collection, filter) { return {...collection, filter}; },
      async getDocs(query) {
        calls.push(query);
        if (gate) await gate;
        if (options.wait) await options.wait;
        if (options.fail === query.name) throw Error('Synthetic read failure');
        let list = data[query.name] || [];
        if (query.filter) list = list.filter(doc => query.filter.op === 'in'
          ? query.filter.value.includes(doc.status) : doc.status === query.filter.value);
        return {metadata: options.missingMetadata === query.name ? undefined : {
          fromCache: Boolean(options.cached === query.name),
          hasPendingWrites: Boolean(options.pendingWrites === query.name)}, docs: list.map((value, i) => ({id: value.docId || 'synthetic-' + i,
          data: () => ({...value})}))};
      }
    }
  };
  env.window = env;
  const f = new Function('env', 'with (env) {\n' +
    (baseline ? ORIGINAL_HELPERS : CURRENT_HELPERS) + '\n' +
    (baseline ? '' : PRODUCTION_OPEN + '\n' + MODULE.replace(/\}\)\(\);\s*$/,
      'window.__homeQueueTest = {refresh, sync, readModel, count, invalidate, snapshot: () => ({owner,total,loadedAt,pending:!!pending,suspended,generation})};\n})();')) +
    '\nreturn {api: window.__homeQueueTest, items: getAdminAttentionItems_};\n}');
  const value = f(env);
  return { ...value, env, calls, warnings, timers, node, events, observers,
    release: () => release && release(),
    login({verified=true, admin=true, access=true, uid='synthetic-manager', email='manager@example.test'} = {}) {
      env.auth.currentUser = {uid,email,emailVerified:verified};
      env.currentUserIsAdmin = admin; env.currentUserHasAppAccess = access;
      env.currentAdminEmail = email; env.showAppForUser();
    }
  };
}

const cases = [];
const check = (name, fn) => cases.push({name, fn});
const ok = (value, message='Assertion failed') => { if (!value) throw Error(message); };
const eq = (a,b,message='Values differ') => { if (JSON.stringify(a)!==JSON.stringify(b)) throw Error(message+' '+JSON.stringify(a)+' != '+JSON.stringify(b)); };
const now = Date.now();
function access(email='new@example.test', phone='0500000001', extra={}) {
  return {allowedUsers:[{docId:email, active:true, email, phone, phoneKey:'phone-1',
    accessReviewRequired:true, accessReviewStatus:'pending', ...extra}],
    allowedPhones:[{docId:'phone-1',active:true,email,phone}],
    verificationRequests:[{docId:email,email,phone,status:'pending'}]};
}
const request = (id,extra={}) => ({docId:id,status:'pending',email:'synthetic@example.test',firstName:'שם בדוי',...extra});
check('boot and signed-out focus make no admin reads', async()=>{
 const h=makeHarness();h.api.sync();h.events.focus();await h.env.loadAdminPendingSummary_();
 eq(h.calls.length,0);eq(h.env.summaryReads,0);ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');
});
for (const [label, options] of [
 ['ordinary user',{admin:false}],['unverified manager',{verified:false}],['unresolved app access',{access:false}]]) {
 check(label+' has no reads or visible counts',async()=>{const h=makeHarness({contactAddRequests:[request('one')]});h.login(options);await h.api.refresh(true);await h.env.loadAdminPendingSummary_();eq(h.calls.length,0);eq(h.env.summaryReads,0);ok(h.node('adminPendingHomeCard').hidden);});
}
check('one pending contact proposal is a compact numeric alert',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]});h.login();await h.api.refresh();
 eq(h.api.snapshot().total,1);eq(h.node('adminPendingHomeSummary').textContent,'1 פנייה לטיפול');ok(!h.node('adminPendingHomeCard').hidden);
});
check('one real access request is included',async()=>{const h=makeHarness(access());h.login();await h.api.refresh();eq(h.api.snapshot().total,1);});
check('linked join and access are counted once, including legacy default request type',async()=>{
 const data=access();data.contactAddRequests=[request('join',{email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true})];
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,1);
});
check('different phone keeps access and contact requests independent',async()=>{
 const data=access();data.contactAddRequests=[request('other',{email:'new@example.test',phone:'0500000002',grantAccessOnApproval:true})];
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,2);
});
check('contact update never collapses a separate access request',async()=>{
 const data=access();data.contactAddRequests=[request('edit',{requestType:'contact_update',email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true})];
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,2);
});
check('empty and handled queues stay hidden without displaying zero',async()=>{
 const h=makeHarness({contactAddRequests:[request('done',{status:'approved'}),request('no',{status:'rejected'})],contactReports:[{docId:'done',status:'resolved'}],passwordResetRequests:[{docId:'approved',status:'approved',approvedUntil:now+600000}]});
 h.login();await h.api.refresh();eq(h.api.snapshot().total,0);ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');
});
check('many: all four actionable queue types, no personal details in home text',async()=>{
 const data=access();data.contactAddRequests=[request('a'),request('b')];data.passwordResetRequests=[{docId:'reset',status:'pending',requestExpiresAt:now+600000}];data.contactReports=[{docId:'report',status:'open',details:'private synthetic detail'}];
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,5);eq(h.node('adminPendingHomeSummary').textContent,'5 פניות לטיפול');
 ok(!h.node('adminPendingHomeSummary').textContent.includes('@'));ok(!h.calls.some(q=>q.name==='contacts'));
});
check('expired or already-approved password recovery is not another manager task',async()=>{
 const h=makeHarness({passwordResetRequests:[{docId:'old',status:'pending',requestExpiresAt:now-600000},{docId:'approved',status:'approved',approvedUntil:now+600000}]});h.login();await h.api.refresh();eq(h.api.snapshot().total,0);
});
check('legacy access review without verification document still counts',async()=>{
 const data=access();data.verificationRequests=[];const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,1);
});
check('permanent verified access excludes a stale pending verification document',async()=>{
 const h=makeHarness(access('new@example.test','0500000001',{accessReviewRequired:false,authState:'verified'}));h.login();await h.api.refresh();eq(h.api.snapshot().total,0);
});
check('repeated snapshot document IDs do not inflate the total',async()=>{
 const h=makeHarness({contactAddRequests:[request('same'),request('same')]});h.login();await h.api.refresh();eq(h.api.snapshot().total,1);
});
check('partial query failure is unknown, never a partial count or verified zero',async()=>{
 const options={fail:'allowedPhones'},h=makeHarness({contactAddRequests:[request('one')]},options);h.login();await h.api.refresh();
 eq(h.api.snapshot().total,null);eq(h.api.snapshot().loadedAt,0);ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');eq(h.warnings,['Admin home queue could not be checked']);
 delete options.fail;await h.api.refresh(true);eq(h.api.snapshot().total,1);
});
check('a late reply after logout cannot restore a count or issue another read',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]},{hold:true});h.login();const p=h.api.refresh();eq(h.calls.length,6);h.env.logout();h.release();await p;h.events.focus();await h.env.loadAdminPendingSummary_();
 eq(h.calls.length,6);eq(h.api.snapshot().total,null);ok(h.node('adminPendingHomeCard').hidden);eq(h.env.summaryReads,0);
});
check('login screen stops reads before stale role flags are reset',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]});h.login();await h.api.refresh();h.env.showLoginScreen();h.events.focus();await h.env.loadAdminPendingSummary_();eq(h.calls.length,6);ok(h.node('adminPendingHomeCard').hidden);
});
check('stale admin flags for another identity never authorize a read',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]});h.login();await h.api.refresh();h.env.auth.currentUser={uid:'ordinary',email:'ordinary@example.test',emailVerified:true};h.env.updateAdminEntryVisibility_();await h.api.refresh(true);
 eq(h.calls.length,6);eq(h.api.snapshot().total,null);ok(h.node('adminPendingHomeCard').hidden);
});
check('late old-admin result cannot leak into a regular-user login',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]},{hold:true});h.login();const p=h.api.refresh();h.env.logout();h.login({admin:false,uid:'ordinary',email:'ordinary@example.test'});h.release();await p;eq(h.calls.length,6);ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');
});
check('home shortcut uses the real management entry and correct attention queue',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]});h.login();await h.api.refresh();h.node('adminSearchInput').value='old query';h.env.openAdminHomeQueue_();
 eq(h.env.adminActiveTab,'attention');eq(h.env.adminActiveFilter,'all');eq(h.node('adminSearchInput').value,'');eq(h.node('adminPanel').style.display,'block');eq(h.env.focused,'adminScreenTitle');await Promise.resolve();
});
check('refresh after treatment removes handled items and includes new requests',async()=>{
 const data={contactAddRequests:[request('one')]},h=makeHarness(data);h.login();await h.api.refresh();data.contactAddRequests[0].status='approved';data.contactAddRequests.push(request('two'));await h.env.loadAdminData();await h.api.refresh();eq(h.api.snapshot().total,1);data.contactAddRequests[1].status='rejected';await h.env.loadAdminData();await h.api.refresh();eq(h.api.snapshot().total,0);ok(h.node('adminPendingHomeCard').hidden);
});
check('leaving Home or hiding the tab stops polling; returning uses current data',async()=>{
 const data={contactAddRequests:[request('one')]},h=makeHarness(data);h.login();await h.api.refresh();ok(h.timers.size===1);h.node('directoryWelcome').hidden=true;h.api.sync();eq(h.timers.size,0);ok(h.node('adminPendingHomeCard').hidden);h.env.document.visibilityState='hidden';h.events.visibilitychange();eq(h.calls.length,6);h.env.document.visibilityState='visible';h.node('directoryWelcome').hidden=false;h.api.sync();await h.api.refresh();ok(!h.node('adminPendingHomeCard').hidden);const timer=[...h.timers.values()][0];data.contactAddRequests.push(request('two'));await timer();eq(h.api.snapshot().total,2);
});
check('parallel refreshes share one authorized in-flight request',async()=>{
 const h=makeHarness({contactAddRequests:[request('one')]},{hold:true});h.login();const p=h.api.refresh(),p2=h.api.refresh(true);eq(h.calls.length,6);h.release();await Promise.all([p,p2]);eq(h.api.snapshot().total,1);
});
check('pending queues are filtered; verification history suppresses handled legacy requests',async()=>{
 const h=makeHarness();h.login();await h.api.refresh();eq(h.calls.map(q=>q.name),['allowedUsers','allowedPhones','verificationRequests','passwordResetRequests','contactAddRequests','contactReports']);
 eq(h.calls.find(q=>q.name==='verificationRequests').filter,undefined);eq(h.calls.find(q=>q.name==='contactAddRequests').filter.value,'pending');eq(h.calls.find(q=>q.name==='contactReports').filter.value,'open');
});
check('home source guards also clear legacy count badges for non-admins',async()=>{
 const h=makeHarness();h.env.updateAdminPendingBadges_();ok(h.node('adminPendingHomeCard').hidden);ok(h.node('adminOpenPendingBadge').hidden);eq(h.node('adminOpenPendingBadge').textContent,'');
});
check('explicit queue snapshot keeps existing default queue behavior',async()=>{
 const data=access();data.contactAddRequests=[request('join',{email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true})];data.contactReports=[{docId:'r',status:'open'}];data.passwordResetRequests=[{docId:'reset',status:'pending'}];
 const h=makeHarness(data);h.login();await h.api.refresh();const model=await h.api.readModel('manager@example.test');const legacy=makeHarness();
 for(const env of [h.env,legacy.env])Object.assign(env,{adminAllowedUsers:model.users,adminVerificationRequests:model.verificationRequests,adminContactAddRequests:model.contactRequests,adminReports:model.reports,adminPasswordResetRequests:model.passwordResetRequests,currentAdminEmail:model.adminEmail});
 eq(h.items(),legacy.items());eq(h.items(model),legacy.items());eq(h.items(model).map(item=>item.kind),['reset','contact','report']);
});

check('handled verification record suppresses stale pending user flags',async()=>{
 const data=access();data.verificationRequests[0].status='approved';
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,0);
});


check('slow same-identity refresh retains a server-confirmed contact-only count',async()=>{
 const options={},data={contactAddRequests:[request('one')]},h=makeHarness(data,options);
 h.login();await h.api.refresh();let finish;options.wait=new Promise(resolve=>finish=resolve);
 data.contactAddRequests.push(request('two'));const p=h.api.refresh(true);
 eq(h.api.snapshot().total,1);ok(!h.node('adminPendingHomeCard').hidden);
 eq(h.node('adminPendingHomeSummary').textContent,'1 פנייה לטיפול');
 finish();await p;eq(h.api.snapshot().total,2);ok(!h.node('adminPendingHomeCard').hidden);
});
check('server-confirmed zero hides the previous count only after refresh finishes',async()=>{
 const options={},data={contactAddRequests:[request('one')]},h=makeHarness(data,options);
 h.login();await h.api.refresh();let finish;options.wait=new Promise(resolve=>finish=resolve);
 data.contactAddRequests=[];const p=h.api.refresh(true);ok(!h.node('adminPendingHomeCard').hidden);
 finish();await p;eq(h.api.snapshot().total,0);ok(h.node('adminPendingHomeCard').hidden);
});
check('management refresh retains the prior confirmed number until the new read completes',async()=>{
 const options={},h=makeHarness({contactAddRequests:[request('one')]},options);h.login();await h.api.refresh();
 let finish;options.wait=new Promise(resolve=>finish=resolve);await h.env.loadAdminData();
 ok(!h.node('adminPendingHomeCard').hidden);eq(h.api.snapshot().total,1);
 finish();await h.api.refresh();eq(h.api.snapshot().total,1);
});
check('failed refresh clears a previous confirmed number',async()=>{
 const options={},h=makeHarness({contactAddRequests:[request('one')]},options);h.login();await h.api.refresh();
 options.fail='contactAddRequests';await h.api.refresh(true);eq(h.api.snapshot().total,null);
 ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');
});
for(const name of ['allowedUsers','allowedPhones','verificationRequests','passwordResetRequests','contactAddRequests','contactReports']){
 check('mixed cache result from '+name+' invalidates the whole server summary',async()=>{
  const options={},h=makeHarness({contactAddRequests:[request('one')]},options);h.login();await h.api.refresh();
  options.cached=name;await h.api.refresh(true);eq(h.api.snapshot().total,null);
  ok(h.node('adminPendingHomeCard').hidden);eq(h.node('adminPendingHomeSummary').textContent,'');
 });
}
for(const [flag,value] of [['missingMetadata','allowedUsers'],['pendingWrites','contactReports']]){
 check(flag+' is not accepted as a server-confirmed result',async()=>{
  const h=makeHarness({contactAddRequests:[request('one')]},{[flag]:value});h.login();await h.api.refresh();
  eq(h.api.snapshot().total,null);ok(h.node('adminPendingHomeCard').hidden);
 });
}
check('getDocsFromServer is preferred and its metadata is still checked',async()=>{
 const options={},h=makeHarness({contactAddRequests:[request('one')]},options);let serverReads=0;
 const read=h.env.firebaseApi.getDocs;
 h.env.firebaseApi.getDocs=async()=>{throw Error('cache-capable path must not be used');};
 h.env.firebaseApi.getDocsFromServer=async q=>{serverReads++;return read(q);};
 h.login();await h.api.refresh();eq(serverReads,6);eq(h.api.snapshot().total,1);
 options.cached='allowedPhones';await h.api.refresh(true);eq(serverReads,12);eq(h.api.snapshot().total,null);
});
check('permission loss hides the retained count immediately during a slow refresh',async()=>{
 const options={},h=makeHarness({contactAddRequests:[request('one')]},options);h.login();await h.api.refresh();
 let finish;options.wait=new Promise(resolve=>finish=resolve);const p=h.api.refresh(true);
 h.env.currentUserHasAppAccess=false;h.env.updateAdminEntryVisibility_();ok(h.node('adminPendingHomeCard').hidden);
 finish();await p;eq(h.api.snapshot().total,null);eq(h.calls.length,12);
});
check('the full queue is counted beyond the management display page limit, with join/access deduplication',async()=>{
 const data=access();data.contactAddRequests=Array.from({length:175},(_,i)=>request('proposal-'+i));
 data.contactAddRequests.push(request('join',{email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true}));
 data.contactReports=[{docId:'open-report',status:'open'},{docId:'closed',status:'resolved'}];
 data.passwordResetRequests=[{docId:'reset',status:'pending'},{docId:'approved',status:'approved',approvedUntil:now+600000}];
 const h=makeHarness(data);h.login();await h.api.refresh();eq(h.api.snapshot().total,178);
});

// Synthetic live SDK. Query registrations, server batches and the local clock
// are independent. The unchanged one-shot harness is also the differential oracle.
function live(data = {}) {
  const h = makeHarness(data);
  const active = new Set(), history = [], barriers = new Set();
  let time = now;
  h.env.Date = class extends Date { static now() { return time; } };
  h.env.firebaseApi.limit = n => ({limit:n});
  h.env.firebaseApi.query = (q, part) => part.limit ? {...q,limit:part.limit} : {...q,filter:part};
  h.env.firebaseApi.onSnapshot = (q, options, next, error) => {
    eq(options.includeMetadataChanges, true);
    const watch = { q, next, error };
    history.push(watch);
    active.add(watch);
    return () => active.delete(watch);
  };
  h.env.firebaseApi.onSnapshotsInSync = (db, fn) => {
    barriers.add(fn);
    return () => barriers.delete(fn);
  };
  function send(w, metadata = {}) {
    const f = w.q.filter;
    const list = (data[w.q.name] || []).filter(d => !f ||
      (f.op === 'in' ? f.value.includes(d[f.field]) : f.value === d[f.field]));
    w.next({metadata: metadata === null ? undefined :
      {fromCache:false, hasPendingWrites:false, ...metadata},
      docs: list.slice(0,w.q.limit).map((d,i) => ({id:d.docId || 'id'+i, data:() => ({...d})}))});
  }
  const flush = () => [...barriers].forEach(f => f());
  const source = name => [...active].find(w => w.q.name === name);
  function batch() {
    const targets = [...active];
    targets.forEach(w => send(w));
    flush();
    // Initial results of listeners installed by the group callback.
    for (const w of active) if (!targets.includes(w)) send(w);
    flush();
  }
  function tick() {
    time += 60000;
    const jobs = [...h.timers.values()];
    h.timers.clear();
    jobs.forEach(f => f());
  }
  return {...h, active, history, barriers, source, send, flush, batch, tick,
    total: () => h.api.snapshot().total};
}
check('live: five filtered queries, no polls, no access scans, no duplicate subscriptions',()=>{
  const h=live({contactAddRequests:[request('1'),request('1')]});
  h.login();h.batch();eq(h.total(),1);
  for(let i=0;i<480;i++){h.tick();h.events.focus();h.api.sync();h.observers[0]();}
  eq(h.history.length,5);eq(h.active.size,5);eq(h.barriers.size,1);eq(h.calls.length,0);
  ok(h.history.every(w=>w.q.filter));eq(h.source('allowedPhones'),undefined);
  eq(h.source('allowedUsers').q.filter,{field:'accessReviewRequired',op:'==',value:true});
  eq(h.source('allowedUsers').q.limit,1);eq(h.source('verificationRequests').q.limit,1);
  eq(h.source('verificationRequests').q.filter.value,['pending','temporary_active']);
});
check('live: no partial initial, multi-query or expanded count, even across late callbacks',()=>{
  const data={contactAddRequests:[request('join',{email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true})]};
  const h=live(data);h.login();
  const initial=[...h.active];
  for(const w of initial.slice(0,-1)){h.send(w);h.flush();eq(h.total(),null);}
  h.send(initial.at(-1));eq(h.total(),null);h.flush();eq(h.total(),1);
  Object.assign(data,access());
  const old=h.source('verificationRequests');
  h.send(old);h.flush();eq(h.active.size,6);eq(h.history.length,8);
  h.send(old,{fromCache:true});old.error(Error('obsolete query'));eq(h.total(),1);
  h.send(h.source('allowedUsers'));h.send(h.source('verificationRequests'));h.flush();
  eq(h.total(),1);h.send(h.source('allowedPhones'));h.flush();eq(h.total(),1);
  data.contactAddRequests.push(request('other'));
  h.send(h.source('contactAddRequests'));eq(h.total(),1);
  data.contactReports=[{docId:'r',status:'open'}];
  h.send(h.source('contactReports'));eq(h.total(),1);h.flush();eq(h.total(),3);
  data.allowedPhones[0].active=false;h.send(h.source('allowedPhones'));h.flush();eq(h.total(),3);
  data.contactAddRequests=[];h.send(h.source('contactAddRequests'));h.flush();eq(h.total(),1);
  data.allowedPhones[0].active=true;h.send(h.source('allowedPhones'));h.flush();eq(h.total(),2);
  for(let i=0;i<480;i++){h.tick();h.events.focus();}
  eq(h.history.length,8);eq(h.calls.length,0);
});
check('live: expired password reset disappears without an SDK event or a read',()=>{
  const data={passwordResetRequests:[{docId:'r',status:'pending',requestExpiresAt:now+61000}]};
  const h=live(data);h.login();h.batch();eq(h.total(),1);eq(h.timers.size,1);
  h.tick();eq(h.total(),1);h.tick();eq(h.total(),0);eq(h.timers.size,0);
  eq(h.history.length,5);eq(h.calls.length,0);ok(h.node('adminPendingHomeCard').hidden);
});
check('live: every source must be server confirmed and can recover with metadata alone',()=>{
  const h=live(access());h.login();h.batch();eq(h.total(),1);
  for(const w of h.active)for(const bad of [null,{fromCache:true},{hasPendingWrites:true}]){
    h.send(w,bad);h.flush();eq(h.total(),null);eq(h.node('adminPendingHomeSummary').textContent,'');
    h.send(w);h.flush();eq(h.total(),1);
  }
  eq(h.history.length,8);eq(h.calls.length,0);
});
check('live: permission denial and network failure detach all sources and back off',()=>{
  const h=live(access());h.login();h.batch();
  h.source('allowedPhones').error({code:'permission-denied'});eq(h.total(),null);
  eq(h.active.size,0);eq(h.barriers.size,0);eq(h.timers.size,1);
  h.events.focus();h.api.sync();eq(h.history.length,8);eq(h.calls.length,0);
  h.tick();h.batch();eq(h.total(),1);
  h.source('contactReports').error({code:'unavailable'});eq(h.total(),null);
  h.env.logout();h.tick();eq(h.active.size,0);eq(h.timers.size,0);eq(h.history.length,16);
});
check('live: ordinary users, unverified admins and unresolved access never subscribe',()=>{
  for(const options of [{admin:false},{verified:false},{access:false}]){
    const h=live(access());h.login(options);h.events.focus();h.tick();h.batch();
    eq(h.history.length,0);eq(h.calls.length,0);eq(h.total(),null);
  }
});
check('live: navigation, page cache, visibility, role change and stale sessions',()=>{
  const data=access(),h=live(data);h.login();h.batch();eq(h.total(),1);
  const old=[...h.active],oldFlush=[...h.barriers][0];
  h.node('directoryWelcome').hidden=true;h.api.sync();eq(h.active.size,0);eq(h.total(),null);
  h.node('directoryWelcome').hidden=false;h.api.sync();h.batch();eq(h.total(),1);
  h.env.document.visibilityState='hidden';h.events.visibilitychange();eq(h.active.size,0);
  h.env.document.visibilityState='visible';h.events.visibilitychange();h.batch();eq(h.total(),1);
  h.events.pagehide();eq(h.active.size,0);h.events.pageshow();h.batch();eq(h.total(),1);
  h.env.currentUserHasAppAccess=false;h.env.updateAdminEntryVisibility_();
  eq(h.active.size,0);eq(h.total(),null);eq(h.barriers.size,0);
  h.env.logout();data.allowedUsers=[];data.verificationRequests=[];
  h.login({uid:'second',email:'second@example.test'});h.batch();eq(h.total(),0);
  old.forEach(w=>{h.send(w);w.error(Error('late'));});oldFlush();eq(h.total(),0);eq(h.active.size,5);
  h.env.showLoginScreen();eq(h.active.size,0);eq(h.total(),null);
});
check('live: a pending verification alone triggers the access join and respects phone aliases',()=>{
  const data=access();delete data.allowedUsers[0].accessReviewRequired;
  Object.assign(data.allowedPhones[0],{docId:'legacy-phone',phoneKey:'phone-1'});
  Object.assign(data.verificationRequests[0],{docId:'legacy-id',email:' NEW@example.test '});
  const h=live(data);h.login();h.batch();eq(h.total(),1);
  data.verificationRequests[0].status='approved';h.batch();eq(h.total(),0);
  data.allowedUsers[0].accessReviewRequired=true;h.batch();eq(h.total(),0);
  data.verificationRequests=[];h.batch();eq(h.total(),1);
  data.allowedUsers[0].active=false;h.batch();eq(h.total(),0);
});
check('live: no truncation beyond first page, ambiguous joins stay independent',()=>{
  const data=access(),join={email:'new@example.test',phone:'0500000001',grantAccessOnApproval:true};
  data.contactAddRequests=Array.from({length:175},(_,i)=>request('r'+i));
  data.contactAddRequests.push(request('a',join),request('b',join));
  const h=live(data);h.login();h.batch();eq(h.total(),178);
  data.contactAddRequests.pop();h.batch();eq(h.total(),176);
  data.contactAddRequests.at(-1).requestType='self_update';h.batch();eq(h.total(),177);
});
check('live: first inactive review flag cannot conceal further requests',()=>{
  const data=access();data.verificationRequests=[];
  data.allowedUsers.unshift({docId:'a',active:false,accessReviewRequired:true});
  const h=live(data);h.login();h.batch();eq(h.total(),1);eq(h.active.size,6);
  ok([...h.active].every(w=>!w.q.limit));
});
check('live: 504 synthetic cold starts agree with the six-read model',async()=>{
  let cases=0;
  for(const review of [true,false,undefined])
  for(const status of ['', 'pending','temporary_active','rejected','revoked','approved'])
  for(const requestStatus of [null,'pending','approved','temporary_active','rejected','revoked','expired'])
  for(const variation of ['normal','blocked','missingPhone','verified']){
    const data=access('new@example.test','0500000001',{active:variation!=='blocked',
      accessReviewRequired:review,accessReviewStatus:status,
      authState:variation==='verified'?'verified':'',temporaryAccessUntil:now+600000});
    if(variation==='missingPhone')data.allowedPhones=[];
    if(requestStatus)data.verificationRequests[0].status=requestStatus;
    else data.verificationRequests=[];
    data.contactAddRequests=[request('a',{email:'new@example.test',phone:'0500000001',
      grantAccessOnApproval:cases%2===0})];
    const original=makeHarness(data);original.login();await original.api.refresh();
    const next=live(data);next.login();next.batch();
    eq(next.total(),original.api.snapshot().total,'cold case '+cases);cases++;
  }
  eq(cases,504);
});
for (const {name, fn} of cases) test(name, fn);
