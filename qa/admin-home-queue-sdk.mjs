// Test-only SDK double. Every record is synthetic and all external requests are blocked.
const T=window.__adminHomeFixture;
const copy=value=>structuredClone(value);
const snap=ref=>({id:ref.id,ref,exists:()=>Object.hasOwn(T.docs,ref.path),data:()=>copy(T.docs[ref.path]),metadata:{fromCache:false,hasPendingWrites:false}});
export const initializeApp=config=>({test:true,options:config});
export const getAuth=()=>T.auth;
export const getFirestore=()=>({test:true});
export const browserLocalPersistence={},browserSessionPersistence={};
export const setPersistence=async()=>{};
export const onAuthStateChanged=(auth,cb)=>{T.authCallbacks.push(cb);queueMicrotask(()=>cb(auth.currentUser));return()=>{}};
export const signInWithEmailAndPassword=async(auth,email,password)=>{if(password!=='synthetic-password')throw Error('Synthetic credential mismatch');T.signIns++;auth.currentUser={uid:'synthetic-'+email,email,emailVerified:true,getIdToken:async()=> 'synthetic-token'};T.authCallbacks.forEach(cb=>cb(auth.currentUser));return {user:auth.currentUser}};
export const signOut=async auth=>{T.signOuts++;auth.currentUser=null;T.authCallbacks.forEach(cb=>cb(null))};
export const reload=async()=>{};
export const createUserWithEmailAndPassword=async()=>{throw Error('Signup is outside this fixture')};
export const sendEmailVerification=async()=>{};
export const sendPasswordResetEmail=async()=>{};
export const deleteUser=async()=>{};
export const doc=(_db,...parts)=>{if(_db?.path){if(!parts.length)parts=['synthetic-'+(++T.sequence)];parts=[_db.path,...parts]};return {path:parts.join('/'),id:parts.at(-1)}};
export const collection=(_db,...parts)=>({path:parts.join('/'),id:parts.at(-1)});
export const where=(field,op,value)=>({kind:'where',field,op,value});
export const orderBy=(...args)=>({kind:'orderBy',args});
export const limit=n=>({kind:'limit',n});
export const query=(ref,...filters)=>({...ref,filters:[...(ref.filters||[]),...filters]});
export const getDoc=async ref=>{T.reads.push(ref.path);return snap(ref)};
export const getDocFromServer=getDoc;
function list(ref){let docs=Object.keys(T.docs).filter(p=>p.startsWith(ref.path+'/')&&p.split('/').length===ref.path.split('/').length+1).map(p=>snap({path:p,id:p.split('/').at(-1)}));for(const f of ref.filters||[]){if(f.kind==='where')docs=docs.filter(d=>{let v=d.data()[f.field];return f.op==='=='?v===f.value:f.op==='in'?f.value.includes(v):true});if(f.kind==='limit')docs=docs.slice(0,f.n)}return docs}
export const getDocs=async ref=>{T.reads.push(ref.path+'/*');const docs=list(ref);return {docs,size:docs.length,empty:!docs.length,metadata:{fromCache:false,hasPendingWrites:false},forEach:cb=>docs.forEach(cb)}};
export const getDocsFromServer=async ref=>{T.queueReads.push({path:ref.path,at:performance.now(),uid:T.auth.currentUser?.uid});const delay=T.queueDelay||0;if(delay)await new Promise(r=>setTimeout(r,delay));if(T.queueFailure===ref.path)throw Object.assign(Error('Synthetic server unavailable'),{code:'unavailable'});const docs=list(ref);return {docs,size:docs.length,empty:!docs.length,metadata:T.missingMetadata===ref.path?undefined:{fromCache:T.cachedSource===ref.path,hasPendingWrites:T.pendingSource===ref.path}}};
export const getCountFromServer=async ref=>({data:()=>({count:list(ref).length})});
function write(ref,data,options){T.writes.push({path:ref.path,keys:Object.keys(data)});T.docs[ref.path]=options?.merge?{...T.docs[ref.path],...copy(data)}:copy(data)}
export const setDoc=async(ref,data,options)=>write(ref,data,options);
export const updateDoc=async(ref,data)=>write(ref,data,{merge:true});
export const deleteDoc=async ref=>{T.writes.push({path:ref.path,delete:true});delete T.docs[ref.path]};
export const addDoc=async(ref,data)=>{const d=doc(null,ref.path,'synthetic-'+(++T.sequence));write(d,data);return d};
export const writeBatch=()=>{const actions=[];return {set:(...args)=>actions.push(()=>write(...args)),update:(r,d)=>actions.push(()=>write(r,d,{merge:true})),delete:r=>actions.push(()=>delete T.docs[r.path]),commit:async()=>actions.forEach(fn=>fn())}};
export const runTransaction=async(_db,fn)=>{const batch=writeBatch();const result=await fn({get:getDoc,set:batch.set,update:batch.update,delete:batch.delete});await batch.commit();return result};
export const serverTimestamp=()=>Date.now();
export const increment=n=>n;
const originalSnapshot=(ref,cb)=>{let active=true;queueMicrotask(async()=>{if(active)cb(ref.path.split('/').length%2?await getDocs(ref):snap(ref))});return()=>{active=false}};

// The live Home queries share one in-sync event per synthetic server batch.
const watches = new Set(), barriers = new Set();
let batch = 0;
function deliver(targets) {
  for (const watch of targets) {
    if (!watches.has(watch)) continue;
    const {ref, next, fail} = watch;
    if (T.queueFailure === ref.path) { fail(Error('Synthetic failure')); continue; }
    const docs = list(ref);
    next({ docs, metadata: T.missingMetadata === ref.path ? undefined : {
      fromCache: T.cachedSource === ref.path, hasPendingWrites: T.pendingSource === ref.path
    }});
  }
  for (const flush of [...barriers]) flush();
}
const emitQueue = () => {
  const targets = [...watches], ticket = ++batch;
  setTimeout(() => { if (ticket === batch) deliver(targets); }, T.queueDelay || 0);
};
export const onSnapshot = (ref, options, next, fail) => {
  if (typeof options === 'function') return originalSnapshot(ref, options);
  if (!options.includeMetadataChanges) throw Error('Metadata events required');
  const watch = {ref, next, fail};
  T.queueReads.push({path:ref.path, at:performance.now(), uid:T.auth.currentUser?.uid,
    filtered:Boolean(ref.filters?.length)});
  watches.add(watch);
  queueMicrotask(() => deliver([watch]));
  return () => watches.delete(watch);
};
export const onSnapshotsInSync = (_db, cb) => {
  T.emitQueue = emitQueue;
  barriers.add(cb);
  queueMicrotask(() => { if (barriers.has(cb)) cb(); });
  return () => barriers.delete(cb);
};
