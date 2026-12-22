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

for (const {name, fn} of cases) test(name, fn);
