// Regression coverage for the production institutional-unit editor.
// Synthetic catalog, synthetic DOM and Firestore transaction doubles only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');

const source = fs.readFileSync(path.resolve(__dirname, '../assets/units-standard-20261212/units-ui.js'), 'utf8');
const A = '+97230000001', B = '+97230000002', C = '+97230000003';
const catalog = () => ({
  kind: 'institutional_unit_directory', schemaVersion: 1, reviewed: true, version: 'synthetic-v1',
  units: [
    {id: 'unit-a', name: 'יחידה מדומה א', kind: 'department', hospital: 'בית חולים מדומה',
      phones: [{number: A, label: 'מזכירות', note: 'synthetic metadata'}, {number: B, label: 'אחיות'}]},
    {id: 'unit-b', name: 'יחידה מדומה ב', kind: 'clinic_institute', hospital: 'בית חולים מדומה',
      phones: [{number: C, label: 'מרכזייה'}]}
  ]
});

function setup(initial = catalog()) {
  let current = structuredClone(initial);
  let writes = 0, transactions = 0;
  let beforeTransaction = () => {};
  const nodes = new Map();
  const document = {};
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag; this.children = []; this.attributes = {}; this.events = {};
      this.dataset = {}; this.style = {}; this.className = ''; this.value = '';
      this.textContent = ''; this.disabled = false; this.hidden = false;
      this.classList = {add() {}, remove() {}};
    }
    get childNodes() { return this.children; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener(name, listener) { this.events[name] = listener; }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    querySelectorAll(selector) {
      const match = node => selector.startsWith('#') ? node.id === selector.slice(1)
        : selector.startsWith('.') ? node.className.split(' ').includes(selector.slice(1))
        : selector === 'input[type="tel"]' && node.tagName === 'input' && node.type === 'tel';
      return this.children.flatMap(node => [...(match(node) ? [node] : []), ...node.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  document.getElementById = id => {
    if (!nodes.has(id)) { const el = new Element(); el.id = id; nodes.set(id, el); }
    return nodes.get(id);
  };
  document.createElement = tag => new Element(tag);
  document.addEventListener = () => {};
  const ref = {path: 'institutionalUnitCatalogs/published'};
  const snapshot = () => ({exists: () => current !== null, data: () => structuredClone(current)});
  const context = {
    document, currentUserHasAppAccess: true, currentUserIsAdmin: true,
    currentUserPermissionData: {active: true, accessReviewStatus: 'approved', accessLevel: 'permanent'},
    auth: {currentUser: {uid: 'synthetic-admin', emailVerified: true}}, db: {},
    firebaseApi: {
      doc(_db, ...segments) { assert.equal(segments.join('/'), ref.path); return ref; },
      getDocFromServer: async () => snapshot(),
      async runTransaction(_db, callback) {
        transactions++;
        beforeTransaction();
        let pending;
        const result = await callback({
          get: async reference => { assert.equal(reference, ref); return snapshot(); },
          set(reference, next) { assert.equal(reference, ref); pending = structuredClone(next); }
        });
        if (pending) { writes++; current = pending; }
        return result;
      }
    },
    MutationObserver: class { observe() {} }, addEventListener() {},
    closeAllDirectoryMenus_() {}, scrollX: 0, scrollY: 0, scrollTo() {},
    history: {state: {}, pushState(state) {this.state = state;}},
    location: {href: 'https://example.test/'},
    formatPhoneForDisplay: number => number, adminPencilIcon_: () => '', getDirectoryIconSvg_: () => ''
  };
  context.window = context;
  vm.createContext(context);
  // Expose the real closed-over functions only in this test VM, never in production.
  assert.match(source, /\}\)\(\);\s*$/);
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'window.__test = {parseCatalog, persistUnitDetails, unitEditIdentity};\n})();'), context);
  const api = context.__test;
  const edit = () => {
    const unit = current.units[0];
    return {unitId: unit.id, version: current.version, identity: api.unitEditIdentity(unit),
      name: unit.name, numbers: unit.phones.map(phone => phone.number), uid: context.auth.currentUser.uid};
  };
  return {context, api, edit, get current() {return structuredClone(current);},
    get writes() {return writes;}, get transactions() {return transactions;},
    replace: value => {current = structuredClone(value);},
    beforeTransaction: fn => {beforeTransaction = fn;},
    async openEditor() {
      context.openUnitPhoneDirectory_();
      await new Promise(resolve => setImmediate(resolve));
      const content = document.getElementById('unitDirectoryContent');
      content.querySelector('.unitEditButton').onclick();
      const form = content.querySelector('#unitNumberEditor');
      assert.ok(form);
      return {form, document, fields: form.querySelectorAll('input[type="tel"]'),
        submit: () => form.events.submit({preventDefault() {}})};
    }
  };
}

test('read path currently hides the second label of a legacy duplicate; raw data is untouched', () => {
  const data = catalog(); data.units[0].phones[1].number = A;
  const h = setup(data), parsed = h.api.parseCatalog(data);
  assert.equal(parsed[0].phones.length, 1);
  assert.equal(parsed[0].phones[0].label, 'מזכירות');
  assert.equal(data.units[0].phones[1].label, 'אחיות');
});

for (const [description, values, sameLabel] of [
  ['identical canonical numbers, different labels', [A, A], false],
  ['identical canonical numbers, same label', [A, A], true],
  ['local/international formats of the same number', ['03-0000001', '+972 (3) 000-0001'], false],
]) {
  test('rejects ' + description + ' before any transaction', async () => {
    const data = catalog();
    if (sameLabel) data.units[0].phones[1].label = data.units[0].phones[0].label;
    const h = setup(data);
    await assert.rejects(h.api.persistUnitDetails(h.edit(), 'שם מדומה חדש', values), {code: 'unit-number-duplicate'});
    assert.equal(h.transactions, 0); assert.equal(h.writes, 0); assert.deepEqual(h.current, data);
  });
}

test('allows a number shared across different units; keeps labels, metadata and untouched unit', async () => {
  const data = catalog(), h = setup(data);
  const result = await h.api.persistUnitDetails(h.edit(), ' שם מדומה חדש ', ['03-0000003', B]);
  assert.equal(h.writes, 1); assert.equal(h.transactions, 1);
  const actual = h.current;
  assert.notEqual(actual.version, data.version);
  const expected = structuredClone(data);
  expected.version = actual.version; expected.units[0].name = 'שם מדומה חדש'; expected.units[0].phones[0].number = C;
  assert.deepEqual(actual, expected);
  assert.deepEqual(structuredClone(result.catalog), actual);
  assert.equal(h.api.parseCatalog(actual)[0].phones.length, 2);
});

test('valid no-op with differently formatted number does not transact', async () => {
  const h = setup(), edit = h.edit();
  const result = await h.api.persistUnitDetails(edit, edit.name, ['03-0000001', B]);
  assert.equal(result.unchanged, true); assert.equal(h.transactions, 0); assert.equal(h.writes, 0);
});

test('a name-only save with valid distinct numbers remains possible', async () => {
  const h = setup(), edit = h.edit();
  await h.api.persistUnitDetails(edit, 'שם מדומה חדש', edit.numbers);
  assert.equal(h.writes, 1);
  assert.deepEqual(h.current.units[0].phones, catalog().units[0].phones);
});

test('legacy duplicate cannot be saved unchanged or with name-only change; manual repair retains both labels', async () => {
  const data = catalog(); data.units[0].phones[1].number = A;
  const h = setup(data), edit = h.edit();
  for (const name of [edit.name, 'שם מדומה חדש']) {
    await assert.rejects(h.api.persistUnitDetails(edit, name, [A, A]), {code: 'unit-number-duplicate'});
  }
  assert.equal(h.transactions, 0); assert.equal(h.writes, 0); assert.deepEqual(h.current, data);
  await h.api.persistUnitDetails(edit, edit.name, [A, B]);
  assert.equal(h.writes, 1); assert.equal(h.api.parseCatalog(h.current)[0].phones.length, 2);
  assert.deepEqual(h.current.units[0].phones.map(p => p.label), ['מזכירות', 'אחיות']);
});

test('invalid number, name and changed phone count retain existing validation', async () => {
  const h = setup(), edit = h.edit();
  await assert.rejects(h.api.persistUnitDetails(edit, edit.name, ['1234', B]), {code: 'unit-number-invalid'});
  await assert.rejects(h.api.persistUnitDetails(edit, '', [A, B]), {code: 'unit-name-invalid'});
  await assert.rejects(h.api.persistUnitDetails(edit, edit.name, [A]), {code: 'unit-conflict'});
  assert.equal(h.transactions, 0); assert.equal(h.writes, 0);
});

for (const [description, mutate] of [
  ['version changed', data => {data.version = 'synthetic-v2';}],
  ['label changed with same version', data => {data.units[0].phones[0].label = 'תווית חדשה';}],
  ['target phone count changed', data => {data.units[0].phones.push({number: C, label: 'קו נוסף'});}],
  ['document missing', () => null]
]) {
  test('transaction rejects conflict: ' + description, async () => {
    const h = setup(), edit = h.edit(), data = h.current;
    const changed = mutate(data); h.replace(changed === null ? null : data);
    await assert.rejects(h.api.persistUnitDetails(edit, 'שם מדומה חדש', [A, B]), {code: 'unit-conflict'});
    assert.equal(h.transactions, 1); assert.equal(h.writes, 0);
  });
}

for (const [description, mutate] of [
  ['not admin', c => {c.currentUserIsAdmin = false;}],
  ['email not verified', c => {c.auth.currentUser.emailVerified = false;}],
  ['app access revoked', c => {c.currentUserHasAppAccess = false;}],
  ['different user', c => {c.auth.currentUser.uid = 'other-synthetic-user';}]
]) {
  test('permissions reject before transaction: ' + description, async () => {
    const h = setup(), edit = h.edit(); mutate(h.context);
    await assert.rejects(h.api.persistUnitDetails(edit, 'שם מדומה חדש', [A, B]), {code: 'unit-admin-required'});
    assert.equal(h.transactions, 0); assert.equal(h.writes, 0);
  });
}

test('authorization rechecked inside transaction callback', async () => {
  const h = setup(), edit = h.edit();
  h.beforeTransaction(() => {h.context.currentUserIsAdmin = false;});
  await assert.rejects(h.api.persistUnitDetails(edit, 'שם מדומה חדש', [A, B]), {code: 'unit-admin-required'});
  assert.equal(h.transactions, 1); assert.equal(h.writes, 0);
});

test('editor keeps typed values, gives duplicate-specific feedback and allows correction', async () => {
  const h = setup(), {form, fields, document, submit} = await h.openEditor();
  fields[1].value = '03-0000001';
  await submit();
  assert.equal(h.writes, 0); assert.equal(h.transactions, 0);
  const status = form.querySelector('#unitEditStatus');
  assert.match(status.textContent, /יותר מפעם אחת/);
  assert.equal(document.activeElement, status);
  assert.equal(fields[1].value, '03-0000001');
  assert.equal(fields[1].disabled, false);
  assert.equal(form.querySelector('.unitEditSave').disabled, false);
  fields[1].value = B;
  fields[0].value = C;
  await submit();
  assert.equal(h.writes, 1);
  assert.deepEqual(h.current.units[0].phones.map(p => p.number), [C, B]);
});
