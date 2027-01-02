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
  let editing = null, adding = null, editSerial = 0, notice = '', renderedMayEdit = false; 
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
    editing=null;adding=null;editSerial++;notice='';search.disabled=false;document.getElementById('unitDirectoryClear').disabled=false;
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

  // Catalog transaction boundary: keep the published contract and all untouched data.
  function mayEditCatalog() {
    return mayReadCatalog() && currentUserIsAdmin === true &&
      typeof auth !== 'undefined' && auth.currentUser?.emailVerified === true;
  }
  function unitEditError(code) { const error=new Error(code);error.code=code;return error; }
  function normaliseEditedNumber(value) {
    const number=String(value||'').trim().replace(/[\s().-]/g,'');
    const canonical=/^0[2-9]\d{7,8}$/.test(number)?'+972'+number.slice(1):number;
    if(!/^\+972[2-9]\d{7,8}$/.test(canonical))throw unitEditError('unit-number-invalid');
    return canonical;
  }
  function normaliseEditedName(value) {
    const name=String(value||'').trim();
    if(!name || name.length>120)throw unitEditError('unit-name-invalid');
    return name;
  }
  function unitEditIdentity(unit) {
    return JSON.stringify([unit.id,unit.name,unit.kind,unit.hospital,
      (Array.isArray(unit.phones)?unit.phones:[]).map(phone=>[phone.number,String(phone.label||'')])]);
  }
  async function persistUnitDetails(edit, nameValue, values) {
    if(!mayEditCatalog()||!firebaseApi||!db||auth.currentUser.uid!==edit.uid)throw unitEditError('unit-admin-required');
    const name=normaliseEditedName(nameValue);
    const numbers=values.map(normaliseEditedNumber);
    if(numbers.length!==edit.numbers.length||!numbers.length)throw unitEditError('unit-conflict');
    // A unit's displayed numbers are unique regardless of their labels. Reject rather than discard a line.
    if(new Set(numbers).size!==numbers.length)throw unitEditError('unit-number-duplicate');
    if(name===edit.name&&numbers.every((number,index)=>number===edit.numbers[index]))return {unchanged:true};
    const reference=firebaseApi.doc(db,...catalogPath);
    const nextVersion='unit-edit-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
    return firebaseApi.runTransaction(db, async transaction=>{
      if(!mayEditCatalog()||auth.currentUser.uid!==edit.uid)throw unitEditError('unit-admin-required');
      const snapshot=await transaction.get(reference);
      if(!snapshot.exists())throw unitEditError('unit-conflict');
      const current=snapshot.data();parseCatalog(current);
      const matches=current.units.filter(unit=>unit.id===edit.unitId);
      if(current.version!==edit.version||matches.length!==1||unitEditIdentity(matches[0])!==edit.identity)throw unitEditError('unit-conflict');
      const target=matches[0];
      if(!Array.isArray(target.phones)||target.phones.length!==numbers.length)throw unitEditError('unit-conflict');
      const next={...current,version:nextVersion,units:current.units.map(unit=>unit.id===edit.unitId?
        {...unit,name,phones:unit.phones.map((phone,index)=>({...phone,number:numbers[index]}))}:unit)};
      transaction.set(reference,next);
      return {catalog:next};
    });
  }
  function parseNewDepartments(raw) {
    const lines=String(raw||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
    if(!lines.length||lines.length>25)throw unitEditError('unit-add-format');
    return lines.map(line=>{
      const columns=line.split('|');
      if(columns.length!==2)throw unitEditError('unit-add-format');
      return {name:normaliseEditedName(columns[0]),number:normaliseEditedNumber(columns[1])};
    });
  }
  function prepareDepartmentAddition(current, rows, version, ids) {
    parseCatalog(current);
    if(current.units.length+rows.length>250||ids.length!==rows.length)throw unitEditError('unit-add-limit');
    const names=new Set(current.units.filter(unit=>unit.kind==='department').map(unit=>normal(unit.name)));
    const phoneNumbers=new Set(current.units.flatMap(unit=>(unit.phones||[]).map(phone=>String(phone.number))));
    const unitIds=new Set(current.units.map(unit=>String(unit.id)));
    const added=rows.map((row,index)=>{
      const name=normaliseEditedName(row.name),number=normaliseEditedNumber(row.number),id=ids[index];
      if(names.has(normal(name))||phoneNumbers.has(number)||unitIds.has(id))throw unitEditError('unit-add-duplicate');
      names.add(normal(name));phoneNumbers.add(number);unitIds.add(id);
      return {id,name,kind:'department',hospital:'שניידר',phones:[{number,label:''}]};
    });
    const next={...current,version,units:[...added,...current.units]};
    parseCatalog(next);
    return next;
  }
  async function persistNewDepartments(add, rows) {
    if(!mayEditCatalog()||!firebaseApi||!db||auth.currentUser.uid!==add.uid)throw unitEditError('unit-admin-required');
    const reference=firebaseApi.doc(db,...catalogPath);
    const version='unit-add-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
    const ids=rows.map((row,index)=>version+'-'+index);
    return firebaseApi.runTransaction(db,async transaction=>{
      if(!mayEditCatalog()||auth.currentUser.uid!==add.uid)throw unitEditError('unit-admin-required');
      const snapshot=await transaction.get(reference);
      if(!snapshot.exists())throw unitEditError('unit-conflict');
      const current=snapshot.data();
      if(current.version!==add.version)throw unitEditError('unit-conflict');
      const next=prepareDepartmentAddition(current,rows,version,ids);
      transaction.set(reference,next);
      return next;
    });
  }
  // End catalog transaction boundary.
  function cancelAdd() {
    if(!adding||adding.saving)return;
    adding=null;editSerial++;render();content.querySelector('#unitAddOpen')?.focus({preventScroll:true});
  }
  function openAdd() {
    if(!mayEditCatalog()||editing||adding||!state.catalog||typeof state.catalog.version!=='string')return;
    notice='';search.value='';document.getElementById('unitDirectoryClear').hidden=true;
    adding={uid:auth.currentUser.uid,version:state.catalog.version,serial:++editSerial,saving:false};
    render();content.querySelector('#unitAddRows')?.focus({preventScroll:true});
  }
  function makeAddEditor() {
    const add=adding,form=document.createElement('form');form.id='unitAddEditor';form.className='unitNumberEditor';form.setAttribute('aria-labelledby','unitAddTitle');
    const title=text('h5','הוספת מחלקות בתחילת הרשימה');title.id='unitAddTitle';form.append(title);
    const help=text('p','הזינו שם ומספר טלפון מלא בכל שורה, מופרדים בסימן |. המספרים הקיימים יישארו ללא שינוי.','unitEditHelp');help.id='unitAddHelp';form.append(help);
    const label=text('label','מחלקות חדשות');label.htmlFor='unitAddRows';form.append(label);
    const rows=document.createElement('textarea');rows.id=label.htmlFor;rows.className='unitEditInput';rows.rows=6;rows.maxLength=5000;rows.dir='auto';rows.setAttribute('aria-describedby','unitAddHelp unitAddMessage');rows.placeholder='שם מחלקה | מספר מלא';form.append(rows);
    const message=text('p','','unitEditStatus');message.id='unitAddMessage';message.setAttribute('role','status');message.setAttribute('aria-live','polite');message.tabIndex=-1;form.append(message);
    const actions=document.createElement('div');actions.className='unitEditActions';const save=text('button','הוספה ושמירה','unitEditSave');save.type='submit';const cancel=text('button','ביטול','unitEditCancel');cancel.type='button';cancel.onclick=cancelAdd;actions.append(save,cancel);form.append(actions);
    const errors={'unit-add-format':'יש להזין בכל שורה שם ומספר מלא, מופרדים בסימן | (עד 25 שורות).','unit-name-invalid':'יש להזין שם תקין לכל מחלקה.','unit-number-invalid':'יש להזין מספר טלפון מלא כולל קידומת.','unit-add-duplicate':'אחד השמות או המספרים כבר מופיע ברשימה או מופיע פעמיים. לא נוספו מחלקות.','unit-add-limit':'הרשימה חורגת ממספר היחידות המותר.','unit-conflict':'הרשימה השתנתה. בטלו את העריכה וטעינו מחדש לפני השמירה.','permission-denied':'אין הרשאה לשמור. המחלקות לא נוספו.','unit-admin-required':'אין הרשאה לשמור. המחלקות לא נוספו.'};
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(adding!==add||add.saving||!mayEditCatalog())return;
      let parsed;
      try{parsed=parseNewDepartments(rows.value);prepareDepartmentAddition(state.catalog,parsed,'preview',parsed.map((row,index)=>'preview-'+index))}
      catch(error){message.textContent=errors[error.code]||'לא ניתן להוסיף את המחלקות. בדקו את הנתונים.';rows.focus();return}
      add.saving=true;for(const element of [rows,save,cancel])element.disabled=true;form.setAttribute('aria-busy','true');save.textContent='שומרים…';
      try{
        const catalog=await persistNewDepartments(add,parsed);
        if(!opened||adding!==add||add.serial!==editSerial||!mayEditCatalog())return;
        state={phase:'ready',catalog,units:parseCatalog(catalog)};notice=parsed.length+' מחלקות נוספו בראש הרשימה.';adding=null;editSerial++;render();content.querySelector('#unitAddOpen')?.focus({preventScroll:true});
      }catch(error){
        if(!opened||adding!==add||add.serial!==editSerial)return;
        add.saving=false;form.removeAttribute('aria-busy');for(const element of [rows,save,cancel])element.disabled=false;save.textContent='הוספה ושמירה';message.textContent=errors[error.code]||'לא התקבל אישור לשמירה. אפשר לבטל או לנסות שוב.';message.focus({preventScroll:true});
      }
    });
    return form;
  }
  function focusEditButton(id) {
    const button=[...content.querySelectorAll('.unitEditButton')].find(element=>element.dataset.unitId===id);
    const target=button||search;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest',behavior:'auto'});
  }
  function cancelEdit() {
    if(!editing||editing.saving)return;
    const id=editing.unitId;editing=null;editSerial++;render();focusEditButton(id);
  }
  function openEdit(unitId) {
    if(!mayEditCatalog()||editing||adding||!state.catalog)return;
    const unit=state.catalog.units.find(value=>value.id===unitId);
    if(!unit||!Array.isArray(unit.phones)||typeof state.catalog.version!=='string')return;
    notice='';editing={unitId,version:state.catalog.version,identity:unitEditIdentity(unit),
      name:String(unit.name||'').trim(),numbers:unit.phones.map(phone=>phone.number),labels:unit.phones.map(phone=>String(phone.label||'')),
      uid:auth.currentUser.uid,serial:++editSerial,saving:false};
    render();const first=content.querySelector('.unitEditInput');first?.focus({preventScroll:true});content.querySelector('#unitNumberEditor')?.scrollIntoView({block:'nearest',behavior:'auto'});
  }
  function makeEditor(unit) {
    const edit=editing,form=document.createElement('form');form.id='unitNumberEditor';form.className='unitNumberEditor';form.setAttribute('aria-labelledby','unitNumberEditorTitle');
    const title=text('h5','עריכת יחידה');title.append(text('span',' — '+unit.name,'srOnly'));title.id='unitNumberEditorTitle';form.append(title);
    const nameField=document.createElement('div');nameField.className='unitEditField';
    const nameLabel=text('label','שם היחידה');nameLabel.htmlFor='unitEditName';
    const nameInput=document.createElement('input');nameInput.id=nameLabel.htmlFor;nameInput.className='unitEditInput unitEditName';nameInput.type='text';nameInput.dir='auto';nameInput.maxLength=120;nameInput.autocomplete='off';nameInput.value=edit.name;nameInput.setAttribute('aria-describedby','unitEditNameError');
    const nameError=text('p','','unitEditFieldError');nameError.id='unitEditNameError';nameField.append(nameLabel,nameInput,nameError);form.append(nameField);
    nameInput.addEventListener('input',()=>{nameInput.removeAttribute('aria-invalid');nameError.textContent=''});
    const help=text('p','הזינו מספר מלא, כולל קידומת.','unitEditHelp');help.id='unitNumberEditorHelp';form.append(help);
    edit.numbers.forEach((number,index)=>{
      const field=document.createElement('div');field.className='unitEditField';const label=text('label',edit.labels[index]||('קו '+(index+1)));label.htmlFor='unitEditPhone'+index;
      const input=document.createElement('input');input.id=label.htmlFor;input.className='unitEditInput';input.type='tel';input.inputMode='tel';input.dir='ltr';input.autocomplete='off';input.maxLength=32;input.value=formatPhoneForDisplay(number);input.setAttribute('aria-describedby','unitNumberEditorHelp unitEditError'+index);
      const error=text('p','','unitEditFieldError');error.id='unitEditError'+index;field.append(label,input,error);form.append(field);
      input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');error.textContent=''});
    });
    const message=text('p','','unitEditStatus');message.id='unitEditStatus';message.tabIndex=-1;message.setAttribute('role','status');message.setAttribute('aria-live','polite');form.append(message);
    const actions=document.createElement('div');actions.className='unitEditActions';const save=text('button','שמירה','unitEditSave');save.type='submit';const cancel=text('button','ביטול','unitEditCancel');cancel.type='button';cancel.onclick=cancelEdit;actions.append(save,cancel);form.append(actions);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(editing!==edit||edit.saving)return;
      if(!mayEditCatalog()){message.textContent='אין הרשאה לערוך את היחידה.';return}
      const inputs=[...form.querySelectorAll('input[type="tel"]')];let firstInvalid=null;
      try{normaliseEditedName(nameInput.value);nameInput.removeAttribute('aria-invalid');nameError.textContent=''}catch(error){nameInput.setAttribute('aria-invalid','true');nameError.textContent='יש להזין שם יחידה באורך של עד 120 תווים.';firstInvalid=nameInput}
      for(const [index,input] of inputs.entries()){try{normaliseEditedNumber(input.value);input.removeAttribute('aria-invalid');form.querySelector('#unitEditError'+index).textContent=''}catch(error){input.setAttribute('aria-invalid','true');form.querySelector('#unitEditError'+index).textContent='יש להזין מספר טלפון מלא כולל קידומת, לא שלוחה בלבד.';firstInvalid ||= input}}
      if(firstInvalid){firstInvalid.focus();return}
      edit.saving=true;form.setAttribute('aria-busy','true');for(const element of [nameInput,...inputs,save,cancel])element.disabled=true;save.textContent='שומרים…';message.textContent='שומרים את פרטי היחידה…';
      try {
        const result=await persistUnitDetails(edit,nameInput.value,inputs.map(input=>input.value));
        if(!opened||editing!==edit||edit.serial!==editSerial||!mayEditCatalog())return;
        if(result.unchanged){notice='לא היו שינויים לשמירה.'}else{state={phase:'ready',catalog:result.catalog,units:parseCatalog(result.catalog)};notice='פרטי היחידה נשמרו.'}
        editing=null;editSerial++;render();focusEditButton(unit.id);
      }catch(error){
        if(!opened||editing!==edit||edit.serial!==editSerial)return;
        edit.saving=false;form.removeAttribute('aria-busy');for(const element of [nameInput,...inputs,save,cancel])element.disabled=false;save.textContent='שמירה';
        if(error.code==='unit-conflict'){
          message.textContent='הרשימה השתנתה מאז פתיחת העריכה. השינויים כאן לא נשמרו. אפשר לבטל או לטעון את הגרסה העדכנית ולהתחיל שוב.';
          if(!form.querySelector('.unitEditReload')){const reload=text('button','טעינת הגרסה העדכנית','unitEditReload');reload.type='button';reload.onclick=async()=>{if(editing?.saving)return;editing=null;editSerial++;await load();if(opened)heading.focus({preventScroll:true})};actions.append(reload)}
        }else if(error.code==='unit-number-duplicate'){
          message.textContent='אותו מספר מופיע יותר מפעם אחת ביחידה, גם אם תוויות הקווים שונות. השינויים לא נשמרו. יש לתקן את המספרים ולנסות שוב.';
        }else message.textContent=['permission-denied','unit-admin-required'].includes(error.code)?'אין הרשאה לשמור את השינוי. פרטי היחידה לא עודכנו.':'לא התקבל אישור לשמירה. השינויים נשארו בטופס; אפשר לנסות שוב או לבטל.';
        message.focus({preventScroll:true});message.scrollIntoView({block:'nearest',behavior:'auto'});
      }
    });return form;
  }

  function render() {
    renderedMayEdit=mayEditCatalog();content.replaceChildren();status.replaceChildren();search.disabled=Boolean(editing||adding);document.getElementById('unitDirectoryClear').disabled=Boolean(editing||adding);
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
    if(!units.length)status.append(text('p','לא נמצאו יחידות לחיפוש הזה','unitResultCount'));else if(search.value.trim())status.append(text('p',`${units.length} תוצאות`,'srOnly'));
    if(notice){const note=text('p',notice,'unitEditNotice');note.setAttribute('role','status');status.append(note)}
    if(mayEditCatalog()&&!editing&&!search.value.trim()){
      if(adding)content.append(makeAddEditor());
      else{const addButton=text('button','הוספת מחלקות','unitRetry');addButton.id='unitAddOpen';addButton.type='button';addButton.onclick=openAdd;content.append(addButton)}
    }
    if(!units.length){status.append(text('p','נסו שם יחידה אחר או נקו את החיפוש.'));return}
    for(const [kind,label] of [['department','מחלקות'],['clinic_institute','מרפאות ומכונים']]){
      const group=units.filter(unit=>unit.kind===kind);if(!group.length)continue;
      const section=document.createElement('section');section.className='unitGroup';section.append(text('h3',label));
      for(const unit of group){const row=document.createElement('article');row.className='unitPhoneRow searchContactRow';row.dataset.unitId=unit.id;
        const identity=document.createElement('div');identity.className='unitIdentity contactRowContent';
        if(mayEditCatalog()){const top=document.createElement('div');top.className='unitIdentityTop';top.append(text('h4',unit.name,'contactName'));const editButton=text('button','','unitEditButton adminPencil');editButton.innerHTML=adminPencilIcon_();editButton.type='button';editButton.dataset.unitId=unit.id;editButton.setAttribute('aria-label','עריכת '+unit.name);editButton.disabled=Boolean(editing||adding);editButton.setAttribute('aria-expanded',String(editing?.unitId===unit.id));if(editing?.unitId===unit.id)editButton.setAttribute('aria-controls','unitNumberEditor');editButton.onclick=()=>openEdit(unit.id);top.append(editButton);identity.append(top)}else identity.append(text('h4',unit.name,'contactName'));
        if(unit.hospital && normal(unit.hospital)!=='שניידר')identity.append(text('p',unit.hospital,'searchContactDepartment'));row.append(identity);
        const numbers=document.createElement('div');numbers.className='unitNumbers';
        unit.phones.forEach((phone,index)=>{
          const link=document.createElement('a');link.className='unitNumberLine unitCall';link.href='tel:'+phone.number;link.setAttribute('aria-label',`חיוג אל ${unit.name}${phone.label?' — '+phone.label:''}: ${formatPhoneForDisplay(phone.number)}`);
          const facts=document.createElement('span');facts.className='unitPhoneIdentity contactRowContent';if(phone.label)facts.append(text('span',phone.label,'unitLineLabel searchContactRole'));
          const number=text('bdi',formatPhoneForDisplay(phone.number),'contactRowPhone');number.dir='ltr';facts.append(number);
          const action=document.createElement('span');action.className='contactIconAction call';action.setAttribute('aria-hidden','true');action.innerHTML=getDirectoryIconSvg_('phone');
          link.append(facts,action);numbers.append(link)});row.append(numbers);if(editing?.unitId===unit.id)row.append(makeEditor(unit));section.append(row);
      }content.append(section);
    }
  }
  async function load() {
    const id=++request;editing=null;adding=null;editSerial++;notice='';state={phase:'loading',units:[]};render();
    try {
      if(!mayReadCatalog()||!firebaseApi||!db){state={phase:'denied',units:[]};render();return}
      const snapshot=await firebaseApi.getDocFromServer(firebaseApi.doc(db,...catalogPath));
      const catalog=snapshot.exists()?snapshot.data():null;const units=catalog?parseCatalog(catalog):[];
      if(!opened||id!==request)return;
      if(!mayReadCatalog()){close(false);return}
      state={phase:'ready',units,catalog};render();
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
  function back(){if(adding){if(!adding.saving)cancelAdd();return}if(editing){if(!editing.saving)cancelEdit();return}if(history.state?.[historyKey]===token)history.back();else close()}
  document.getElementById('unitDirectoryBack').onclick=back;
  search.addEventListener('input',()=>{document.getElementById('unitDirectoryClear').hidden=!search.value;render()});
  document.getElementById('unitDirectoryClear').onclick=()=>{search.value='';document.getElementById('unitDirectoryClear').hidden=true;render();search.focus({preventScroll:true})};
  window.addEventListener('popstate',()=>{if(opened&&history.state?.[historyKey]!==token)close();else if(!opened&&history.state?.[historyKey]===token){const s={...history.state};delete s[historyKey];history.replaceState(s,'',location.href)}});
  document.addEventListener('keydown',event=>{if(opened&&event.key==='Escape'&&!document.querySelector('.adminModal.visible,.directorySheet.visible')){event.preventDefault();back()}});
  new MutationObserver(()=>{if(!currentUserHasAppAccess||document.getElementById('login')?.style.display!=='none'||(!mayReadCatalog()&&!['idle','denied'].includes(state.phase))){close(false);return}if(opened&&state.phase==='ready'&&(renderedMayEdit!==mayEditCatalog()||(editing&&auth?.currentUser?.uid!==editing.uid)||(adding&&auth?.currentUser?.uid!==adding.uid))){editing=null;adding=null;editSerial++;notice='';render()}}).observe(app,{subtree:true,attributes:true,childList:true,attributeFilter:['style','class','hidden','disabled']});
})();
