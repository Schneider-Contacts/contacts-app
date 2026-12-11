/* Presentation and read-only access status. All full-view history is owned by
   book-navigation.js; dialog history remains in dialog-accessibility.js. */
(function () {
  'use strict';
  const login = document.getElementById('login'), panel = document.getElementById('adminPanel');
  function updateAccessLabel() {
    const status = document.getElementById('accountAccessStatus');
    const button = document.getElementById('accountMenuBtn');
    if (!status || !button) return;
    const active = currentUserHasAppAccess === true;
    const permission = currentUserPermissionData;
    let label = '';
    if (active) {
      if (currentUserIsSuperAdmin) label = 'מנהל־על';
      else if (currentUserIsAdmin) label = 'מנהל';
      else if (isCurrentUserProvisional_()) label = 'גישה זמנית · ממתין לאישור קבוע';
      else if (permissionHasTemporaryAccess_(permission)) label = 'גישה עד סוף היום · ממתין לאישור קבוע';
      else if (permission?.accessReviewRequired === true) label = 'נדרש אישור גישה קבועה';
      else label = permission ? 'גישה קבועה' : 'גישה פעילה';
    }
    if (status.textContent !== label) status.textContent = label;
    if (status.hidden !== !active) status.hidden = !active;
    const previous = button.getAttribute('aria-describedby') || '';
    const descriptions = previous.split(/\s+/).filter(id => id && id !== status.id);
    if (active) descriptions.push(status.id);
    const next = descriptions.join(' ');
    if (next !== previous) {
      if (next) button.setAttribute('aria-describedby', next);
      else button.removeAttribute('aria-describedby');
    }
  }
  const originalAccessUi = window.updateProvisionalAccessUi_;
  window.updateProvisionalAccessUi_ = function (...args) {
    const result = originalAccessUi.apply(this, args);
    updateAccessLabel();return result;
  };
  function sync() {
    updateAccessLabel();
    const surface = panel?.style.display === 'block' || (login && getComputedStyle(login).display !== 'none');
    if (document.body.classList.contains('authAdminSurface') !== surface) document.body.classList.toggle('authAdminSurface', surface);
  }
  const observer = new MutationObserver(sync);
  for (const el of [login, panel]) if (el) observer.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
  sync();
})();
