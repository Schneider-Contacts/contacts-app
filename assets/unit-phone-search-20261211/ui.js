/* Protected institutional catalog. Data is fetched only through the dedicated server boundary. */
(function () {
  'use strict';
  const catalogPath = ['institutionalUnitCatalogs', 'published'];
  const app = document.getElementById('app');
  const view = document.getElementById('unitDirectoryView');
  if (!app || !view) return;
  const search = document.getElementById('unitDirectorySearch');
  const content = document.getElementById('unitDirectoryContent');
  const status = document.getElementById('unitDirectoryStatus');
  const heading = document.getElementById('unitDirectoryTitle');
  let opened = false, request = 0, context = null;
  let state = { phase: 'idle', units: [] };
  const historyKey = 'contactsInstitutionalUnits';
  const token = 'units-' + Date.now() + '-' + Math.random();
  const text = (tag, value, cls) => { const element=document.createElement(tag);element.textContent=value;if(cls)element.className=cls;return element; };
  const normal = value => String(value || '').replace(/[״"'׳]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
  function mayReadCatalog() {
    if (!currentUserHasAppAccess) return false;
    if (currentUserIsAdmin) return true;
    const permission = currentUserPermissionData;
    return Boolean(permission && permission.active === true && permission.accessReviewRequired !== true &&
      ['', 'approved'].includes(String(permission.accessReviewStatus || '')) &&
      ['', 'active', 'permanent'].includes(String(permission.accessLevel || '')));
  }
  function clearCatalog() {
    state={phase:'idle',units:[]};content.replaceChildren();status.replaceChildren();search.value='';
    document.getElementById('unitDirectoryClear').hidden=true;
  }
  function parseCatalog(data) {
    if (!data || data.kind !== 'institutional_unit_directory' || data.schemaVersion !== 1 || data.reviewed !== true || !Array.isArray(data.units)) throw new Error('unreviewed-catalog');
    const ids=new Set();
    return data.units.filter(unit=>['department','clinic_institute'].includes(unit.kind)).map(unit=>{
      if (!unit.id || ids.has(String(unit.id)) || !String(unit.name||'').trim()) throw new Error('invalid-unit');
      ids.add(String(unit.id));
      const seen=new Set();
      const phones=(Array.isArray(unit.phones)?unit.phones:[]).map(phone=>{
        const number=String(phone.number||'').trim();
        if (!/^\+972[2-9]\d{7,8}$/.test(number)) throw new Error('invalid-number');
        return {number,label:String(phone.label||'').trim()};
      }).filter(phone=>{if(seen.has(phone.number))return false;seen.add(phone.number);return true});
      if(!phones.length)throw new Error('missing-number');
      return {id:String(unit.id),name:String(unit.name).trim(),kind:unit.kind,hospital:String(unit.hospital||'').trim(),phones};
    });
  }
  function matchesUnitQuery(unit, query) {
    const normalized=normal(query);if(!normalized)return true;
    const phones=unit.phones.flatMap(phone=>{const international=phone.number.replace(/\D/g,'');return [international,international.startsWith('972')?'0'+international.slice(3):international]});
    const phoneOnly=value=>/^[+\d\s().-]+$/.test(value)&&/\d/.test(value);
    const matchesPhone=value=>phones.some(phone=>phone.includes(value.replace(/\D/g,'')));
    const identity=normal(unit.name+' '+unit.hospital);
    if(phoneOnly(normalized))return identity.includes(normalized)||matchesPhone(normalized);
    return normalized.split(' ').filter(Boolean).every(term=>identity.includes(term)||(phoneOnly(term)&&matchesPhone(term)));
  }
  function render() {
    content.replaceChildren();status.replaceChildren();
    if(state.phase==='loading'){status.append(text('p','טוענים את מספרי היחידות…'));status.setAttribute('aria-busy','true');return}
    status.setAttribute('aria-busy','false');
    if(state.phase==='denied'){status.append(text('h3','מספרי היחידות זמינים לאחר אישור גישה קבועה'));return}
    if(state.phase==='unavailable'||state.phase==='invalid'){
      status.append(text('h3',state.phase==='invalid'?'ספר המספרים עדיין בבדיקה':'לא ניתן לטעון כרגע את מספרי היחידות'));
      status.append(text('p',state.phase==='invalid'?'הרשימה לא מוצגת עד להשלמת אימות הנתונים.':'אפשר לנסות שוב. לא מוצגים מספרים ישנים או אנשי צוות במקום היחידות.'));
      if(state.phase==='unavailable'){const retry=text('button','ניסיון נוסף','unitRetry');retry.type='button';retry.onclick=load;status.append(retry)}return;
    }
    if(!state.units.length){status.append(text('h3','עדיין אין מספרי יחידות מאומתים'));status.append(text('p','כאן יופיעו מספרי המחלקות והמרפאות. אנשי הצוות נשארים בחיפוש בספר.'));return}
    const units=state.units.filter(unit=>matchesUnitQuery(unit,search.value));
    status.append(text('p',units.length?`${units.length} יחידות`:'לא נמצאו יחידות לחיפוש הזה','unitResultCount'));
    if(!units.length){status.append(text('p','נסו שם יחידה אחר או נקו את החיפוש.'));return}
    for(const [kind,label] of [['department','מחלקות'],['clinic_institute','מרפאות ומכונים']]){
      const group=units.filter(unit=>unit.kind===kind);if(!group.length)continue;
      const section=document.createElement('section');section.className='unitGroup';section.append(text('h3',label));
      for(const unit of group){const row=document.createElement('article');row.className='unitPhoneRow';row.dataset.unitId=unit.id;
        const identity=document.createElement('div');identity.className='unitIdentity';identity.append(text('h4',unit.name));if(unit.hospital)identity.append(text('p',unit.hospital));row.append(identity);
        const numbers=document.createElement('div');numbers.className='unitNumbers';
        unit.phones.forEach((phone,index)=>{const line=document.createElement('div');line.className='unitNumberLine';if(phone.label)line.append(text('span',phone.label,'unitLineLabel'));
          const link=document.createElement('a');link.className='unitCall';link.href='tel:'+phone.number;link.setAttribute('aria-label',`חיוג אל ${unit.name}${phone.label?' — '+phone.label:''}: ${formatPhoneForDisplay(phone.number)}`);
          const number=text('bdi',formatPhoneForDisplay(phone.number));number.dir='ltr';link.append(number,text('span','חיוג'));line.append(link);numbers.append(line)});row.append(numbers);section.append(row);
      }content.append(section);
    }
  }
  async function load() {
    const id=++request;state={phase:'loading',units:[]};render();
    try {
      if(!mayReadCatalog()||!firebaseApi||!db){state={phase:'denied',units:[]};render();return}
      const snapshot=await firebaseApi.getDocFromServer(firebaseApi.doc(db,...catalogPath));
      const units=snapshot.exists()?parseCatalog(snapshot.data()):[];
      if(!opened||id!==request)return;
      if(!mayReadCatalog()){close(false);return}
      state={phase:'ready',units};render();
    }catch(error){if(!opened||id!==request)return;state={phase:error.code==='permission-denied'?'denied':['unreviewed-catalog','invalid-unit','invalid-number','missing-number'].includes(error.message)?'invalid':'unavailable',units:[]};render()}
  }
  function close(restore=true) {
    if(!opened){if(state.phase!=='idle'||content.childNodes.length)clearCatalog();return}opened=false;request++;view.hidden=true;app.classList.remove('unitDirectoryActive');clearCatalog();
    if(history.state?.[historyKey]===token){const savedState={...history.state};delete savedState[historyKey];history.replaceState(savedState,'',location.href)}
    if(restore&&context){const saved=context;const target=saved.opener?.isConnected&&saved.opener.getClientRects().length?saved.opener:document.getElementById('searchInput');target?.focus({preventScroll:true});requestAnimationFrame(()=>window.scrollTo({top:saved.y,left:saved.x,behavior:'auto'}))}
  }
  window.openUnitPhoneDirectory_ = function(opener) {
    if(!currentUserHasAppAccess||opened)return;
    if(typeof closeMonthlyInternsView_==='function')closeMonthlyInternsView_();
    if(typeof closePharmacologyView_==='function')closePharmacologyView_();
    closeAllDirectoryMenus_();context={opener:opener||document.activeElement,x:scrollX,y:scrollY};opened=true;search.value='';view.hidden=false;app.classList.add('unitDirectoryActive');
    history.pushState({...history.state,[historyKey]:token},'',location.href);window.scrollTo({top:0,behavior:'auto'});heading.focus({preventScroll:true});load();
  };
  function back(){if(history.state?.[historyKey]===token)history.back();else close()}
  document.getElementById('unitDirectoryBack').onclick=back;
  search.addEventListener('input',()=>{document.getElementById('unitDirectoryClear').hidden=!search.value;render()});
  document.getElementById('unitDirectoryClear').onclick=()=>{search.value='';document.getElementById('unitDirectoryClear').hidden=true;render();search.focus({preventScroll:true})};
  window.addEventListener('popstate',()=>{if(opened&&history.state?.[historyKey]!==token)close();else if(!opened&&history.state?.[historyKey]===token){const s={...history.state};delete s[historyKey];history.replaceState(s,'',location.href)}});
  document.addEventListener('keydown',event=>{if(opened&&event.key==='Escape'&&!document.querySelector('.adminModal.visible,.directorySheet.visible')){event.preventDefault();back()}});
  new MutationObserver(()=>{if(!currentUserHasAppAccess||document.getElementById('login')?.style.display!=='none'||(!mayReadCatalog()&&!['idle','denied'].includes(state.phase)))close(false)}).observe(app,{subtree:true,attributes:true,childList:true,attributeFilter:['style','class','hidden','disabled']});
})();
