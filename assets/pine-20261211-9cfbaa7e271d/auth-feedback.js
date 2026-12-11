/* Presentation only: keep the existing validation messages beside their field.
   Server errors without a specific field stay in the shared status region. */
(function () {
  'use strict';
  const visible = id => {
    const el = document.getElementById(id);
    return el?.getClientRects().length ? el : null;
  };
  // Keep the email input's native syntax constraint while presenting our error
  // inline, rather than relying on a browser bubble outside the field layout.
  function checkNativeEmail(event) {
    if (event.type === 'keydown' && (event.key !== 'Enter' || event.isComposing)) return;
    const email = visible('emailInput');
    if (!email || email.validity.valid) return;
    event.preventDefault();event.stopImmediatePropagation();
    window.setLoginStatus('הכניסו כתובת מייל תקינה.', 'error');
  }
  const form = document.getElementById('authForm');
  form?.addEventListener('submit', checkNativeEmail, true);
  form?.addEventListener('keydown', checkNativeEmail, true);
  function fieldFor(message, recovery) {
    const password = recovery ? 'recoveryPasswordInput' : 'passwordInput';
    const confirmation = recovery ? 'recoveryPasswordConfirmInput' : 'confirmPasswordInput';
    if (/הסיסמאות אינן תואמות/.test(message)) return visible(confirmation);
    if (/הסיסמה חייבת להכיל|סיסמה באורך|הכניסו סיסמה|הסיסמה אינה נכונה/.test(message)) return visible(password);
    if (/כתובת מייל תקינה/.test(message)) return visible('emailInput');
    if (/מספר טלפון ישראלי תקין|מספר הטלפון אינו תואם/.test(message)) return visible('phoneInput');
    if (/יש למלא שם פרטי ושם משפחה/.test(message)) {
      return ['registrationFirstName', 'registrationLastName'].map(visible).find(el => el && !el.value.trim());
    }
    if (/יש לבחור תפקיד ומחלקה או מכון/.test(message)) {
      return ['registrationRole', 'registrationRoleOther', 'registrationDepartment', 'registrationDepartmentOther']
        .map(visible).find(el => el && !el.value.trim());
    }
    return null;
  }
  for (const id of ['loginStatus', 'passwordRecoveryStatus', 'status']) {
    const status = document.getElementById(id);
    if (!status) continue;
    const anchor = document.createComment('auth status home');
    status.before(anchor);
    let previous = null, lastMessage = '';
    function update() {
      const message = status.textContent.trim();
      let target = status.classList.contains('error') ? fieldFor(message, id === 'passwordRecoveryStatus') : null;
      if (id === 'status' && document.getElementById('emailForm') && status.classList.contains('error')) {
        if (/כתובות המייל שהוזנו אינן תואמות/.test(message)) target = visible('confirmEmail');
        else if (/יש למלא את כל השדות/.test(message)) target = ['phone', 'email', 'confirmEmail'].map(visible).find(el => el && !el.value.trim());
      }
      if (previous && previous !== target) {
        previous.removeAttribute('aria-invalid');
        const described = (previous.getAttribute('aria-describedby') || '').split(/\s+/).filter(x => x && x !== id);
        if (described.length) previous.setAttribute('aria-describedby', described.join(' '));
        else previous.removeAttribute('aria-describedby');
      }
      if (target) {
        const field = target.closest('.authField');
        if (field) { if (status.parentElement !== field) field.append(status); }
        else if (status.previousElementSibling !== target) target.after(status);
        target.setAttribute('aria-invalid', 'true');
        const described = new Set((target.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
        described.add(id);target.setAttribute('aria-describedby', [...described].join(' '));
        if (!status.classList.contains('authFieldFeedback')) status.classList.add('authFieldFeedback');
        if (message !== lastMessage) target.focus();
      } else {
        if (status.previousSibling !== anchor) anchor.after(status);
        if (status.classList.contains('authFieldFeedback')) status.classList.remove('authFieldFeedback');
      }
      previous = target;lastMessage = message;
    }
    new MutationObserver(update).observe(status, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    update();
  }
})();
