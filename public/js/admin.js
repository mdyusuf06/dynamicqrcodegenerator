(function () {
  let csrfToken = '';
  let allCodes = [];
  let currentFilter = 'all';
  let currentTypeFilter = 'all';
  let currentGenerateType = 'normal';
  let currentView = 'table';
  let searchQuery = '';
  let pendingModalAction = null;
  const selectedIds = new Set();

  const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/;

  const globalAlert = document.getElementById('globalAlert');
  const tagSuccessBox = document.getElementById('tagSuccessBox');
  const tagSuccessTitle = document.getElementById('tagSuccessTitle');
  const tagSuccessUrl = document.getElementById('tagSuccessUrl');
  const tagSuccessCopyBtn = document.getElementById('tagSuccessCopyBtn');
  const tagSuccessShareBtn = document.getElementById('tagSuccessShareBtn');
  const tagSuccessCloseBtn = document.getElementById('tagSuccessCloseBtn');
  const codesContainer = document.getElementById('codesContainer');
  const generateSubtitle = document.getElementById('generateSubtitle');
  const generateTypeBtns = document.querySelectorAll('[data-gen-type]');
  const generateForm = document.getElementById('generateForm');
  const generateCount = document.getElementById('generateCount');
  const generateName = document.getElementById('generateName');
  const generateBtn = document.getElementById('generateBtn');
  const generateUpiExtra = document.getElementById('generateUpiExtra');
  const generatePickerWrap = document.getElementById('generatePickerWrap');
  const generateUpiPicker = document.getElementById('generateUpiPicker');
  const generateDirectUpi = document.getElementById('generateDirectUpi');
  const generateDirectFields = document.getElementById('generateDirectFields');
  const generateUpiId = document.getElementById('generateUpiId');
  const generateUpiName = document.getElementById('generateUpiName');
  const manualSetSubtitle = document.getElementById('manualSetSubtitle');
  const manualSetForm = document.getElementById('manualSetForm');
  const manualIdentifier = document.getElementById('manualIdentifier');
  const manualNormalWrap = document.getElementById('manualNormalWrap');
  const manualDestination = document.getElementById('manualDestination');
  const manualUpiWrap = document.getElementById('manualUpiWrap');
  const manualUpiId = document.getElementById('manualUpiId');
  const manualUpiName = document.getElementById('manualUpiName');
  const manualDirectWarning = document.getElementById('manualDirectWarning');
  const manualSetBtn = document.getElementById('manualSetBtn');
  const searchInput = document.getElementById('searchInput');
  const viewTableBtn = document.getElementById('viewTableBtn');
  const viewGridBtn = document.getElementById('viewGridBtn');
  const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');
  const deleteAllBtn = document.getElementById('deleteAllBtn');
  const exportCsvBtn = document.getElementById('exportCsvBtn');
  const printSheetLink = document.getElementById('printSheetLink');
  const logoutBtn = document.getElementById('logoutBtn');

  const statTotal = document.getElementById('statTotal');
  const statActive = document.getElementById('statActive');
  const statBlank = document.getElementById('statBlank');
  const statScans = document.getElementById('statScans');

  const passwordModal = document.getElementById('passwordModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalDescription = document.getElementById('modalDescription');
  const modalWarningBanner = document.getElementById('modalWarningBanner');
  const modalAlert = document.getElementById('modalAlert');
  const modalForm = document.getElementById('modalForm');
  const modalConfirmTextWrap = document.getElementById('modalConfirmTextWrap');
  const modalConfirmTextInput = document.getElementById('modalConfirmTextInput');
  const modalPasswordInput = document.getElementById('modalPasswordInput');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const modalConfirmBtn = document.getElementById('modalConfirmBtn');

  const DELETE_WARNING =
    'Warning: Deleted QR codes stop working permanently, including physical printed ones.';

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

  function syncSelectionUi() {
    const existingIds = new Set(
      allCodes.map(function (c) {
        return c.id;
      })
    );
    Array.from(selectedIds).forEach(function (id) {
      if (!existingIds.has(id)) selectedIds.delete(id);
    });

    const count = selectedIds.size;
    if (deleteSelectedBtn) {
      deleteSelectedBtn.textContent = 'Delete selected (' + count + ')';
      deleteSelectedBtn.disabled = count === 0;
    }
    if (deleteAllBtn) {
      deleteAllBtn.disabled = allCodes.length === 0;
    }
  }

  function getCodeTypeLabel(code) {
    if (code.type === 'upi') {
      return code.direct ? 'UPI Direct' : 'UPI';
    }
    return 'Normal';
  }

  function getFilteredCodes() {
    const rawQ = searchQuery.trim().toLowerCase();
    const numQ = rawQ.replace(/^#/, '');
    return allCodes.filter(function (c) {
      const codeType = c.type === 'upi' ? 'upi' : 'normal';
      if (currentTypeFilter !== 'all' && codeType !== currentTypeFilter) return false;

      const isActive = Boolean(c.destination);
      if (currentFilter === 'blank' && isActive) return false;
      if (currentFilter === 'active' && !isActive) return false;
      if (currentFilter === 'locked' && !c.locked) return false;

      if (!rawQ) return true;
      const numPlain = String(c.number);
      const numPadded = String(c.number).padStart(3, '0');
      const numMatch = numQ ? numPlain.includes(numQ) || numPadded.includes(numQ) : false;
      const nameMatch = (c.name || '').toLowerCase().includes(rawQ);
      const destMatch = (c.destination || '').toLowerCase().includes(rawQ);
      const typeMatch = getCodeTypeLabel(c).toLowerCase().includes(rawQ);
      const upiMatch =
        (c.upi_id || '').toLowerCase().includes(rawQ) ||
        (c.upi_name || '').toLowerCase().includes(rawQ);
      return numMatch || nameMatch || destMatch || typeMatch || upiMatch;
    });
  }

  function renderNameControl(code) {
    return (
      '<form class="name-form" data-action="save-name" data-id="' + esc(code.id) + '">' +
      '<input type="text" class="input input-inline-name" name="name" maxlength="120" value="' +
      esc(code.name || '') +
      '" placeholder="Add name..." />' +
      '<button type="submit" class="btn btn-secondary btn-xs">Save</button>' +
      '</form>'
    );
  }

  function isHttpUrl(url) {
    return /^https?:\/\//i.test(String(url || '').trim());
  }

  function isUpiUrl(url) {
    return /^upi:\/\//i.test(String(url || '').trim());
  }

  function copyToClipboard(text, btn) {
    if (!text) return;
    const markCopied = function () {
      if (!btn) return;
      const prev = btn.getAttribute('data-orig-label') || btn.textContent;
      btn.setAttribute('data-orig-label', prev);
      btn.textContent = 'Copied';
      setTimeout(function () {
        btn.textContent = prev;
      }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(function () {});
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'sr-only';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        markCopied();
      } catch (_) {}
      document.body.removeChild(ta);
    }
  }

  function showTagLinkSuccess(code) {
    if (!tagSuccessBox || !tagSuccessUrl || !code) return;
    const tagUrl = code.qrUrl || window.location.origin + '/q/' + encodeURIComponent(code.id);
    if (tagSuccessTitle) {
      tagSuccessTitle.textContent = 'Link for NFC tag / QR (' + formatNumberLabel(code.number) + ')';
    }
    tagSuccessUrl.value = tagUrl;
    if (tagSuccessShareBtn) {
      tagSuccessShareBtn.classList.toggle('hidden', typeof navigator.share !== 'function');
    }
    tagSuccessBox.classList.remove('hidden');
  }

  if (tagSuccessCopyBtn && tagSuccessUrl) {
    tagSuccessCopyBtn.addEventListener('click', function () {
      copyToClipboard(tagSuccessUrl.value, tagSuccessCopyBtn);
      showGlobalAlert('Copied', false);
    });
  }

  if (tagSuccessShareBtn && tagSuccessUrl) {
    tagSuccessShareBtn.addEventListener('click', function () {
      if (typeof navigator.share !== 'function' || !tagSuccessUrl.value) return;
      navigator
        .share({
          title: 'QR Tag Link',
          url: tagSuccessUrl.value,
        })
        .catch(function () {});
    });
  }

  if (tagSuccessCloseBtn && tagSuccessBox) {
    tagSuccessCloseBtn.addEventListener('click', function () {
      tagSuccessBox.classList.add('hidden');
    });
  }

  function renderQrActions(code) {
    const numFile = String(code.number).padStart(3, '0');
    const pngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.png';
    const svgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.svg';
    const copyTagBtn =
      '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-tag-link" data-id="' +
      esc(code.id) +
      '">Copy tag link</button>';

    if (code.direct && code.type === 'upi') {
      const upiPngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/upi-qr.png';
      const upiSvgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/upi-qr.svg';
      return (
        '<div class="actions-stack">' +
        '<div class="actions-cell">' +
        '<span class="text-xs font-bold">Download direct UPI QR:</span>' +
        '<a href="' + upiPngUrl + '" download="upi-qr-' + esc(numFile) + '.png" class="btn btn-secondary btn-xs">PNG</a>' +
        '<a href="' + upiSvgUrl + '" download="upi-qr-' + esc(numFile) + '.svg" class="btn btn-secondary btn-xs">SVG</a>' +
        copyTagBtn +
        '<button type="button" class="btn btn-danger btn-xs" data-action="delete" data-id="' + esc(code.id) + '">Delete</button>' +
        '</div>' +
        '<p class="qr-tip-text">Encodes the UPI ID directly. Works in Google Pay, PhonePe &amp; camera scanners.</p>' +
        '</div>'
      );
    }

    let html =
      '<div class="actions-stack">' +
      '<div class="actions-cell">' +
      '<a href="' + pngUrl + '" download="qr-' + esc(numFile) + '.png" class="btn btn-secondary btn-xs">PNG</a>' +
      '<a href="' + svgUrl + '" download="qr-' + esc(numFile) + '.svg" class="btn btn-secondary btn-xs">SVG</a>' +
      copyTagBtn +
      '<button type="button" class="btn btn-danger btn-xs" data-action="delete" data-id="' + esc(code.id) + '">Delete</button>' +
      '</div>' +
      '<p class="qr-tip-text">Scan with the phone camera. UPI app scanners need the Direct UPI QR.</p>';

    if (code.type === 'upi') {
      const pickerChecked = code.picker !== false ? ' checked' : '';
      const previewUrl = '/admin/codes/' + encodeURIComponent(code.id) + '/preview-picker';
      html +=
        '<div class="picker-controls-row">' +
        '<label class="picker-toggle-label">' +
        '<input type="checkbox" class="picker-toggle-input" data-id="' + esc(code.id) + '"' + pickerChecked + ' />' +
        '<span>Show UPI app picker</span>' +
        '</label>' +
        '<a href="' + previewUrl + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Preview picker</a>' +
        '</div>';
    }

    if (code.type === 'upi' && code.upi_id) {
      const upiPngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/upi-qr.png';
      const upiSvgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/upi-qr.svg';
      html +=
        '<div class="upi-direct-box">' +
        '<div class="actions-cell">' +
        '<span class="text-xs font-bold">Download direct UPI QR:</span>' +
        '<a href="' + upiPngUrl + '" download="upi-qr-' + esc(numFile) + '.png" class="btn btn-secondary btn-xs">PNG</a>' +
        '<a href="' + upiSvgUrl + '" download="upi-qr-' + esc(numFile) + '.svg" class="btn btn-secondary btn-xs">SVG</a>' +
        '</div>' +
        '<p class="upi-direct-warning">This QR holds the UPI link directly. It works in UPI apps, but changing the link in the dashboard will NOT update it. Don&#39;t print it if you may change the link.</p>' +
        '</div>';
    }

    html += '</div>';
    return html;
  }

  function renderDestinationControl(code) {
    const isUpi = code.type === 'upi';

    if (code.direct) {
      const displayUpi = code.upi_id || '';
      return (
        '<div class="dest-readonly">' +
        '<div class="dest-truncated-row">' +
        '<span class="dest-truncated mono text-xs" title="' + esc(displayUpi) + '">' + esc(displayUpi) + '</span>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-dest" data-id="' + esc(code.id) + '">Copy</button>' +
        '</div>' +
        (code.upi_name ? '<div class="text-xs text-muted">' + esc(code.upi_name) + '</div>' : '') +
        '<p class="qr-tip-text">Printed QR holds the UPI ID. It can&#39;t be changed.</p>' +
        '</div>'
      );
    }

    const isBlank = !code.destination;
    if (isBlank) {
      if (isUpi) {
        return (
          '<form class="dest-form-col" data-action="set-upi-link" data-id="' + esc(code.id) + '">' +
          '<input type="text" autocapitalize="off" autocomplete="off" spellcheck="false" class="input mono text-xs" name="upiId" placeholder="UPI ID (e.g. name@bank)" required />' +
          '<div class="actions-cell">' +
          '<input type="text" maxlength="120" class="input text-xs" name="upiName" placeholder="Payee name (optional)" />' +
          '<button type="submit" class="btn btn-primary btn-xs">Save</button>' +
          '</div>' +
          '</form>'
        );
      }
      return (
        '<form class="dest-form" data-action="set-link" data-id="' + esc(code.id) + '">' +
        '<input type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" class="input mono text-xs" name="destination" placeholder="https://… or upi://pay?…" required />' +
        '<button type="submit" class="btn btn-primary btn-xs">Save</button>' +
        '</form>'
      );
    }

    if (!code.locked) {
      if (isUpi) {
        return (
          '<form class="dest-form-col" data-action="save-unlocked-upi" data-id="' + esc(code.id) + '">' +
          '<input type="text" autocapitalize="off" autocomplete="off" spellcheck="false" class="input mono text-xs" name="upiId" value="' + esc(code.upi_id || '') + '" placeholder="name@bank" required />' +
          '<input type="text" maxlength="120" class="input text-xs" name="upiName" value="' + esc(code.upi_name || '') + '" placeholder="Payee name (optional)" />' +
          '<div class="actions-cell">' +
          '<button type="submit" class="btn btn-primary btn-xs">Save &amp; Lock</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="relock" data-id="' + esc(code.id) + '">Cancel</button>' +
          '</div>' +
          '</form>'
        );
      }
      return (
        '<form class="dest-form" data-action="save-unlocked" data-id="' + esc(code.id) + '">' +
        '<input type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" class="input mono text-xs" name="destination" value="' + esc(code.destination) + '" required />' +
        '<button type="submit" class="btn btn-primary btn-xs">Save &amp; Lock</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="relock" data-id="' + esc(code.id) + '">Cancel</button>' +
        '</form>'
      );
    }

    if (isUpi) {
      const displayUpi = code.upi_id || '';
      return (
        '<div class="dest-readonly">' +
        '<div class="dest-truncated-row">' +
        '<span class="dest-truncated mono text-xs" title="' + esc(displayUpi) + '">' + esc(displayUpi) + '</span>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-dest" data-id="' + esc(code.id) + '">Copy</button>' +
        '</div>' +
        (code.upi_name ? '<div class="text-xs text-muted">' + esc(code.upi_name) + '</div>' : '') +
        '<div class="actions-cell">' +
        '<button type="button" class="btn btn-warning btn-xs" data-action="unlock" data-id="' + esc(code.id) + '">Unlock to edit</button>' +
        '</div>' +
        '</div>'
      );
    }

    const openLinkHtml = isHttpUrl(code.destination)
      ? '<a href="' + esc(code.destination) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Open</a>'
      : '';

    return (
      '<div class="dest-readonly">' +
      '<div class="dest-truncated-row">' +
      '<span class="dest-truncated mono text-xs" title="' + esc(code.destination) + '">' + esc(code.destination) + '</span>' +
      '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-dest" data-id="' + esc(code.id) + '">Copy</button>' +
      '</div>' +
      '<div class="actions-cell">' +
      openLinkHtml +
      '<button type="button" class="btn btn-warning btn-xs" data-action="unlock" data-id="' + esc(code.id) + '">Unlock to edit</button>' +
      '</div>' +
      '</div>'
    );
  }

  function renderTypeBadge(code) {
    if (code.type === 'upi') {
      return code.direct
        ? '<span class="badge badge-upi-direct">UPI Direct</span>'
        : '<span class="badge badge-upi">UPI</span>';
    }
    return '<span class="badge badge-normal">Normal</span>';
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
    syncSelectionUi();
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
          const numFile = String(code.number).padStart(3, '0');
          const pngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.png';
          const svgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.svg';
          const checkedAttr = selectedIds.has(code.id) ? ' checked' : '';
          return (
            '<article class="code-card">' +
            '<div class="code-card-top">' +
            '<label class="code-card-title-row">' +
            '<input type="checkbox" class="code-select-checkbox" data-id="' + esc(code.id) + '"' + checkedAttr + ' aria-label="Select ' + esc(numLabel) + '" />' +
            '<strong>' + esc(numLabel) + '</strong>' +
            '</label>' +
            '<div class="actions-cell">' + renderTypeBadge(code) + ' ' + renderStatusBadges(code) + '</div>' +
            '</div>' +
            renderNameControl(code) +
            '<div class="code-card-preview">' +
            '<img class="qr-thumb-lg" src="' + svgUrl + '" alt="QR ' + esc(numLabel) + '" loading="lazy" />' +
            '<div class="code-card-preview-info">' +
            '<span class="text-xs text-muted">QR Code ' + esc(numLabel) + '</span>' +
            (code.direct
              ? '<span class="text-xs text-muted">Direct UPI QR</span>'
              : '<a href="/q/' + esc(code.id) + '" target="_blank" rel="noopener noreferrer" class="text-xs">Test Scan</a>') +
            '</div>' +
            '</div>' +
            renderDestinationControl(code) +
            '<div class="code-card-meta">' +
            '<span>Scans: <strong>' + esc(code.scan_count) + '</strong></span>' +
            '<span>Created: ' + esc(formatDate(code.created_at)) + '</span>' +
            '</div>' +
            renderQrActions(code) +
            '</article>'
          );
        })
        .join('');

      codesContainer.innerHTML = '<div class="codes-grid">' + cards + '</div>';
      return;
    }

    const allVisibleSelected =
      filtered.length > 0 &&
      filtered.every(function (c) {
        return selectedIds.has(c.id);
      });

    const rows = filtered
      .map(function (code) {
        const numLabel = formatNumberLabel(code.number);
        const numFile = String(code.number).padStart(3, '0');
        const pngUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.png';
        const svgUrl = '/admin/api/codes/' + encodeURIComponent(code.id) + '/qr.svg';
        const checkedAttr = selectedIds.has(code.id) ? ' checked' : '';
        return (
          '<tr>' +
          '<td><input type="checkbox" class="code-select-checkbox" data-id="' + esc(code.id) + '"' + checkedAttr + ' aria-label="Select ' + esc(numLabel) + '" /></td>' +
          '<td><strong>' + esc(numLabel) + '</strong></td>' +
          '<td>' + renderNameControl(code) + '</td>' +
          '<td><img class="qr-thumb" src="' + svgUrl + '" alt="QR ' + esc(numLabel) + '" loading="lazy" />' +
          (code.direct
            ? '<span class="text-xs text-muted">Direct UPI QR</span>'
            : '<a href="/q/' + esc(code.id) + '" target="_blank" rel="noopener noreferrer" class="text-xs">Scan URL</a>') +
          '</td>' +
          '<td>' + renderTypeBadge(code) + '</td>' +
          '<td>' + renderStatusBadges(code) + '</td>' +
          '<td>' + renderDestinationControl(code) + '</td>' +
          '<td><strong>' + esc(code.scan_count) + '</strong></td>' +
          '<td class="text-xs text-muted">' + esc(formatDate(code.created_at)) + '</td>' +
          '<td>' + renderQrActions(code) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    codesContainer.innerHTML =
      '<div class="table-wrap">' +
      '<table class="qr-table">' +
      '<thead><tr>' +
      '<th><input type="checkbox" id="selectAllCheckbox"' + (allVisibleSelected ? ' checked' : '') + ' aria-label="Select all visible codes" /></th>' +
      '<th>Number</th>' +
      '<th>Name</th>' +
      '<th>QR Preview</th>' +
      '<th>Type</th>' +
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

    if (config.warningText) {
      modalWarningBanner.textContent = config.warningText;
      modalWarningBanner.className = 'alert alert-error mt-3';
    } else {
      modalWarningBanner.textContent = '';
      modalWarningBanner.className = 'alert alert-error hidden mt-3';
    }

    if (config.requireConfirmText) {
      modalConfirmTextWrap.classList.remove('hidden');
      modalConfirmTextInput.required = true;
      modalConfirmTextInput.value = '';
    } else {
      modalConfirmTextWrap.classList.add('hidden');
      modalConfirmTextInput.required = false;
      modalConfirmTextInput.value = '';
    }

    modalAlert.className = 'alert alert-error hidden mt-3';
    modalAlert.textContent = '';
    modalPasswordInput.value = '';
    passwordModal.classList.remove('hidden');
    if (config.requireConfirmText) {
      modalConfirmTextInput.focus();
    } else {
      modalPasswordInput.focus();
    }
  }

  function closePasswordModal() {
    pendingModalAction = null;
    passwordModal.classList.add('hidden');
    modalPasswordInput.value = '';
    modalConfirmTextInput.value = '';
    modalConfirmTextInput.required = false;
  }

  function getCodeByIdentifierInput(val) {
    const cleaned = String(val || '').trim();
    const match = cleaned.match(/^#?(\d+)$/);
    if (!match) return null;
    const num = Number(match[1]);
    return (
      allCodes.find(function (c) {
        return Number(c.number) === num;
      }) || null
    );
  }

  function syncGenerateUi() {
    const isUpi = currentGenerateType === 'upi';
    const isDirect = isUpi && Boolean(generateDirectUpi && generateDirectUpi.checked);

    if (generateUpiExtra) {
      generateUpiExtra.classList.toggle('hidden', !isUpi);
    }
    if (generatePickerWrap) {
      generatePickerWrap.classList.toggle('hidden', !isUpi || isDirect);
    }
    if (generateDirectFields) {
      generateDirectFields.classList.toggle('hidden', !isDirect);
    }
    if (generateUpiId) {
      generateUpiId.required = isDirect;
    }

    if (!isUpi) {
      if (generateSubtitle) {
        generateSubtitle.textContent =
          'Create 1–100 unconfigured QR codes with sequential numbers. Each encodes a permanent URL on your domain.';
      }
      if (generateBtn && !generateBtn.disabled) {
        generateBtn.textContent = 'Generate blank QR codes';
      }
    } else if (isDirect) {
      if (generateSubtitle) {
        generateSubtitle.textContent =
          'Generate direct UPI QR code(s). Each QR encodes upi://pay?... directly with its #number label.';
      }
      if (generateBtn && !generateBtn.disabled) {
        generateBtn.textContent = 'Generate direct UPI QR';
      }
    } else {
      if (generateSubtitle) {
        generateSubtitle.textContent =
          'Create 1–100 unconfigured UPI QR codes with sequential numbers. Scan to enter UPI ID later.';
      }
      if (generateBtn && !generateBtn.disabled) {
        generateBtn.textContent = 'Generate blank UPI QR codes';
      }
    }
  }

  function syncManualSetUi() {
    if (!manualIdentifier) return;
    const targetCode = getCodeByIdentifierInput(manualIdentifier.value);
    const isDirect = Boolean(targetCode && targetCode.direct);
    const isUpi = Boolean(targetCode && !targetCode.direct && targetCode.type === 'upi');

    if (manualNormalWrap) manualNormalWrap.classList.toggle('hidden', isDirect || isUpi);
    if (manualUpiWrap) manualUpiWrap.classList.toggle('hidden', !isUpi);
    if (manualDirectWarning) manualDirectWarning.classList.toggle('hidden', !isDirect);
    if (manualDestination) manualDestination.required = !isDirect && !isUpi;
    if (manualUpiId) manualUpiId.required = isUpi;
    if (manualSetBtn) manualSetBtn.disabled = isDirect;

    if (manualSetSubtitle) {
      if (isDirect) {
        manualSetSubtitle.textContent =
          formatNumberLabel(targetCode.number) +
          " is a direct UPI QR. Its printed QR holds the UPI ID and can't be changed.";
      } else if (isUpi) {
        manualSetSubtitle.textContent =
          'Enter the UPI ID (and optional payee name) for ' +
          formatNumberLabel(targetCode.number) +
          '. Locked codes require password unlock.';
        if (manualUpiId && !manualUpiId.value && targetCode.upi_id) {
          manualUpiId.value = targetCode.upi_id;
        }
        if (manualUpiName && !manualUpiName.value && targetCode.upi_name) {
          manualUpiName.value = targetCode.upi_name;
        }
      } else {
        manualSetSubtitle.textContent =
          'Assign any link (e.g. https://… or upi://pay?…) using its number (4 or #004). Locked codes require password unlock.';
      }
    }
  }

  if (generateTypeBtns.length) {
    generateTypeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        generateTypeBtns.forEach(function (b) {
          b.classList.remove('active');
        });
        btn.classList.add('active');
        currentGenerateType = btn.getAttribute('data-gen-type') === 'upi' ? 'upi' : 'normal';
        syncGenerateUi();
      });
    });
  }

  if (generateDirectUpi) {
    generateDirectUpi.addEventListener('change', syncGenerateUi);
  }

  syncGenerateUi();
  syncManualSetUi();

  generateForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    const count = parseInt(generateCount.value, 10);
    const name = generateName ? generateName.value.trim() : '';
    const isUpi = currentGenerateType === 'upi';
    const isDirect = isUpi && Boolean(generateDirectUpi && generateDirectUpi.checked);
    const upiId = generateUpiId ? generateUpiId.value.trim() : '';
    const upiName = generateUpiName ? generateUpiName.value.trim() : '';

    if (!Number.isInteger(count) || count < 1 || count > 100) {
      showGlobalAlert('Please enter a count between 1 and 100.', true);
      return;
    }

    if (isDirect && !UPI_ID_REGEX.test(upiId)) {
      showGlobalAlert('Please enter a valid UPI ID (e.g. name@bank).', true);
      return;
    }

    generateBtn.disabled = true;
    generateBtn.textContent = 'Generating...';
    try {
      const payload = {
        count: count,
        name: name,
        type: currentGenerateType,
        direct: isDirect,
      };
      if (isUpi && !isDirect && generateUpiPicker) {
        payload.picker = Boolean(generateUpiPicker.checked);
      }
      if (isDirect) {
        payload.upiId = upiId;
        payload.upiName = upiName;
      }

      const data = await apiFetch('/admin/api/codes/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      allCodes = allCodes.concat(data.codes || []);
      allCodes.sort(function (a, b) {
        return Number(a.number) - Number(b.number);
      });
      if (generateName) generateName.value = '';
      if (isDirect) {
        if (generateUpiId) generateUpiId.value = '';
        if (generateUpiName) generateUpiName.value = '';
      }
      updateStats();
      renderCodes();
      syncManualSetUi();
      const createdCount = (data.codes || []).length;
      const msg = isDirect
        ? 'Generated ' + createdCount + ' direct UPI QR code(s).'
        : isUpi
          ? 'Generated ' + createdCount + ' blank UPI QR code(s).'
          : 'Generated ' + createdCount + ' blank QR code(s).';
      showGlobalAlert(msg, false);
    } catch (err) {
      showGlobalAlert(err.message, true);
    } finally {
      generateBtn.disabled = false;
      syncGenerateUi();
    }
  });

  if (manualIdentifier) {
    manualIdentifier.addEventListener('input', syncManualSetUi);
  }

  if (manualSetForm) {
    manualSetForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const identifier = manualIdentifier.value.trim();
      if (!identifier) return;

      const targetCode = getCodeByIdentifierInput(identifier);
      if (targetCode && targetCode.direct) {
        showGlobalAlert("Printed QR holds the UPI ID. It can't be changed.", true);
        return;
      }

      const isUpi = Boolean(targetCode && targetCode.type === 'upi');
      let requestPayload;
      if (isUpi) {
        const upiId = manualUpiId ? manualUpiId.value.trim() : '';
        const upiName = manualUpiName ? manualUpiName.value.trim() : '';
        if (!UPI_ID_REGEX.test(upiId)) {
          showGlobalAlert('Please enter a valid UPI ID (e.g. name@bank).', true);
          return;
        }
        requestPayload = { identifier: identifier, upiId: upiId, upiName: upiName };
      } else {
        const destination = manualDestination ? manualDestination.value.trim() : '';
        if (!destination) return;
        requestPayload = { identifier: identifier, destination: destination };
      }

      manualSetBtn.disabled = true;
      manualSetBtn.textContent = 'Saving...';
      try {
        const data = await apiFetch('/admin/api/codes/set-by-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        });

        if (data && data.code) {
          allCodes = allCodes.map(function (c) {
            return c.id === data.code.id ? data.code : c;
          });
          updateStats();
          renderCodes();
          manualIdentifier.value = '';
          if (manualDestination) manualDestination.value = '';
          if (manualUpiId) manualUpiId.value = '';
          if (manualUpiName) manualUpiName.value = '';
          syncManualSetUi();
          const warnText =
            Array.isArray(data.warnings) && data.warnings.length > 0
              ? ' Note: ' + data.warnings.join(' ')
              : '';
          showGlobalAlert(
            'Saved link for ' + formatNumberLabel(data.code.number) + ' and locked.' + warnText,
            false
          );
          showTagLinkSuccess(data.code);
        }
      } catch (err) {
        if (err.status === 409 && err.data && err.data.locked && err.data.code) {
          const lockedCode = err.data.code;
          const numLabel = formatNumberLabel(lockedCode.number);
          const pendingPayload = isUpi
            ? { upiId: requestPayload.upiId, upiName: requestPayload.upiName }
            : { destination: requestPayload.destination };
          openPasswordModal({
            type: 'unlock-and-set',
            id: lockedCode.id,
            pendingPayload: pendingPayload,
            title: 'Unlock ' + numLabel + ' to Update Link',
            description:
              numLabel +
              ' is locked. Re-enter your admin password to unlock, update its link, and re-lock.',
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

  document.querySelectorAll('[data-type-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('[data-type-filter]').forEach(function (b) {
        b.classList.remove('active');
      });
      btn.classList.add('active');
      currentTypeFilter = btn.getAttribute('data-type-filter') || 'all';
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

  if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', function () {
      const filtered = getFilteredCodes();
      const csvCell = function (val) {
        const s = String(val ?? '');
        return '"' + s.replace(/"/g, '""') + '"';
      };
      const lines = [
        ['Number', 'Name', 'Type', 'UPI ID', 'Status', 'Destination', 'Locked', 'Scans', 'Created'].join(','),
      ];
      filtered.forEach(function (c) {
        lines.push(
          [
            csvCell(formatNumberLabel(c.number)),
            csvCell(c.name || ''),
            csvCell(getCodeTypeLabel(c)),
            csvCell(c.upi_id || ''),
            csvCell(c.destination ? 'Active' : 'Blank'),
            csvCell(c.destination || ''),
            csvCell(c.locked ? 'Yes' : 'No'),
            csvCell(c.scan_count || 0),
            csvCell(c.created_at || ''),
          ].join(',')
        );
      });
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'qr-codes.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });
  }

  if (deleteSelectedBtn) {
    deleteSelectedBtn.addEventListener('click', function () {
      if (selectedIds.size === 0) return;
      openPasswordModal({
        type: 'delete-selected',
        ids: Array.from(selectedIds),
        title: 'Delete ' + selectedIds.size + ' selected QR code(s)?',
        description: 'Re-enter your admin password to permanently delete the selected QR codes.',
        warningText: DELETE_WARNING,
        confirmText: 'Delete Selected',
        danger: true,
      });
    });
  }

  if (deleteAllBtn) {
    deleteAllBtn.addEventListener('click', function () {
      if (allCodes.length === 0) return;
      openPasswordModal({
        type: 'delete-all',
        title: 'Delete ALL QR codes?',
        description: 'This will permanently erase every QR code record in the database.',
        warningText: DELETE_WARNING,
        requireConfirmText: 'DELETE ALL',
        confirmText: 'Delete All Permanently',
        danger: true,
      });
    });
  }

  codesContainer.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'selectAllCheckbox') {
      const checked = e.target.checked;
      getFilteredCodes().forEach(function (c) {
        if (checked) {
          selectedIds.add(c.id);
        } else {
          selectedIds.delete(c.id);
        }
      });
      renderCodes();
      return;
    }

    const pickerToggle = e.target.closest('.picker-toggle-input');
    if (pickerToggle) {
      const id = pickerToggle.getAttribute('data-id');
      const nextPicker = Boolean(pickerToggle.checked);
      pickerToggle.disabled = true;
      apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/picker', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ picker: nextPicker }),
      })
        .then(function (data) {
          if (data && data.code) {
            allCodes = allCodes.map(function (c) {
              return c.id === id ? data.code : c;
            });
            renderCodes();
          }
          showGlobalAlert(
            nextPicker
              ? 'UPI app picker enabled.'
              : 'UPI app picker disabled (instant redirect).',
            false
          );
        })
        .catch(function (err) {
          pickerToggle.checked = !nextPicker;
          pickerToggle.disabled = false;
          showGlobalAlert(err.message || 'Unable to update picker setting.', true);
        });
      return;
    }

    const cb = e.target.closest('.code-select-checkbox');
    if (cb) {
      const id = cb.getAttribute('data-id');
      if (cb.checked) {
        selectedIds.add(id);
      } else {
        selectedIds.delete(id);
      }
      syncSelectionUi();
      const selectAll = document.getElementById('selectAllCheckbox');
      if (selectAll) {
        const filtered = getFilteredCodes();
        selectAll.checked =
          filtered.length > 0 &&
          filtered.every(function (c) {
            return selectedIds.has(c.id);
          });
      }
    }
  });

  codesContainer.addEventListener('submit', async function (e) {
    const form = e.target.closest('form[data-action]');
    if (!form) return;
    e.preventDefault();

    const action = form.getAttribute('data-action');
    const id = form.getAttribute('data-id');

    try {
      let data;
      if (action === 'save-name') {
        const nameInput = form.querySelector('input[name="name"]');
        const nameVal = nameInput ? nameInput.value.trim() : '';
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/name', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: nameVal }),
        });
        showGlobalAlert('Name saved.', false);
      } else if (action === 'set-link') {
        const input = form.querySelector('input[name="destination"]');
        const destination = input ? input.value.trim() : '';
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination: destination }),
        });
        const warnSuffix =
          Array.isArray(data.warnings) && data.warnings.length > 0
            ? ' Note: ' + data.warnings.join(' ')
            : '';
        showGlobalAlert('Link saved and code locked.' + warnSuffix, false);
      } else if (action === 'set-upi-link') {
        const upiIdInput = form.querySelector('input[name="upiId"]');
        const upiNameInput = form.querySelector('input[name="upiName"]');
        const upiId = upiIdInput ? upiIdInput.value.trim() : '';
        const upiName = upiNameInput ? upiNameInput.value.trim() : '';
        if (!UPI_ID_REGEX.test(upiId)) {
          showGlobalAlert('Please enter a valid UPI ID (e.g. name@bank).', true);
          return;
        }
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ upiId: upiId, upiName: upiName }),
        });
        showGlobalAlert('UPI ID saved and code locked.', false);
      } else if (action === 'save-unlocked') {
        const input = form.querySelector('input[name="destination"]');
        const destination = input ? input.value.trim() : '';
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destination: destination }),
        });
        const warnSuffix2 =
          Array.isArray(data.warnings) && data.warnings.length > 0
            ? ' Note: ' + data.warnings.join(' ')
            : '';
        showGlobalAlert('Destination updated and code re-locked.' + warnSuffix2, false);
      } else if (action === 'save-unlocked-upi') {
        const upiIdInput = form.querySelector('input[name="upiId"]');
        const upiNameInput = form.querySelector('input[name="upiName"]');
        const upiId = upiIdInput ? upiIdInput.value.trim() : '';
        const upiName = upiNameInput ? upiNameInput.value.trim() : '';
        if (!UPI_ID_REGEX.test(upiId)) {
          showGlobalAlert('Please enter a valid UPI ID (e.g. name@bank).', true);
          return;
        }
        data = await apiFetch('/admin/api/codes/' + encodeURIComponent(id) + '/destination', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ upiId: upiId, upiName: upiName }),
        });
        showGlobalAlert('UPI ID updated and code re-locked.', false);
      }

      if (data && data.code) {
        allCodes = allCodes.map(function (c) {
          return c.id === id ? data.code : c;
        });
        updateStats();
        renderCodes();
        if (action !== 'save-name') {
          showTagLinkSuccess(data.code);
        }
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

    if (action === 'copy-dest') {
      const text = code.type === 'upi' ? code.upi_id || '' : code.destination || '';
      copyToClipboard(text, btn);
      return;
    }

    if (action === 'copy-tag-link') {
      const tagUrl = code.qrUrl || window.location.origin + '/q/' + encodeURIComponent(code.id);
      copyToClipboard(tagUrl, btn);
      showGlobalAlert('Copied', false);
      return;
    }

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
        description: 'This permanently deletes ' + numLabel + '. Re-enter your admin password to confirm.',
        warningText: DELETE_WARNING,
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

    if (
      pendingModalAction.requireConfirmText &&
      modalConfirmTextInput.value.trim() !== pendingModalAction.requireConfirmText
    ) {
      modalAlert.textContent = 'Please type ' + pendingModalAction.requireConfirmText + ' to confirm.';
      modalAlert.className = 'alert alert-error mt-3';
      return;
    }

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
            body: JSON.stringify(pendingModalAction.pendingPayload),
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
        if (manualUpiId) manualUpiId.value = '';
        if (manualUpiName) manualUpiName.value = '';
        syncManualSetUi();
        if (updatedData && updatedData.code) {
          showTagLinkSuccess(updatedData.code);
        }
        showGlobalAlert('Link updated and code re-locked.', false);
      } else if (pendingModalAction.type === 'delete') {
        await apiFetch('/admin/api/codes/' + encodeURIComponent(id), {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: password }),
        });
        selectedIds.delete(id);
        allCodes = allCodes.filter(function (c) {
          return c.id !== id;
        });
        closePasswordModal();
        updateStats();
        renderCodes();
        showGlobalAlert('QR code deleted.', false);
      } else if (pendingModalAction.type === 'delete-selected') {
        const targetIds = pendingModalAction.ids || [];
        const data = await apiFetch('/admin/api/codes/delete-selected', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: targetIds, password: password }),
        });
        const deletedSet = new Set(targetIds);
        targetIds.forEach(function (did) {
          selectedIds.delete(did);
        });
        allCodes = allCodes.filter(function (c) {
          return !deletedSet.has(c.id);
        });
        closePasswordModal();
        updateStats();
        renderCodes();
        showGlobalAlert('Deleted ' + (data.deletedCount || targetIds.length) + ' selected QR code(s).', false);
      } else if (pendingModalAction.type === 'delete-all') {
        const data = await apiFetch('/admin/api/codes', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password: password,
            confirmText: modalConfirmTextInput.value.trim(),
          }),
        });
        selectedIds.clear();
        allCodes = [];
        closePasswordModal();
        updateStats();
        renderCodes();
        showGlobalAlert('Deleted all (' + (data.deletedCount || 0) + ') QR code(s).', false);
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
