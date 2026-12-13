(function () {
  let csrfToken = '';
  let allCodes = [];
  let currentFilter = 'all';
  let currentView = 'table';
  let searchQuery = '';
  let pendingModalAction = null;

  const globalAlert = document.getElementById('globalAlert');
  const codesContainer = document.getElementById('codesContainer');
  const generateForm = document.getElementById('generateForm');
  const generateCount = document.getElementById('generateCount');
  const generateBtn = document.getElementById('generateBtn');
  const manualSetForm = document.getElementById('manualSetForm');
  const manualIdentifier = document.getElementById('manualIdentifier');
  const manualDestination = document.getElementById('manualDestination');
  const manualSetBtn = document.getElementById('manualSetBtn');
  const searchInput = document.getElementById('searchInput');
  const viewTableBtn = document.getElementById('viewTableBtn');
  const viewGridBtn = document.getElementById('viewGridBtn');
  const printSheetLink = document.getElementById('printSheetLink');
  const logoutBtn = document.getElementById('logoutBtn');

  const statTotal = document.getElementById('statTotal');
  const statActive = document.getElementById('statActive');
  const statBlank = document.getElementById('statBlank');
  const statScans = document.getElementById('statScans');

  const passwordModal = document.getElementById('passwordModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalDescription = document.getElementById('modalDescription');
  const modalAlert = document.getElementById('modalAlert');
  const modalForm = document.getElementById('modalForm');
  const modalPasswordInput = document.getElementById('modalPasswordInput');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const modalConfirmBtn = document.getElementById('modalConfirmBtn');

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showGlobalAlert(message, isError) {
    globalAlert.textContent = message;
    globalAlert.className = 'alert ' + (isError ? 'alert-error' : 'alert-success');
    clearTimeout(showGlobalAlert._timer);
    showGlobalAlert._timer = setTimeout(function () {
      globalAlert.className = 'alert hidden';
    }, 5000);
  }

  async function apiFetch(url, options) {
    const opts = Object.assign({ headers: {} }, options || {});
    opts.headers = Object.assign({}, opts.headers, {
      'Accept': 'application/json',
    });
    if (opts.method && opts.method !== 'GET') {
      opts.headers['X-CSRF-Token'] = csrfToken;
    }
    const res = await fetch(url, opts);
    if (res.status === 401) {
      window.location.href = '/login';
      throw new Error('Session expired');
    }
    const data = await res.json().catch(function () {
      return {};
    });
    if (!res.ok) {
      const error = new Error(data.error || 'Request failed');
      error.status = res.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function formatNumberLabel(num) {
    return '#' + String(num).padStart(3, '0');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch (_) {
      return '—';
    }
  }

  function updateStats() {
    const total = allCodes.length;
    const active = allCodes.filter(function (c) {
      return Boolean(c.destination);
    }).length;
    const blank = total - active;
    const scans = allCodes.reduce(function (sum, c) {
      return sum + (Number(c.scan_count) || 0);
    }, 0);

    statTotal.textContent = String(total);
    statActive.textContent = String(active);
    statBlank.textContent = String(blank);
    statScans.textContent = String(scans);
  }

  function getFilteredCodes() {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    return allCodes.filter(function (c) {
      const isActive = Boolean(c.destination);
      if (currentFilter === 'blank' && isActive) return false;
      if (currentFilter === 'active' && !isActive) return false;
      if (currentFilter === 'locked' && !c.locked) return false;

      if (!q) return true;
      const numPlain = String(c.number);
      const numPadded = String(c.number).padStart(3, '0');
      const idMatch = c.id.toLowerCase().includes(q);
      const numMatch = numPlain.includes(q) || numPadded.includes(q);
      const destMatch = (c.destination || '').toLowerCase().includes(q);
      return idMatch || numMatch || destMatch;
    });
  }

  function renderDestinationControl(code) {
    const isBlank = !code.destination;
    if (isBlank) {
      return (
        '<form class="dest-form" data-action="set-link" data-id="' + esc(code.id) + '">' +
        '<input type="url" class="input mono text-xs" name="destination" placeholder="https://example.com" required />' +
        '<button type="submit" class="btn btn-primary btn-xs">Save</button>' +
        '</form>'
      );
    }

    if (!code.locked) {
      return (
        '<form class="dest-form" data-action="save-unlocked" data-id="' + esc(code.id) + '">' +
        '<input type="url" class="input mono text-xs" name="destination" value="' + esc(code.destination) + '" required />' +
        '<button type="submit" class="btn btn-primary btn-xs">Save &amp; Lock</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="relock" data-id="' + esc(code.id) + '">Cancel</button>' +
        '</form>'
      );
    }

    return (
      '<div class="dest-readonly">' +
      '<input type="text" class="input mono text-xs" value="' + esc(code.destination) + '" readonly />' +
      '<div class="actions-cell">' +
      '<a href="' + esc(code.destination) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Open</a>' +
      '<button type="button" class="btn btn-warning btn-xs" data-action="unlock" data-id="' + esc(code.id) + '">Unlock to edit</button>' +
      '</div>' +
      '</div>'
    );
  }

  function renderStatusBadges(code) {
    const statusBadge = code.destination
      ? '<span class="badge badge-active">Active</span>'
      : '<span class="badge badge-blank">Blank</span>';
    const lockBadge = code.locked
      ? '<span class="badge badge-locked">Locked</span>'
      : code.destination
        ? '<span class="badge badge-unlocked">Unlocked</span>'
        : '';
    return statusBadge + (lockBadge ? ' ' + lockBadge : '');
  }

  function renderCodes() {
    const filtered = getFilteredCodes();
    if (printSheetLink) {
      printSheetLink.setAttribute('href', '/admin/print?filter=' + encodeURIComponent(currentFilter));
    }

    if (filtered.length === 0) {
      codesContainer.innerHTML =
        '<div class="card text-center text-muted">No QR codes match your current search or filter.</div>';
      return;
    }

    if (currentView === 'grid') {
      const cards = filtered
        .map(function (code) {
          const numLabel = formatNumberLabel(code.number);
          const pngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.png';
          const svgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.svg';
          return (
            '<article class="code-card">' +
            '<div class="code-card-top">' +
            '<strong>' + esc(numLabel) + ' <span class="text-muted mono text-xs">(' + esc(code.id) + ')</span></strong>' +
            '<div>' + renderStatusBadges(code) + '</div>' +
            '</div>' +
            '<div class="code-card-preview">' +
            '<img class="qr-thumb-lg" src="' + svgUrl + '" alt="QR ' + esc(numLabel) + '" loading="lazy" />' +
            '<div class="code-card-preview-info">' +
            '<span class="text-xs text-muted mono break-all">' + esc(code.qrUrl) + '</span>' +
            '<a href="/q/' + esc(code.id) + '" target="_blank" rel="noopener noreferrer" class="text-xs">Test Scan</a>' +
            '</div>' +
            '</div>' +
            renderDestinationControl(code) +
            '<div class="code-card-meta">' +
            '<span>Scans: <strong>' + esc(code.scan_count) + '</strong></span>' +
            '<span>Created: ' + esc(formatDate(code.created_at)) + '</span>' +
            '</div>' +
            '<div class="actions-cell">' +
            '<a href="' + pngUrl + '" download="qr-' + esc(code.number) + '-' + esc(code.id) + '.png" class="btn btn-secondary btn-xs">PNG</a>' +
            '<a href="' + svgUrl + '" download="qr-' + esc(code.number) + '-' + esc(code.id) + '.svg" class="btn btn-secondary btn-xs">SVG</a>' +
            '<button type="button" class="btn btn-danger btn-xs" data-action="delete" data-id="' + esc(code.id) + '">Delete</button>' +
            '</div>' +
            '</article>'
          );
        })
        .join('');

      codesContainer.innerHTML = '<div class="codes-grid">' + cards + '</div>';
      return;
    }

    const rows = filtered
      .map(function (code) {
        const numLabel = formatNumberLabel(code.number);
        const pngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.png';
        const svgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.svg';
        return (
          '<tr>' +
          '<td><strong>' + esc(numLabel) + '</strong><div class="mono text-xs text-muted">' + esc(code.id) + '</div></td>' +
          '<td><img class="qr-thumb" src="' + svgUrl + '" alt="QR ' + esc(numLabel) + '" loading="lazy" />' +
          '<a href="/q/' + esc(code.id) + '" target="_blank" rel="noopener noreferrer" class="text-xs">Scan URL</a></td>' +
          '<td>' + renderStatusBadges(code) + '</td>' +
          '<td>' + renderDestinationControl(code) + '</td>' +
          '<td><strong>' + esc(code.scan_count) + '</strong></td>' +
          '<td class="text-xs text-muted">' + esc(formatDate(code.created_at)) + '</td>' +
          '<td>' +
          '<div class="actions-cell">' +
          '<a href="' + pngUrl + '" download="qr-' + esc(code.number) + '-' + esc(code.id) + '.png" class="btn btn-secondary btn-xs">PNG</a>' +
          '<a href="' + svgUrl + '" download="qr-' + esc(code.number) + '-' + esc(code.id) + '.svg" class="btn btn-secondary btn-xs">SVG</a>' +
          '<button type="button" class="btn btn-danger btn-xs" data-action="delete" data-id="' + esc(code.id) + '">Delete</button>' +
          '</div>' +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    codesContainer.innerHTML =
      '<div class="table-wrap">' +
      '<table class="qr-table">' +
      '<thead><tr>' +
      '<th>Number</th>' +
      '<th>QR Preview</th>' +
      '<th>Status</th>' +
      '<th>Destination</th>' +
      '<th>Scans</th>' +
      '<th>Created</th>' +
      '<th>Actions</th>' +
      '</tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '</table>' +
      '</div>';
  }

  async function loadDashboard() {
    const csrfData = await apiFetch('/admin/api/csrf');
    csrfToken = csrfData.csrfToken;
    const listData = await apiFetch('/admin/api/codes');
    allCodes = listData.codes || [];
    updateStats();
    renderCodes();
  }

  function openPasswordModal(config) {
    pendingModalAction = config;
    modalTitle.textContent = config.title;
    modalDescription.textContent = config.description;
    modalConfirmBtn.textContent = config.confirmText || 'Confirm';
    modalConfirmBtn.className = 'btn ' + (config.danger ? 'btn-danger' : 'btn-primary');
    modalAlert.className = 'alert alert-error hidden mt-3';
    modalAlert.textContent = '';
    modalPasswordInput.value = '';
    passwordModal.classList.remove('hidden');
    modalPasswordInput.focus();
  }

  function closePasswordModal() {
    pendingModalAction = null;
    passwordModal.classList.add('hidden');
    modalPasswordInput.value = '';
  }

  generateForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    const count = parseInt(generateCount.value, 10);
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      showGlobalAlert('Please enter a count between 1 and 100.', true);
      return;
    }

    generateBtn.disabled = true;
    generateBtn.textContent = 'Generating...';
    try {
      const data = await apiFetch('/admin/api/codes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: count }),
      });
      allCodes = allCodes.concat(data.codes || []);
      allCodes.sort(function (a, b) {
        return Number(a.number) - Number(b.number);
      });
      updateStats();
      renderCodes();
      showGlobalAlert('Generated ' + (data.codes || []).length + ' blank QR code(s).', false);
    } catch (err) {
      showGlobalAlert(err.message, true);
    } finally {
      generateBtn.disabled = false;
      generateBtn.textContent = 'Generate blank QR codes';
    }
  });

  if (manualSetForm) {
    manualSetForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const identifier = manualIdentifier.value.trim();
      const destination = manualDestination.value.trim();
      if (!identifier || !destination) return;

      manualSetBtn.disabled = true;
      manualSetBtn.textContent = 'Saving...';
      try {
        const data = await apiFetch('/admin/api/codes/set-by-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: identifier, destination: destination }),
        });

        if (data && data.code) {
          allCodes = allCodes.map(function (c) {
            return c.id === data.code.id ? data.code : c;
          });
          updateStats();
          renderCodes();
          manualIdentifier.value = '';
          manualDestination.value = '';
          showGlobalAlert(
            'Saved link for ' + formatNumberLabel(data.code.number) + ' (' + data.code.id + ') and locked.',
            false
          );
        }
      } catch (err) {
        if (err.status === 409 && err.data && err.data.locked && err.data.code) {
          const targetCode = err.data.code;
          const numLabel = formatNumberLabel(targetCode.number);
          openPasswordModal({
            type: 'unlock-and-set',
            id: targetCode.id,
            pendingDestination: destination,
            title: 'Unlock ' + numLabel + ' to Update Link',
            description:
              numLabel +
              ' (' +
              targetCode.id +
              ') is locked. Re-enter your admin password to unlock, update its link, and re-lock.',
            confirmText: 'Unlock & Save',
            danger: false,
          });
        } else {
          showGlobalAlert(err.message, true);
        }
      } finally {
        manualSetBtn.disabled = false;
        manualSetBtn.textContent = 'Set Link';
      }
    });
  }

  searchInput.addEventListener('input', function () {
    searchQuery = searchInput.value;
    renderCodes();
  });

  document.querySelectorAll('[data-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('[data-filter]').forEach(function (b) {
        b.classList.remove('active');
      });
      btn.classList.add('active');
      currentFilter = btn.getAttribute('data-filter') || 'all';
      renderCodes();
    });
  });

  viewTableBtn.addEventListener('click', function () {
    currentView = 'table';
    viewTableBtn.classList.add('active');
    viewGridBtn.classList.remove('active');
    renderCodes();
  });

  viewGridBtn.addEventListener('click', function () {
    currentView = 'grid';
    viewGridBtn.classList.add('active');
    viewTableBtn.classList.remove('active');
    renderCodes();
  });

  codesContainer.addEventListener('submit', async function (e) {
    const form = e.target.closest('form[data-action]');
    if (!form) return;
    e.preventDefault();

    const action = form.getAttribute('data-action');
    const id = form.getAttribute('data-id');
    const input = form.querySelector('input[name="destination"]');
    const destination = input ? input.value.trim() : '';

    try {
      let data;
      if (action === 'set-link') {
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination: destination }),
        });
        showGlobalAlert('Link saved and code locked.', false);
      } else if (action === 'save-unlocked') {
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination: destination }),
        });
        showGlobalAlert('Destination updated and code re-locked.', false);
      }

      if (data && data.code) {
        allCodes = allCodes.map(function (c) {
          return c.id === id ? data.code : c;
        });
        updateStats();
        renderCodes();
      }
    } catch (err) {
      showGlobalAlert(err.message, true);
    }
  });

  codesContainer.addEventListener('click', async function (e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');
    const code = allCodes.find(function (c) {
      return c.id === id;
    });
    if (!code) return;

    const numLabel = formatNumberLabel(code.number);

    if (action === 'unlock') {
      openPasswordModal({
        type: 'unlock',
        id: id,
        title: 'Unlock ' + numLabel + ' to Edit',
        description: 'Re-enter your admin password to unlock ' + numLabel + ' for editing.',
        confirmText: 'Unlock',
        danger: false,
      });
    } else if (action === 'delete') {
      openPasswordModal({
        type: 'delete',
        id: id,
        title: 'Delete ' + numLabel + '?',
        description: 'This permanently deletes ' + numLabel + ' (' + id + '). Re-enter your admin password to confirm.',
        confirmText: 'Delete Permanently',
        danger: true,
      });
    } else if (action === 'relock') {
      try {
        const data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/lock', {
          method: 'POST',
        });
        if (data.code) {
          allCodes = allCodes.map(function (c) {
            return c.id === id ? data.code : c;
          });
          updateStats();
          renderCodes();
        }
      } catch (err) {
        showGlobalAlert(err.message, true);
      }
    }
  });

  modalCancelBtn.addEventListener('click', closePasswordModal);

  passwordModal.addEventListener('click', function (e) {
    if (e.target === passwordModal) {
      closePasswordModal();
    }
  });

  modalForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!pendingModalAction) return;

    const password = modalPasswordInput.value;
    if (!password) return;

    modalConfirmBtn.disabled = true;
    modalAlert.className = 'alert alert-error hidden mt-3';

    try {
      const id = pendingModalAction.id;
      if (pendingModalAction.type === 'unlock') {
        const data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: password }),
        });
        if (data.code) {
          allCodes = allCodes.map(function (c) {
            return c.id === id ? data.code : c;
          });
        }
        closePasswordModal();
        renderCodes();
        showGlobalAlert('Code unlocked. Save your changes to re-lock it.', false);
      } else if (pendingModalAction.type === 'unlock-and-set') {
        await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: password }),
        });
        const updatedData = await apiFetch(
          '/admin/api/codes/' + encodeURIComponent(id) + '/destination',
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ destination: pendingModalAction.pendingDestination }),
          }
        );
        if (updatedData && updatedData.code) {
          allCodes = allCodes.map(function (c) {
            return c.id === id ? updatedData.code : c;
          });
        }
        closePasswordModal();
        updateStats();
        renderCodes();
        if (manualIdentifier) manualIdentifier.value = '';
        if (manualDestination) manualDestination.value = '';
        showGlobalAlert('Link updated and code re-locked.', false);
      } else if (pendingModalAction.type === 'delete') {
        await apiFetch('/admin/api/codes/' + encodeURIComponent(id), {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: password }),
        });
        allCodes = allCodes.filter(function (c) {
          return c.id !== id;
        });
        closePasswordModal();
        updateStats();
        renderCodes();
        showGlobalAlert('QR code deleted.', false);
      }
    } catch (err) {
      modalAlert.textContent = err.message || 'Verification failed.';
      modalAlert.className = 'alert alert-error mt-3';
    } finally {
      modalConfirmBtn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', async function () {
    try {
      await apiFetch('/logout', { method: 'POST' });
    } catch (_) {}
    window.location.href = '/login';
  });

  loadDashboard().catch(function (err) {
    showGlobalAlert(err.message || 'Unable to load dashboard.', true);
  });
})();
