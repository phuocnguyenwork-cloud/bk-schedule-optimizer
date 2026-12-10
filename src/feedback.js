(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const $toggle = $('feedbackToggle');
  const $panel = $('feedbackPanel');
  const $form = $('feedbackForm');
  const $feature = $('feedbackFeature');
  const $content = $('feedbackContent');
  const $honeypot = $form.elements.company;
  const $submit = $('feedbackSubmit');
  const $status = $('feedbackStatus');
  const $thanks = $('feedbackThanks');
  let closeTimer = null;
  let sending = false;

  function setStatus(message) {
    $status.textContent = message || '';
    $status.hidden = !message;
  }

  function closePanel() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    $panel.hidden = true;
    $toggle.setAttribute('aria-expanded', 'false');
    if (!$thanks.hidden) {
      $thanks.hidden = true;
      $form.hidden = false;
      $form.reset();
      setStatus('');
    }
    $toggle.focus();
  }

  $toggle.addEventListener('click', () => {
    if (!$panel.hidden) {
      closePanel();
      return;
    }
    $panel.hidden = false;
    $toggle.setAttribute('aria-expanded', 'true');
    window.setTimeout(() => $content.focus(), 0);
  });

  $('feedbackClose').addEventListener('click', closePanel);
  $('feedbackCancel').addEventListener('click', closePanel);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$panel.hidden) closePanel();
  });

  $form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending || !$form.reportValidity()) return;

    const content = $content.value.trim();
    if (!content) {
      setStatus('Vui lòng nhập nội dung góp ý.');
      $content.focus();
      return;
    }

    sending = true;
    $submit.disabled = true;
    $submit.textContent = 'Đang gửi...';
    setStatus('');

    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feature: $feature.value.trim(),
          content,
          company: $honeypot.value,
        }),
      });
      let result = {};
      try { result = await response.json(); } catch (_) {}
      if (!response.ok) {
        if (result.error === 'feedback_storage_unconfigured') {
          throw new Error('Hộp thư góp ý chưa được kết nối. Vui lòng thử lại sau.');
        }
        throw new Error(result.message || 'Chưa gửi được góp ý. Vui lòng thử lại.');
      }

      setStatus('');
      $form.hidden = true;
      $thanks.hidden = false;
      closeTimer = window.setTimeout(closePanel, 2200);
    } catch (error) {
      setStatus(error.message || 'Chưa gửi được góp ý. Vui lòng thử lại.');
    } finally {
      sending = false;
      $submit.disabled = false;
      $submit.textContent = 'Gửi góp ý';
    }
  });
})();
