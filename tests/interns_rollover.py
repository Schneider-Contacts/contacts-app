"""Offline regression suite. Run from the root of contacts-app with Python 3 + Playwright."""
import argparse
import re
import shutil
from pathlib import Path
from datetime import datetime, timedelta
from playwright.sync_api import sync_playwright

APP = "assets/signature-duration-20261212-2000/app.js"
EDGE = "2026-12-31T22:00:00+00:00"  # 00:00 in Israel
HTML = re.sub(r'<script\b.*?</script>|<link\b[^>]*>', '', Path("index.html").read_text(), flags=re.I | re.S)
BOOT = """
window.qa = {
  reads: [], forbidden: [], hidden: false,
  roster(key) {
    return {monthKey:key, version:'v-'+key,
      entries:[{id:'item',name:'QA-'+key,phone:'0500000000',department:'QA'}]};
  },
  visible(visible) {
    this.hidden = !visible;
    document.dispatchEvent(new Event('visibilitychange'));
  },
  show() { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); },
  state() {
    const el = id => document.getElementById('monthlyInterns'+id);
    return {month:el('MonthLabel').textContent, rows:el('List').textContent,
      status:el('Status').hidden?'':el('Status').textContent, phase:el('View').dataset.phase,
      hint:el('FreshnessHint').textContent, choice:el('MonthControls').textContent,
      quick:el('QuickMonthLabel').textContent, reads:this.reads, forbidden:this.forbidden,
      search:el('SearchInput').value, admin:el('AdminBody')?.textContent || ''};
  }
};
Object.defineProperty(document, 'visibilityState', {get:()=>qa.hidden?'hidden':'visible'});
currentUserHasAppAccess = true;
db = {};
firebaseApi = new Proxy({
  doc:(_,collection,id)=>collection+'/'+id,
  async getDocFromServer(path) {
    qa.reads.push(path);
    const value = path==='monthlyInterns/active' ? qa.active : qa[path];
    if (qa.hold) {
      qa.hold=false;
      await new Promise(resolve=>qa.release=resolve);
    }
    if (qa.fail) throw Object.assign(new Error('synthetic'),{code:qa.fail});
    return {exists:()=>!!value, data:()=>structuredClone(value)};
  }
}, {get(target,k) {
  if (!(k in target)) {qa.forbidden.push(String(k)); throw Error('Unexpected API: '+String(k));}
  return target[k];
}});
document.getElementById('app').style.display = 'block';
initVerificationReturnMonitor_();
"""
CASES = {}
def case(fn):
    CASES[fn.__name__] = fn
    return fn

class Trial:
    def __init__(self, page, source):
        self.p, self.source = page, source
        self.js = page.evaluate
        self.tick = page.clock.run_for
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("request", lambda r: self.errors.append("unexpected request: "+r.url[:60]))

    def start(self, key="2026-12", boundary=EDGE, setup="", view=True):
        t = datetime.fromisoformat(boundary)
        self.p.clock.install(time=t-timedelta(seconds=60))
        self.p.clock.pause_at(t-timedelta(seconds=1))
        self.p.set_content(HTML)
        self.p.add_script_tag(content=self.source)
        self.js(BOOT)
        self.js("key=>{qa.active = key ? qa.roster(key) : null}", key)
        if setup:
            self.js(setup)
        self.js("openMonthlyInternsView_()" if view else "loadCurrentMonthInterns_()")
        self.js("async()=>{await monthlyInternsLoadPromise}")
        if key=="2026-12" and boundary==EDGE:
            self.roster("2026-12")
        return self

    def state(self):
        return self.js("qa.state()")

    def check(self, predicate):
        s = self.state()
        if not predicate(s):
            raise AssertionError({k:' '.join(v.split())[:130] if isinstance(v,str) else v
                                  for k,v in s.items() if v})

    def roster(self, key):
        name = {'12':'דצמבר','01':'ינואר','02':'פברואר','04':'אפריל','11':'נובמבר'}[key[5:]]
        self.check(lambda s: name in s['month'] and key[:4] in s['month']
                   and 'QA-'+key in s['rows'] and s['rows'].count('QA-')==1 and not s['status'])

    def january(self):
        self.js("qa.active=qa.roster('2027-01')")

    def empty(self):
        self.check(lambda s: 'ינואר' in s['month'] and '2027' in s['month']
                   and not s['rows'] and 'לא הוזנו' in s['status'])

    def finish(self):
        s = self.state()
        allowed = {'monthlyInterns/active','contactDirectory/interns_2026_12','contactDirectory/interns_2027_01'}
        if self.js('currentUserIsAdmin'):
            allowed.add('monthlyInterns/previous')
        assert not self.errors and not s['forbidden'] and set(s['reads'])<=allowed, (self.errors,s)

@case
def open_published_at_midnight(q):
    q.start()
    q.tick(999)
    q.roster('2026-12')
    q.january()
    q.tick(1)
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==2)

@case
def open_published_in_advance(q):
    q.start("2027-01")
    q.check(lambda s: 'דצמבר' in s['month'] and not s['rows'] and 'ינואר' in s['choice'])
    q.tick(1000)
    q.roster('2027-01')

@case
def open_unpublished_and_manual_december(q):
    q.start()
    q.tick(1000)
    q.empty()
    q.check(lambda s: 'דצמבר' in s['choice'])
    q.js("document.getElementById('monthlyInternsChooseMonth').click()")
    q.roster('2026-12')
    q.check(lambda s: 'מחודש קודם' in s['hint'])
    q.js("document.getElementById('monthlyInternsCurrentMonth').click()")
    q.empty()

@case
def background_published(q):
    q.start()
    q.js('qa.visible(false)')
    q.january()
    q.tick(6000)
    q.check(lambda s: len(s['reads'])==1)
    q.js('qa.visible(true);qa.show()')
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==2)

@case
def background_unpublished(q):
    q.start()
    q.js('qa.visible(false)')
    q.tick(6000)
    q.js('qa.visible(true)')
    q.empty()

@case
def restored_from_page_cache(q):
    q.start()
    q.js("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
    q.january()
    q.p.clock.set_system_time(datetime.fromisoformat(EDGE)+timedelta(hours=3))
    q.js('qa.show()')
    q.roster('2027-01')

@case
def fast_return_across_midnight(q):
    q.start()
    q.js('qa.show()')
    q.js('qa.visible(false)')
    q.january()
    q.tick(1100)
    q.js('qa.visible(true);qa.show()')
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==3)

@case
def delayed_december_return(q):
    q.start()
    q.js('qa.hold=true;qa.show();qa.visible(false)')
    q.january()
    q.tick(1300)
    q.js('qa.visible(true)')
    q.roster('2027-01')
    q.js('qa.release()')
    q.roster('2027-01')

@case
def no_active_document(q):
    q.start(None)
    q.tick(1000)
    q.empty()
    q.check(lambda s: s['reads']==['monthlyInterns/active','contactDirectory/interns_2026_12',
                                  'monthlyInterns/active','contactDirectory/interns_2027_01'] and not s['choice'])

@case
def january_legacy_only(q):
    q.start(None,setup="qa['contactDirectory/interns_2027_01']=qa.roster('2027-01')")
    q.tick(1000)
    q.roster('2027-01')

@case
def offline_then_reconnect(q):
    q.start()
    q.js("qa.fail='unavailable'")
    q.tick(1000)
    q.check(lambda s: not s['rows'] and 'ינואר' in s['month'] and 'לא ניתן לטעון' in s['status'])
    q.january()
    q.js("qa.fail=null;window.dispatchEvent(new Event('online'))")
    q.roster('2027-01')

@case
def no_access(q):
    q.start()
    q.js('currentUserHasAppAccess=false;resetMonthlyInternsState_()')
    q.tick(1500)
    q.js('qa.show()')
    q.check(lambda s: len(s['reads'])==1 and not s['rows'])

@case
def midnight_inside_month(q):
    q.start(boundary='2026-12-30T22:00:00+00:00')
    q.tick(1500)
    q.roster('2026-12')
    q.check(lambda s: len(s['reads'])==1)

@case
def admin_idle_modal(q):
    q.start(view=False)
    q.js("currentUserIsAdmin=true;openMonthlyInternsAdmin_()")
    q.january()
    q.tick(1000)
    q.check(lambda s:'ינואר' in s['admin'] and 'דצמבר' not in s['admin'])


@case
def pending_january_hides_old_rows(q):
    q.start()
    q.january()
    q.js('qa.hold=true')
    q.tick(1000)
    q.check(lambda s: s['phase']=='loading' and 'ינואר' in s['month'] and not s['rows'])
    q.js('qa.release()')
    q.roster('2027-01')

@case
def home_no_extra_read(q):
    q.start(view=False)
    q.january()
    q.tick(1000)
    q.check(lambda s: len(s['reads'])==1 and 'ינואר' in s['quick'] and not s['rows'])
    q.js("openMonthlyInternsView_()")
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==2)

@case
def late_publication_on_next_return(q):
    q.start()
    q.tick(1000)
    q.empty()
    q.js("qa.visible(false)")
    q.january()
    q.tick(3500)
    q.js("qa.visible(true)")
    q.roster('2027-01')

@case
def prepublished_offline_read_only(q):
    q.start('2027-01')
    q.js("qa.fail='unavailable'")
    q.tick(1000)
    q.roster('2027-01')
    q.check(lambda s: 'ללא חיבור' in s['hint'])
    assert q.js('monthlyInternsState.stale && !monthlyInternsState.rosterIdentity')

@case
def access_denied_hides_cache(q):
    q.start('2027-01')
    q.js("qa.fail='permission-denied'")
    q.tick(1000)
    q.check(lambda s: not s['rows'] and s['phase']=='unavailable' and not s['choice'])

@case
def preserve_search(q):
    q.start()
    q.js("document.getElementById('monthlyInternsSearchInput').value='QA';handleMonthlyInternsSearch_()")
    q.january()
    q.tick(1000)
    q.roster('2027-01')
    q.check(lambda s: s['search']=='QA')

@case
def admin_unsaved_editor(q):
    q.start()
    q.js("""currentUserIsAdmin=true; openMonthlyInternEditor_('item');
        document.getElementById('monthlyInternEditName').value='QA-unsaved';
        qa.identity=monthlyInternEditContext.identity;""")
    q.january()
    q.tick(1000)
    q.roster('2027-01')
    assert q.js("""document.getElementById('monthlyInternEditName').value==='QA-unsaved' &&
      qa.identity===monthlyInternEditContext.identity &&
      document.getElementById('monthlyInternEditStatus').textContent.includes('הרשימה השתנתה')""")

@case
def admin_preserve_import(q):
    q.start(view=False)
    q.js("""currentUserIsAdmin=true;openMonthlyInternsAdmin_()""")
    q.js("""monthlyInternsImportState.phase='mapping';
            document.getElementById('monthlyInternsAdminBody').innerHTML='<input id="qaInput" value="QA-map">'""")
    q.january()
    q.tick(1000)
    assert q.js("document.getElementById('qaInput')?.value==='QA-map'")

@case
def next_midnight_after_daily_rearm(q):
    q.start(boundary='2026-12-30T22:00:00+00:00')
    q.tick(1000)
    q.roster('2026-12')
    q.january()
    q.tick(86400000)
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==2)

@case
def summer_offset(q):
    q.start("2027-03",boundary="2027-03-31T21:00:00+00:00")
    q.js("qa.active=qa.roster('2027-04')")
    q.tick(999)
    q.check(lambda s: 'QA-2027-03' in s['rows'])
    q.tick(1)
    q.roster('2027-04')

@case
def repeated_return_same_month(q):
    q.start()
    q.js('qa.show();qa.visible(false);qa.visible(true);qa.show()')
    q.tick(999)
    q.check(lambda s: len(s['reads'])==2)
    q.january()
    q.tick(1)
    q.js('qa.show();qa.visible(true)')
    q.roster('2027-01')
    q.check(lambda s: len(s['reads'])==3)


@case
def unsupported_long_offset(q):
    q.source += """
    Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
      construct(target,args) {
        if (args[1]?.timeZoneName === 'longOffset') throw new RangeError('unsupported');
        return Reflect.construct(target,args);
      }
    });
    """
    q.start()
    q.january()
    q.tick(1000)
    q.roster('2027-01')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--app',default=APP)
    parser.add_argument('--tz',default='America/Los_Angeles')
    parser.add_argument('--engine', choices=['chromium','webkit'],default='chromium')
    args=parser.parse_args()
    source=Path(args.app).read_text().rstrip()
    assert source.endswith('init();') and 'initVerificationReturnMonitor_();' in source.split('function init() {')[-1]
    source=source.removesuffix('init();') # No login, Firebase SDK or external bootstrap
    failed=0
    with sync_playwright() as pw:
        browser=getattr(pw,args.engine).launch(executable_path=shutil.which('chromium') if args.engine=='chromium' else None)
        print(args.engine,browser.version,args.tz,args.app)
        ctx=browser.new_context(timezone_id=args.tz, offline=True,service_workers='block')
        ctx.route('**/*',lambda route:route.abort())
        for name,run in CASES.items():
            p=ctx.new_page()
            trial=Trial(p,source)
            try:
                run(trial)
                trial.finish()
                print("PASS",name,flush=True)
            except Exception as e:
                failed+=1
                print("FAIL",name,str(e)[:500],trial.errors[:2],flush=True)
            finally:
                p.close()
        browser.close()
    print(f'{len(CASES)-failed}/{len(CASES)} passed')
    return int(bool(failed))

if __name__=='__main__':
    raise SystemExit(main())
