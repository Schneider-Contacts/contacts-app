/* Read-only admin home summary. Identity, rules, approvals and mail stay in the existing app. */
(function () {
  'use strict';
  const card = document.getElementById('adminPendingHomeCard');
  const summary = document.getElementById('adminPendingHomeSummary');
  if (!card || !summary) return;
  const refreshMs = 60000;
  let suspended = false, generation = 0, owner = '', total = null;
  let loadedAt = 0, pending = null, timer = null;

  let stream = null, retryAt = 0;

  function identity() {
    const user = typeof auth !== 'undefined' && auth && auth.currentUser;
    if (suspended || !user || !user.uid || user.emailVerified !== true ||
        currentUserIsAdmin !== true || currentUserHasAppAccess !== true ||
        normalizeEmail(currentAdminEmail) !== normalizeEmail(user.email)) return '';
    return user.uid + '\n' + normalizeEmail(user.email);
  }
  function atHome() {
    const app = document.getElementById('app');
    const welcome = document.getElementById('directoryWelcome');
    return document.visibilityState !== 'hidden' && app && app.style.display !== 'none' &&
      welcome && !welcome.hidden;
  }
  function cancelTimer() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function render() {
    const active = identity();
    const ready = active && active === owner && atHome() && Number.isInteger(total) && total > 0;
    card.hidden = !ready;
    summary.textContent = ready
      ? total === 1 ? '1 פנייה לטיפול' : total.toLocaleString('he-IL') + ' פניות לטיפול'
      : '';
    if (!active) {
      for (const id of ['adminOpenPendingBadge', 'adminAttentionPendingBadge']) {
        const badge = document.getElementById(id);
        if (badge) { badge.hidden = true; badge.textContent = ''; }
      }
    }
  }
  function stopStream() {
    const previous = stream;
    stream = null;
    if (previous) {
      previous.stopSync();
      for (const source of previous.sources.values()) source.stop();
      previous.sources.clear();
    }
  }
  function invalidate() {
    stopStream(); retryAt = 0;
    generation += 1; owner = ''; total = null; loadedAt = 0; pending = null;
    cancelTimer(); render();
  }
  function markStale() {
    // Live subscriptions receive writes directly. Leaving Home detaches them in sync().
    if (stream || retryAt) { sync(); return; }
    if (!identity() || owner !== identity()) { invalidate(); return; }
    generation += 1; loadedAt = 0; pending = null;
    cancelTimer(); render();
  }
  function rows(snapshot) {
    const unique = new Map();
    for (const doc of snapshot.docs) unique.set(doc.id, { ...doc.data(), docId: doc.id });
    return [...unique.values()];
  }
  function filtered(name, field, value) {
    return firebaseApi.query(firebaseApi.collection(db, name),
      firebaseApi.where(field, Array.isArray(value) ? 'in' : '==', value));
  }
  function tasks() {
    return [
      filtered(PASSWORD_RESET_REQUESTS_COLLECTION_NAME, 'status', 'pending'),
      filtered('contactAddRequests', 'status', 'pending'),
      filtered('contactReports', 'status', 'open')
    ];
  }
  function confirmed(snapshot) {
    return snapshot?.metadata?.fromCache === false && snapshot.metadata.hasPendingWrites === false;
  }
  // Compatibility with an older cached app.js which did not expose onSnapshotsInSync.
  async function readModel(email) {
    const queries = [
      ...['allowedUsers', 'allowedPhones', 'verificationRequests'].map(name => firebaseApi.collection(db, name)),
      ...tasks()
    ];
    const read = typeof firebaseApi.getDocsFromServer === 'function'
      ? query => firebaseApi.getDocsFromServer(query)
      : query => firebaseApi.getDocs(query);
    const data = await Promise.all(queries.map(async query => {
      const snapshot = await read(query);
      // getDocs may fall back to cache. Even a server read must not include local pending writes.
      if (!confirmed(snapshot)) {
        throw new Error('Admin queue snapshot is not server-confirmed');
      }
      return snapshot;
    }));
    return modelFromRows(email, ...data.map(rows));
  }
  function modelFromRows(email, users, phones, verificationRequests, passwordResetRequests, contactRequests, reports) {
    const byPhone = new Map(phones.map(phone => [String(phone.phoneKey || phone.docId), phone]));
    return {
      adminEmail: email, managers: [],
      users: users.map(user => {
        const pair = byPhone.get(String(user.phoneKey || ''));
        return { ...user, active: user.active === true,
          accessReviewRequired: user.accessReviewRequired === true,
          manualApproved: user.manualApproved === true,
          email: normalizeEmail(user.email || user.docId),
          phone: normalizePhone(user.phone || ''),
          phonePermissionActive: Boolean(pair && pair.active === true &&
            normalizeEmail(pair.email) === normalizeEmail(user.email || user.docId) &&
            normalizePhone(pair.phone) === normalizePhone(user.phone || '')) };
      }),
      verificationRequests: verificationRequests.map(request => ({
        ...request, email: normalizeEmail(request.email || request.docId) })),
      passwordResetRequests,
      contactRequests: contactRequests.map(request => ({ ...request,
        requestType: ['self_update', 'contact_update'].includes(request.requestType)
          ? request.requestType : 'contact_add' })),
      reports
    };
  }
  function count(model) {
    // Share the real queue's access-state and unambiguous join/access pairing.
    // Already approved password resets do not need another manager action.
    return getAdminAttentionItems_(model).filter(item =>
      item.kind !== 'reset' || item.data.status === 'pending').length;
  }
  function schedule() {
    cancelTimer();
    if (identity() && atHome()) timer = setTimeout(() => refresh(true), refreshMs);
  }
  async function refresh(force = false) {
    const active = identity();
    if (!active) { invalidate(); return; }
    if (!atHome()) { cancelTimer(); return; }
    if (owner !== active) invalidate();
    if (!force && loadedAt && Date.now() - loadedAt < refreshMs) { render(); schedule(); return; }
    if (pending) return pending;
    const serial = generation, email = normalizeEmail(auth.currentUser.email);
    // Keep the last server-confirmed count during a refresh of this same identity.
    owner = active; render();
    const request = (async () => {
      try {
        const model = await readModel(email);
        if (serial !== generation || identity() !== active) return;
        total = count(model); loadedAt = Date.now(); render();
      } catch (error) {
        if (serial !== generation || identity() !== active) return;
        total = null; loadedAt = 0; render();
        console.warn('Admin home queue could not be checked');
      } finally {
        if (serial === generation && identity() === active) {
          pending = null; schedule();
        }
      }
    })();
    pending = request;
    return request;
  }
  function listen(active) {
    owner = active;
    const email = normalizeEmail(auth.currentUser.email);
    const session = { sources: new Map(), stopSync() {} };
    stream = session;
    const sources = session.sources;
    let expanded = false, dirty = false;
    function current() {
      if (session !== stream) return false;
      if (identity() === active && atHome()) return true;
      invalidate();
      return false;
    }
    function fail() {
      if (!current()) return;
      invalidate();
      console.warn('Admin home queue could not be checked');
      // Terminal error. Never switch to a second reader, or retry in a tight focus loop.
      owner = active;
      retryAt = Date.now() + refreshMs;
      timer = setTimeout(() => { retryAt = 0; sync(); }, refreshMs);
    }
    function watch(key, query) {
      const source = { data: null, stop() {} };
      sources.set(key, source);
      const valid = () => current() && sources.get(key) === source;
      source.stop = firebaseApi.onSnapshot(query, { includeMetadataChanges: true }, snapshot => {
        if (!valid()) return;
        try {
          dirty = true;
          cancelTimer();
          source.data = confirmed(snapshot) ? rows(snapshot) : null;
          if (!source.data) { total = null; render(); }
        } catch { fail(); }
      }, () => { if (valid()) fail(); });
    }
    function expand() {
      // Pending verification can exist without a review flag. A handled record can
      // also override a flagged user. Preserve legacy normalized emails, aliases
      // and missing fields by using the original joins once either case is possible.
      expanded = true;
      for (const key of ['users', 'verification']) {
        const old = sources.get(key);
        sources.delete(key);
        old.stop();
      }
      watch('users', filtered('allowedUsers', 'active', true));
      watch('phones', firebaseApi.collection(db, 'allowedPhones'));
      watch('verification', firebaseApi.collection(db, 'verificationRequests'));
    }
    function publish(model) {
      if (!current() || dirty) return;
      try {
        const now = Date.now();
        total = count(model);
        render();
        cancelTimer();
        // An expiring password reset can leave the queue without a database write.
        const timed = model.passwordResetRequests.some(r =>
          r.requestExpiresAt && getAdminTimestampMillis_(r.requestExpiresAt) > now);
        if (timed) timer = setTimeout(() => publish(model), refreshMs);
      } catch { fail(); }
    }
    function flush() {
      // A change can affect multiple queries. Wait for the SDK's group boundary
      // AND independently require a clean server snapshot from every source.
      if (!current() || !dirty || [...sources.values()].some(s => !s.data)) return;
      try {
        dirty = false;
        const data = key => sources.get(key).data;
        if (!expanded && (data('users').length || data('verification').length)) {
          expand();
          return;
        }
        publish(modelFromRows(email, data('users'), expanded ? data('phones') : [],
          data('verification'), data('resets'), data('contacts'), data('reports')));
      } catch { fail(); }
    }
    try {
      const [resets, contacts, reports] = tasks();
      watch('resets', resets);
      watch('contacts', contacts);
      watch('reports', reports);
      // Without a review flag or an actionable verification, access cannot count.
      // Limit only these existence checks. Even an inactive flagged row must trigger
      // expansion, since another (active) row could be beyond the first result.
      const first = query => firebaseApi.query(query, firebaseApi.limit(1));
      watch('users', first(filtered('allowedUsers', 'accessReviewRequired', true)));
      watch('verification', first(filtered('verificationRequests', 'status', ['pending', 'temporary_active'])));
      session.stopSync = firebaseApi.onSnapshotsInSync(db, flush);
    } catch { fail(); }
  }
  function sync() {
    const active = identity();
    if (!active) { invalidate(); return; }
    if (owner !== active) invalidate();
    if (!atHome()) {
      if (stream || retryAt) invalidate();
      else { cancelTimer(); render(); }
      return;
    }
    if (stream || Date.now() < retryAt) return;
    cancelTimer(); retryAt = 0;
    if (typeof firebaseApi.onSnapshot === 'function' && typeof firebaseApi.onSnapshotsInSync === 'function') {
      listen(active);
    } else {
      refresh().catch(() => {});
    }
  }
  function wrap(name, before, after) {
    const original = window[name];
    if (typeof original !== 'function') return;
    window[name] = function (...args) {
      if (before) before();
      const result = original.apply(this, args);
      if (after) after(result);
      return result;
    };
  }
  // Stop before async sign-out starts, so old role flags cannot trigger another read.
  wrap('logout', () => { suspended = true; invalidate(); });
  wrap('showLoginScreen', () => { suspended = true; invalidate(); });
  wrap('showAppForUser', null, () => { suspended = false; sync(); });
  wrap('updateAdminPendingBadges_', null, render);
  wrap('updateAdminEntryVisibility_', null, sync);
  wrap('loadAdminData', markStale, result => {
    Promise.resolve(result).then(() => { markStale(); sync(); }, () => { invalidate(); sync(); });
  });
  // The existing bootstrap requests this before app access has resolved. Keep it read-guarded.
  const originalSummary = window.loadAdminPendingSummary_;
  window.loadAdminPendingSummary_ = function (...args) {
    return identity() ? originalSummary.apply(this, args) : Promise.resolve(adminPendingSummary);
  };
  window.openAdminHomeQueue_ = function () {
    if (!atHome() || !identity() || owner !== identity() || !Number.isInteger(total) || total < 1) {
      invalidate(); return;
    }
    openAdminPanel();
  };
  const observer = new MutationObserver(sync);
  for (const id of ['app', 'login', 'directoryWelcome']) {
    const element = document.getElementById(id);
    if (element) observer.observe(element, { attributes: true, attributeFilter: ['style', 'hidden'] });
  }
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('focus', sync);
  window.addEventListener('pagehide', invalidate);
  window.addEventListener('pageshow', sync);
  sync();
})();
