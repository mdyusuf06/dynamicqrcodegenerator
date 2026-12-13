const { escapeHtml, formatCodeNumber } = require('./utils/qr');

function renderNeutralMessagePage({ title, heading, message }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/css/styles.css" />
  <script src="/js/theme.js" defer></script>
</head>
<body class="page-center">
  <main class="card card-narrow text-center">
    <div class="icon-badge neutral" aria-hidden="true">QR</div>
    <h1 class="heading-md">${escapeHtml(heading)}</h1>
    <p class="text-muted">${escapeHtml(message)}</p>
  </main>
</body>
</html>`;
}

function renderLoginPage({ csrfToken, error = '', next = '/admin' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="csrf-token" content="${escapeHtml(csrfToken)}" />
  <title>Admin Login — Dynamic QR Manager</title>
  <link rel="stylesheet" href="/css/styles.css" />
  <script src="/js/theme.js" defer></script>
  <script src="/js/login.js" defer></script>
</head>
<body class="page-center">
  <div class="top-corner-actions">
    <button type="button" id="themeToggleBtn" class="btn btn-secondary btn-sm" aria-label="Toggle theme">
      Theme
    </button>
  </div>
  <main class="card card-narrow">
    <div class="brand-header">
      <div class="brand-mark">QR</div>
      <div>
        <h1 class="heading-md">Admin Login</h1>
        <p class="text-muted text-sm">Enter your administrator password to continue.</p>
      </div>
    </div>

    ${error ? `<div class="alert alert-error" role="alert">${escapeHtml(error)}</div>` : ''}

    <form id="loginForm" method="POST" action="/login" class="stack-md">
      <input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="next" value="${escapeHtml(next)}" />
      <div class="field">
        <label for="passwordInput" class="label">Password</label>
        <input
          id="passwordInput"
          name="password"
          type="password"
          class="input"
          autocomplete="current-password"
          placeholder="Enter admin password"
          required
          autofocus
        />
      </div>
      <button type="submit" class="btn btn-primary btn-full">Sign In</button>
    </form>
  </main>
</body>
</html>`;
}

function renderAdminActivationPage({ code, csrfToken }) {
  const numLabel = formatCodeNumber(code.number);
  const isUpi = code.type === 'upi';

  const formFieldsHtml = isUpi
    ? `<div class="field">
        <label for="upiIdInput" class="label">UPI ID</label>
        <input
          id="upiIdInput"
          name="upiId"
          type="text"
          inputmode="email"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          class="input mono"
          placeholder="name@bank"
          required
          autofocus
        />
        <span class="help-text">Enter a valid UPI ID (e.g. name@bank). Once saved, this code becomes locked.</span>
      </div>
      <div class="field">
        <label for="upiNameInput" class="label">Payee Name (optional)</label>
        <input
          id="upiNameInput"
          name="upiName"
          type="text"
          maxlength="100"
          class="input"
          placeholder="Optional payee name"
        />
      </div>`
    : `<div class="field">
        <label for="destinationInput" class="label">Destination Link</label>
        <input
          id="destinationInput"
          name="destination"
          type="text"
          inputmode="url"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          class="input mono"
          placeholder="https://… or upi://pay?…"
          required
          autofocus
        />
        <span class="help-text">Any link, e.g. https://… or upi://pay?…. Once saved, this code becomes locked.</span>
      </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="csrf-token" content="${escapeHtml(csrfToken)}" />
  <title>Activate ${escapeHtml(numLabel)} — Dynamic QR Manager</title>
  <link rel="stylesheet" href="/css/styles.css" />
  <script src="/js/theme.js" defer></script>
  <script src="/js/activate.js" defer></script>
</head>
<body class="page-center">
  <div class="top-corner-actions">
    <button type="button" id="themeToggleBtn" class="btn btn-secondary btn-sm" aria-label="Toggle theme">
      Theme
    </button>
  </div>
  <main class="card card-narrow" id="activationCard" data-code-id="${escapeHtml(code.id)}" data-code-number="${escapeHtml(numLabel)}" data-code-type="${escapeHtml(code.type || 'normal')}">
    <div class="activation-header">
      <span class="badge ${isUpi ? 'badge-upi' : 'badge-blank'}">${isUpi ? 'Blank UPI QR' : 'Blank QR Code'}</span>
      <h1 class="code-number-lg">${escapeHtml(numLabel)}</h1>
    </div>

    <div id="activationAlert" class="alert hidden" role="alert"></div>

    <form id="activationForm" class="stack-md">
      ${formFieldsHtml}

      <div class="btn-row">
        <button type="button" id="cancelBtn" class="btn btn-secondary">Cancel</button>
        <button type="submit" id="saveBtn" class="btn btn-primary">Save</button>
      </div>
    </form>

    <div id="activationDone" class="stack-md hidden">
      <div class="alert alert-success">
        <strong>Saved &amp; Locked!</strong> ${escapeHtml(numLabel)} now redirects scans to:
        <div id="savedDestinationText" class="mono text-xs break-all mt-1"></div>
      </div>
      <div id="activationWarning" class="alert alert-warning hidden" role="note"></div>
      <div id="directUpiBox" class="card-sub stack-sm hidden">
        <div class="text-xs font-bold">Download direct UPI QR</div>
        <div class="btn-row-start">
          <a id="directUpiPngLink" href="#" download="" class="btn btn-secondary btn-sm">PNG</a>
          <a id="directUpiSvgLink" href="#" download="" class="btn btn-secondary btn-sm">SVG</a>
        </div>
        <p class="text-xs text-muted">
          This QR holds the UPI link directly. It works in UPI apps, but changing the link in the dashboard will NOT update it. Don't print it if you may change the link.
        </p>
      </div>
      <div class="btn-row">
        <a id="testRedirectLink" href="#" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
          Test Redirect
        </a>
        <a href="/admin" class="btn btn-secondary">Dashboard</a>
      </div>
    </div>

    <div id="activationCancelled" class="stack-md hidden">
      <p class="text-muted text-center">Activation cancelled. No changes were saved.</p>
      <div class="btn-row">
        <button type="button" id="reopenFormBtn" class="btn btn-primary">Enter Link</button>
        <a href="/admin" class="btn btn-secondary">Dashboard</a>
      </div>
    </div>
  </main>
</body>
</html>`;
}

function renderPrintableSheet({ items, filterLabel }) {
  const tilesHtml = items
    .map(({ svg }) => {
      return `
      <div class="print-tile">
        <div class="print-qr">${svg}</div>
      </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Printable QR Sheet (${escapeHtml(filterLabel)})</title>
  <link rel="stylesheet" href="/css/styles.css" />
  <script src="/js/print.js" defer></script>
</head>
<body class="print-body">
  <header class="print-toolbar no-print">
    <div>
      <h1 class="heading-sm">Printable QR Sheet</h1>
      <p class="text-muted text-xs">${items.length} QR code(s) &middot; Filter: ${escapeHtml(filterLabel)}</p>
    </div>
    <div class="btn-row">
      <a href="/admin" class="btn btn-secondary btn-sm">Back to Dashboard</a>
      <button type="button" id="printNowBtn" class="btn btn-primary btn-sm">Print / Save as PDF</button>
    </div>
  </header>

  ${
    items.length === 0
      ? '<div class="card card-narrow text-center mt-8"><p class="text-muted">No QR codes match this filter.</p></div>'
      : `<section class="print-grid">${tilesHtml}</section>`
  }
</body>
</html>`;
}

function renderAppRedirectPage({ destination, nonce }) {
  const safeJsonLink = JSON.stringify(destination)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\//g, '\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const safeNonce = escapeHtml(nonce);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title></title>
<style nonce="${safeNonce}">
html,body{margin:0;height:100%;background:#fff;font-family:system-ui,-apple-system,sans-serif}
@media(prefers-color-scheme:dark){html,body{background:#0b1120}}
body{display:flex;align-items:center;justify-content:center}
.open-btn{opacity:0;visibility:hidden;pointer-events:none;padding:14px 24px;border-radius:12px;background:#2563eb;color:#fff;font-weight:600;font-size:16px;text-decoration:none;animation:r 0s linear 2s forwards}
.was-hidden .open-btn{animation:none;opacity:0;visibility:hidden;pointer-events:none}
@keyframes r{to{opacity:1;visibility:visible;pointer-events:auto}}
</style>
<script nonce="${safeNonce}">location.replace(${safeJsonLink});document.addEventListener("visibilitychange",function(){if(document.hidden)document.documentElement.classList.add("was-hidden")});</script>
</head>
<body>
<a class="open-btn" href="${escapeHtml(destination)}" rel="noopener noreferrer">Open payment app</a>
</body>
</html>`;
}

function renderUpiPickerPage({ upiId, upiName, apps, nonce, isPreview = false }) {
  const safeNonce = escapeHtml(nonce);
  const titleText = upiName ? `Pay ${upiName}` : 'Pay with';
  const buttonsHtml = apps
    .map(
      (app) => `
      <button type="button" class="app-btn${app.id === 'other' ? ' app-btn-other' : ''}" data-link="${escapeHtml(app.url)}">
        <span class="app-badge app-badge-${escapeHtml(app.id)}" aria-hidden="true">${escapeHtml(app.short)}</span>
        <span class="app-label">${escapeHtml(app.label)}</span>
      </button>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(titleText)}</title>
<style nonce="${safeNonce}">
:root{color-scheme:light dark;--bg:#f8fafc;--card:#ffffff;--text:#0f172a;--muted:#64748b;--border:#e2e8f0;--btn-bg:#ffffff;--btn-hover:#f1f5f9;--pill:#eff6ff;--pill-text:#1d4ed8}
@media(prefers-color-scheme:dark){:root{--bg:#0b1120;--card:#111827;--text:#f8fafc;--muted:#94a3b8;--border:#1e293b;--btn-bg:#1e293b;--btn-hover:#334155;--pill:#172554;--pill-text:#93c5fd}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;min-height:100%;background:var(--bg);color:var(--text);font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
body{display:flex;align-items:center;justify-content:center;padding:16px}
.picker-shell{width:100%;max-width:440px;background:var(--card);border:1px solid var(--border);border-radius:20px;padding:22px 18px;box-shadow:0 12px 32px rgba(15,23,42,.08)}
.picker-header{text-align:center;margin-bottom:18px}
.picker-title{margin:0 0 8px;font-size:1.35rem;font-weight:700;letter-spacing:-.02em}
.payee-name{margin:0 0 4px;font-size:1.05rem;font-weight:600;color:var(--text)}
.upi-chip{display:inline-block;margin:2px 0 0;padding:5px 12px;border-radius:999px;background:var(--pill);color:var(--pill-text);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.86rem;font-weight:600;word-break:break-all}
.preview-note{margin:0 0 12px;padding:8px 10px;border-radius:10px;background:var(--pill);color:var(--pill-text);font-size:.78rem;text-align:center;font-weight:600}
.apps-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.app-btn{appearance:none;width:100%;min-height:68px;padding:12px;border:1px solid var(--border);border-radius:14px;background:var(--btn-bg);color:var(--text);display:flex;align-items:center;gap:11px;font:inherit;font-size:.96rem;font-weight:600;text-align:left;cursor:pointer;transition:transform .08s ease,background .15s ease,border-color .15s ease}
.app-btn:active{transform:scale(.98);background:var(--btn-hover)}
.app-badge{width:38px;height:38px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;font-size:.95rem;font-weight:800;color:#fff;flex-shrink:0}
.app-badge-gpay{background:#1a73e8}
.app-badge-phonepe{background:#5f259f}
.app-badge-paytm{background:#00baf2}
.app-badge-bhim{background:#00796b}
.app-badge-cred{background:#1f2937}
.app-badge-amazonpay{background:#ea580c}
.app-badge-whatsapp{background:#16a34a}
.app-badge-other{background:#475569}
.app-label{line-height:1.2}
.picker-note{margin:16px 0 0;text-align:center;font-size:.8rem;color:var(--muted)}
@media(max-width:340px){.apps-grid{grid-template-columns:1fr}}
</style>
<script nonce="${safeNonce}">document.addEventListener("click",function(e){var b=e.target.closest("[data-link]");if(b){location.href=b.getAttribute("data-link");}});</script>
</head>
<body>
<main class="picker-shell">
  ${isPreview ? '<p class="preview-note">Admin Preview — tap a button on mobile to launch an app</p>' : ''}
  <header class="picker-header">
    <h1 class="picker-title">Pay with</h1>
    ${upiName ? `<p class="payee-name">${escapeHtml(upiName)}</p>` : ''}
    <p class="upi-chip">${escapeHtml(upiId)}</p>
  </header>
  <div class="apps-grid">${buttonsHtml}
  </div>
  <p class="picker-note">App not opening? Choose 'Other UPI apps'.</p>
</main>
</body>
</html>`;
}

module.exports = {
  renderNeutralMessagePage,
  renderLoginPage,
  renderAdminActivationPage,
  renderPrintableSheet,
  renderAppRedirectPage,
  renderUpiPickerPage,
};
