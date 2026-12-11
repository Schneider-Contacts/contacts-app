/* Same-page Back for full roster and management views. Dialog history remains
   owned by dialog-accessibility.js; no server or permission state is changed. */
(function () {
  'use strict';
  const key='contactsFullView';
  const token=Date.now()+'-'+Math.random();
  let current='book',pendingBack=false,scheduled=false;
  const contexts=new Map();
  const view=()=>{
    if(document.getElementById('adminPanel')?.style.display==='block')return 'admin';
    const app=document.getElementById('app');
    if(app?.classList.contains('internsViewActive'))return 'interns';
    if(app?.classList.contains('pharmacologyViewActive'))return 'pharma';
    return 'book';
  };
  const ownState=()=>history.state?.[key]?.token===token;
  function restore(name){
    const context=contexts.get(name);if(!context)return;
    const finish=()=>{
      let target=context.focus;
      if(target?.closest?.('.directoryMenu'))target=document.getElementById('accountMenuBtn');
      if(target&&target!==document.body&&target.isConnected&&target.getClientRects().length&&!target.closest('[inert],[hidden]'))target.focus({preventScroll:true});
      window.scrollTo({top:context.y,left:context.x,behavior:'auto'});
    };
    if(typeof window.afterDialogsSettled_==='function')window.afterDialogsSettled_(finish);else requestAnimationFrame(finish);
  }
  function sync(){
    scheduled=false;if(pendingBack)return;
    const next=view();
    if(next===current)return;
    // A closing dialog consumes its own history entry asynchronously first.
    if(history.state?.contactsDialog)return;
    if(next!=='book'){
      const state={...history.state,[key]:{token,view:next}};
      if(current==='book')history.pushState(state,'',location.href);
      else history.replaceState(state,'',location.href);
      current=next;
    }else{
      const prior=current;current='book';
      if(ownState()){pendingBack=true;history.back()}
      restore(prior);
    }
  }
  function schedule(){if(!scheduled){scheduled=true;queueMicrotask(sync)}}
  for(const [name,id] of [['openMonthlyInternsView_','interns'],['openPharmacologyView_','pharma'],['openAdminPanel','admin']]){
    const original=window[name];if(typeof original!=='function')continue;
    window[name]=function(...args){
      const context={x:scrollX,y:scrollY,focus:id==='admin'?document.getElementById('accountMenuBtn'):document.activeElement};
      const result=original.apply(this,args);
      if(view()===id&&current==='book')contexts.set(id,context);
      schedule();return result;
    };
  }
  const observer=new MutationObserver(schedule);
  for(const id of ['app','adminPanel']){const el=document.getElementById(id);if(el)observer.observe(el,{attributes:true,attributeFilter:['class','style']})}
  window.addEventListener('popstate',()=>{
    if(pendingBack){pendingBack=false;schedule();return}
    if(current!=='book'&&!ownState()){
      const prior=current;
      const close={interns:'closeMonthlyInternsView_',pharma:'closePharmacologyView_',admin:'closeAdminPanel'}[prior];
      window[close]?.();
      if(view()!=='book')history.pushState({...history.state,[key]:{token,view:prior}},'',location.href);
      else {current='book';restore(prior)}
    }
    if(current==='book'&&view()==='book'&&ownState()){const state={...history.state};delete state[key];history.replaceState(state,'',location.href)}
    schedule();
  });
  schedule();
})();
