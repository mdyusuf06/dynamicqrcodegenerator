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
  <main class="card card-narrow" id="activationCard" data-code-id="${escapeHtml(code.id)}" data-code-number="${escapeHtml(numLabel)}">
    <div class="activation-header">
      <span class="badge badge-blank">Blank QR Code</span>
      <h1 class="code-number-lg">${escapeHtml(numLabel)}</h1>
    </div>

    <div id="activationAlert" class="alert hidden" role="alert"></div>

    <form id="activationForm" class="stack-md">
      <div class="field">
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
      </div>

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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="referrer" content="no-referrer" />
  <title>Opening App…</title>
  <link rel="stylesheet" href="/css/styles.css" />
  <script nonce="${escapeHtml(nonce)}">window.location.replace(${safeJsonLink});</script>
</head>
<body class="page-center">
  <main class="card card-narrow text-center stack-md">
    <div class="icon-badge neutral" aria-hidden="true">QR</div>
    <h1 class="heading-md">Opening App…</h1>
    <p class="text-muted text-sm">If your app does not open automatically, tap the button below.</p>
    <a href="${escapeHtml(destination)}" rel="noopener noreferrer" class="btn btn-primary btn-full btn-lg">
      Open app
    </a>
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
};
