/* Reusable animated visibility toggle for login, Admin users/settings and dialogs.
   All password values remain in their original input; this changes type only. */
(function () {
  'use strict';
  const selector = 'button[onclick^="togglePasswordVisibility("],button[onclick^="toggleDialogPassword("]';
  const eye = `<svg class="maha-pw-eye" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <path class="maha-eye-outline" d="M2.5 14S6.7 7.5 14 7.5 25.5 14 25.5 14 21.3 20.5 14 20.5 2.5 14 2.5 14Z" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"/>
    <circle class="maha-eye-pupil" cx="14" cy="14" r="3.6" fill="currentColor"/>
    <path class="maha-eye-slash" d="M5 23 23 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;

  function enhance(button) {
    if (!button || button.dataset.passwordToggleEnhanced === 'true') return;
    button.dataset.passwordToggleEnhanced = 'true';
    button.type = 'button';
    button.classList.add('maha-password-toggle');
    button.innerHTML = eye;
    const hidden = button.getAttribute('aria-pressed') !== 'true';
    button.classList.toggle('is-visible', !hidden);
    button.setAttribute('aria-pressed', String(!hidden));
    button.setAttribute('aria-label', hidden ? 'Tampilkan password' : 'Sembunyikan password');
    button.title = hidden ? 'Lihat password' : 'Sembunyikan password';
  }

  function enhanceAll(root) {
    if (!root) return;
    if (root.matches && root.matches(selector)) enhance(root);
    if (root.querySelectorAll) root.querySelectorAll(selector).forEach(enhance);
  }

  window.mahaTogglePasswordVisibility = function (id, button) {
    const input = document.getElementById(id);
    if (!input || !button) return;
    enhance(button);
    const show = input.type === 'password';
    const selectionStart = (() => { try { return input.selectionStart; } catch { return null; } })();
    input.type = show ? 'text' : 'password';
    button.classList.toggle('is-visible', show);
    button.setAttribute('aria-pressed', String(show));
    button.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
    button.title = show ? 'Sembunyikan password' : 'Lihat password';
    // Focus stays on the field for keyboard users, without changing its value.
    if (selectionStart !== null && document.activeElement === input) {
      try { input.setSelectionRange(selectionStart, selectionStart); } catch { /* ignore */ }
    }
  };

  function init() {
    enhanceAll(document);
    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) if (node.nodeType === 1) enhanceAll(node);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
