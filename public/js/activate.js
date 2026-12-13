(function () {
  document.addEventListener('DOMContentLoaded', function () {
    const card = document.getElementById('activationCard');
    const form = document.getElementById('activationForm');
    const destinationInput = document.getElementById('destinationInput');
    const upiIdInput = document.getElementById('upiIdInput');
    const upiNameInput = document.getElementById('upiNameInput');
    const saveBtn = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const alertBox = document.getElementById('activationAlert');
    const donePanel = document.getElementById('activationDone');
    const cancelledPanel = document.getElementById('activationCancelled');
    const reopenBtn = document.getElementById('reopenFormBtn');
    const savedDestText = document.getElementById('savedDestinationText');
    const testRedirectLink = document.getElementById('testRedirectLink');
    const activationWarning = document.getElementById('activationWarning');
    const directUpiBox = document.getElementById('directUpiBox');
    const directUpiPngLink = document.getElementById('directUpiPngLink');
    const directUpiSvgLink = document.getElementById('directUpiSvgLink');

    if (!card || !form || (!destinationInput && !upiIdInput)) return;

    const codeId = card.getAttribute('data-code-id');
    const codeNumber = (card.getAttribute('data-code-number') || '').replace(/^#/, '');
    const codeType = card.getAttribute('data-code-type') || 'normal';
    const csrfMeta = document.querySelector('meta[name="csrf-token"]');
    const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') : '';

    const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/;

    function showAlert(msg, isError) {
      alertBox.textContent = msg;
      alertBox.className = 'alert ' + (isError ? 'alert-error' : 'alert-success');
    }

    function clearAlert() {
      alertBox.textContent = '';
      alertBox.className = 'alert hidden';
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearAlert();

      let payload;
      if (codeType === 'upi') {
        const upiId = upiIdInput ? upiIdInput.value.trim() : '';
        const upiName = upiNameInput ? upiNameInput.value.trim() : '';
        if (!UPI_ID_REGEX.test(upiId)) {
          showAlert('Please enter a valid UPI ID (e.g. name@bank).', true);
          return;
        }
        payload = { upiId: upiId, upiName: upiName };
      } else {
        const rawValue = destinationInput.value.trim();
        if (!rawValue) {
          showAlert('Please enter a valid link, e.g. https://… or upi://pay?….', true);
          return;
        }
        payload = { destination: rawValue };
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        const res = await fetch('/admin/api/codes/' + encodeURIComponent(codeId) + '/destination', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken,
          },
          body: JSON.stringify(payload),
        });

        const data = await res.json().catch(function () {
          return {};
        });

        if (!res.ok) {
          throw new Error(data.error || 'Failed to save destination.');
        }

        form.classList.add('hidden');
        donePanel.classList.remove('hidden');
        savedDestText.textContent = data.code.destination;
        testRedirectLink.setAttribute('href', '/q/' + encodeURIComponent(codeId));

        if (activationWarning && Array.isArray(data.warnings) && data.warnings.length > 0) {
          activationWarning.textContent = data.warnings.join(' ');
          activationWarning.classList.remove('hidden');
        } else if (activationWarning) {
          activationWarning.classList.add('hidden');
        }

        const isUpiWithId =
          data.code.type === 'upi' && Boolean(data.code.upi_id) && /^upi:\/\//i.test(data.code.destination || '');
        if (directUpiBox && isUpiWithId) {
          const numFile = codeNumber || String(data.code.number || '').padStart(3, '0');
          directUpiPngLink.setAttribute('href', '/admin/api/codes/' + encodeURIComponent(codeId) + '/upi-qr.png');
          directUpiPngLink.setAttribute('download', 'upi-qr-' + numFile + '.png');
          directUpiSvgLink.setAttribute('href', '/admin/api/codes/' + encodeURIComponent(codeId) + '/upi-qr.svg');
          directUpiSvgLink.setAttribute('download', 'upi-qr-' + numFile + '.svg');
          directUpiBox.classList.remove('hidden');
        }
      } catch (err) {
        showAlert(err.message || 'Unable to save destination.', true);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    });

    cancelBtn.addEventListener('click', function () {
      clearAlert();
      if (destinationInput) destinationInput.value = '';
      if (upiIdInput) upiIdInput.value = '';
      if (upiNameInput) upiNameInput.value = '';
      form.classList.add('hidden');
      cancelledPanel.classList.remove('hidden');
    });

    if (reopenBtn) {
      reopenBtn.addEventListener('click', function () {
        cancelledPanel.classList.add('hidden');
        form.classList.remove('hidden');
        if (upiIdInput) {
          upiIdInput.focus();
        } else if (destinationInput) {
          destinationInput.focus();
        }
      });
    }
  });
})();
