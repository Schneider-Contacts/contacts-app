// Self-contained so the optional browser test can use exactly the same store.
function makeRosterStore(assert) {
  const copy = structuredClone;
  const admin = 'admin@example.invalid', author = 'prior@example.invalid';
  const DEC = '2026-12', JAN = '2027-01';
  const december = {monthKey:DEC,monthLabel:'דצמבר 2026',schemaVersion:2,kind:'monthly_interns_active',
    version:'dec-v1',recordCount:1,sourceFileName:'dec.xlsx',publishedBy:author,publishedAt:100,
    entries:[{id:'dec1',name:'דנה בדיקה',phone:'+972500000002',department:'ילדים',manuallyEdited:true}]};
  const november = {...december,kind:'monthly_interns_previous',monthKey:'2026-11',monthLabel:'נובמבר 2026',
    version:'nov-v1',sourceFileName:'nov.xlsx',snapshotSavedAt:101,snapshotSavedBy:author,
    entries:[{id:'nov1',name:'אור בדיקה',phone:'+972500000003',department:'מיון'}]};
  // In-memory model of monthlyInterns only. Identity flags are inputs, not a rules engine.
  function firestore(seed) {
    const f = {docs:copy(seed),role:'admin',verified:true,email:admin,reads:[],logs:[],attempts:[],commits:0};
    const isAdmin = () => f.role==='admin' && f.verified;
    function allowed(ok){if(!ok)throw Object.assign(new Error('permission-denied'),{code:'permission-denied'})}
    function snapshot(id,store) {
      f.reads.push(id);
      allowed(isAdmin() || (id==='active' && f.role==='reader'));
      const data=copy(store[id]);
      return {exists:()=>!!data,data:()=>copy(data)};
    }
    function validate(id,d) {
      allowed(isAdmin() && d.kind==='monthly_interns_'+id && d.schemaVersion===2 &&
        typeof d.version==='string' && d.version.length>=3 && d.version.length<=120 &&
        /^20\d\d-(0[1-9]|1[0-2])$/.test(d.monthKey) && typeof d.monthLabel==='string' &&
        d.monthLabel.length>=3 && d.monthLabel.length<=80 && Array.isArray(d.entries) &&
        d.entries.length===d.recordCount && d.recordCount<=500 &&
        typeof d.sourceFileName==='string' && d.sourceFileName.length<=240 &&
        typeof d.publishedBy==='string' && d.publishedBy.length<=320 &&
        (id==='active'?d.publishedBy:d.snapshotSavedBy)===f.email);
    }
    f.api = {
      doc(db,collection,id) {
        if(db==='admin_actions' && !collection) return 'audit';
        assert.equal(collection,'monthlyInterns'); assert.ok(['active','previous'].includes(id)); return id;
      },
      collection(db,name){assert.equal(name,'admin_actions');return name},
      async setDoc(ref,d){assert.equal(ref,'audit');allowed(isAdmin());f.logs.push(copy(d))},
      serverTimestamp:()=>({serverTime:true}),
      async getDoc(id){
        const snap=snapshot(id,f.docs);
        if(f.delay){const wait=f.delay;f.delay=null;await wait}
        return snap;
      },
      async runTransaction(db,fn) {
        for(let n=0;n<2;n++) {
          const start=copy(f.docs), writes={}, trace={reads:[],writes:[]};
          f.attempts.push(trace);
          const result=await fn({
            async get(id){assert.equal(trace.writes.length,0);trace.reads.push(id);return snapshot(id,start)},
            set(id,d){trace.writes.push(id);writes[id]=copy(d)}
          });
          if(!n && f.conflict){f.conflict(f.docs);continue}
          for(const [id,d] of Object.entries(writes)){
            validate(id,d);
            for(const k in d) if(d[k]?.serverTime) d[k]=102+f.commits;
          }
          if(f.abort) throw new Error('aborted before commit');
          f.docs={...f.docs,...writes}; f.commits++;
          return result;
        }
      }
    };
    return f;
  }
  return {DEC,JAN,december,november,admin,author,firestore};
}
module.exports = makeRosterStore;
