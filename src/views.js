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
      <div id="tagLinkBox" class="card-sub stack-sm">
        <label for="tagLinkInput" class="text-xs font-bold">Link for NFC tag / QR</label>
        <div class="tag-link-row">
          <input id="tagLinkInput" type="text" readonly class="input mono text-xs" value="" />
          <button type="button" id="copyTagLinkBtn" class="btn btn-secondary btn-sm">Copy</button>
          <button type="button" id="shareTagLinkBtn" class="btn btn-secondary btn-sm hidden">Share</button>
        </div>
        <p class="text-xs text-muted">Write this as a URL/URI record on the NFC tag.</p>
      </div>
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

function renderPickerTile(app) {
  const iconHtml = app.logoUrl
    ? `<img class="app-logo-img" src="${escapeHtml(app.logoUrl)}" alt="" loading="lazy" width="60" height="60" /><span class="app-logo-fallback app-grad-${escapeHtml(app.slug)} hidden" aria-hidden="true">${escapeHtml(app.short)}</span>`
    : `<span class="app-logo-fallback app-grad-${escapeHtml(app.slug)}" aria-hidden="true">${escapeHtml(app.short)}</span>`;

  return `
      <button type="button" class="app-tile" data-link="${escapeHtml(app.url)}">
        <span class="app-icon-wrap">${iconHtml}</span>
        <span class="app-name">${escapeHtml(app.label)}</span>
      </button>`;
}

function renderUpiPickerPage({ upiId, upiName, apps, nonce, isPreview = false }) {
  const safeNonce = escapeHtml(nonce);
  const titleText = upiName ? `Pay ${upiName}` : 'Pay with';
  const primaryApps = apps.slice(0, 9);
  const extraApps = apps.slice(9);
  const primaryHtml = primaryApps.map(renderPickerTile).join('');
  const extraHtml = extraApps.map(renderPickerTile).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(titleText)}</title>
<style nonce="${safeNonce}">
:root{color-scheme:light dark;--bg1:#f5f5f7;--bg2:#e8ecf4;--text:#1d1d1f;--muted:#6e6e73;--card:rgba(255,255,255,.55);--card-border:rgba(255,255,255,.7);--shadow:0 20px 60px rgba(0,0,0,.08);--pill-bg:rgba(255,255,255,.7);--pill-border:rgba(0,0,0,.06);--tile-bg:rgba(255,255,255,.6);--tile-border:rgba(255,255,255,.85);--tile-outline:rgba(0,0,0,.05);--more-bg:rgba(255,255,255,.5);--orb1:rgba(125,211,252,.45);--orb2:rgba(196,181,253,.45);--chip-bg:rgba(15,23,42,.08);--chip-text:#475569}
@media(prefers-color-scheme:dark){:root{--bg1:#0b0d14;--bg2:#151926;--text:#f5f5f7;--muted:#a1a1aa;--card:rgba(28,30,42,.62);--card-border:rgba(255,255,255,.14);--shadow:0 20px 60px rgba(0,0,0,.45);--pill-bg:rgba(255,255,255,.08);--pill-border:rgba(255,255,255,.1);--tile-bg:rgba(255,255,255,.08);--tile-border:rgba(255,255,255,.14);--tile-outline:rgba(255,255,255,.08);--more-bg:rgba(255,255,255,.1);--orb1:rgba(56,189,248,.22);--orb2:rgba(167,139,250,.22);--chip-bg:rgba(255,255,255,.12);--chip-text:#d4d4d8}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;min-height:100%;font-family:-apple-system,"SF Pro Display",Inter,system-ui,sans-serif;color:var(--text);background:linear-gradient(155deg,var(--bg1) 0%,var(--bg2) 100%);-webkit-tap-highlight-color:transparent;overflow-x:hidden}
body{position:relative;display:flex;align-items:center;justify-content:center;padding:20px 14px}
.bg-orb{position:fixed;border-radius:999px;filter:blur(72px);pointer-events:none;z-index:0}
.bg-orb-tl{width:280px;height:280px;top:-80px;left:-80px;background:var(--orb1)}
.bg-orb-br{width:300px;height:300px;bottom:-90px;right:-90px;background:var(--orb2)}
.picker-card{position:relative;z-index:1;width:100%;max-width:420px;padding:26px 18px 22px;border-radius:28px;background:var(--card);-webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);border:1px solid var(--card-border);box-shadow:var(--shadow)}
.preview-chip{position:absolute;top:14px;right:16px;padding:3px 9px;border-radius:999px;background:var(--chip-bg);color:var(--chip-text);font-size:11px;font-weight:600;letter-spacing:.02em}
.picker-header{text-align:center;margin:0 0 20px;padding:0 8px}
.picker-title{margin:0 0 6px;font-size:22px;line-height:1.2;font-weight:600;letter-spacing:-.02em}
.payee-name{margin:0 0 8px;font-size:15px;font-weight:500;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.upi-pill{display:inline-block;max-width:100%;padding:5px 12px;border-radius:999px;background:var(--pill-bg);border:1px solid var(--pill-border);color:var(--muted);font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:middle}
.apps-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.apps-grid-more{margin-top:10px}
.apps-grid-more.hidden,.hidden{display:none}
.app-tile{appearance:none;width:100%;min-height:88px;padding:10px 6px 9px;border-radius:20px;background:var(--tile-bg);border:1px solid var(--tile-border);box-shadow:0 1px 2px var(--tile-outline);color:var(--text);font:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;cursor:pointer;transition:transform .14s cubic-bezier(.22,1,.36,1),background .15s ease}
.app-tile:active{transform:scale(.96)}
.app-icon-wrap{width:60px;height:60px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:16px;overflow:hidden}
.app-logo-img{display:block;width:60px;height:60px;border-radius:16px;object-fit:contain;background:#fff}
.app-logo-fallback{width:60px;height:60px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff;box-shadow:inset 0 1px 1px rgba(255,255,255,.35)}
.app-grad-google-pay{background:linear-gradient(135deg,#4285f4,#34a853)}
.app-grad-phonepe{background:linear-gradient(135deg,#6739b7,#9c4dcc)}
.app-grad-paytm{background:linear-gradient(135deg,#00baf2,#002970)}
.app-grad-bhim{background:linear-gradient(135deg,#ff7722,#138808)}
.app-grad-cred{background:linear-gradient(135deg,#27272a,#09090b)}
.app-grad-amazon-pay{background:linear-gradient(135deg,#f59e0b,#d97706)}
.app-grad-whatsapp{background:linear-gradient(135deg,#25d366,#128c7e)}
.app-grad-super-money{background:linear-gradient(135deg,#6366f1,#4338ca)}
.app-grad-navi{background:linear-gradient(135deg,#7c3aed,#4f46e5)}
.app-grad-mobikwik{background:linear-gradient(135deg,#0284c7,#0369a1)}
.app-grad-freecharge{background:linear-gradient(135deg,#fb923c,#ea580c)}
.app-grad-slice{background:linear-gradient(135deg,#a855f7,#7e22ce)}
.app-grad-jupiter{background:linear-gradient(135deg,#f97316,#e11d48)}
.app-grad-fi-money{background:linear-gradient(135deg,#10b981,#047857)}
.app-grad-other{background:linear-gradient(135deg,#64748b,#334155)}
.app-name{font-size:12px;line-height:1.2;font-weight:500;text-align:center;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.more-apps-btn{appearance:none;width:100%;margin-top:12px;padding:10px 14px;border-radius:14px;background:var(--more-bg);border:1px solid var(--tile-border);color:var(--text);font:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:transform .12s ease}
.more-apps-btn:active{transform:scale(.98)}
.picker-note{margin:14px 0 0;text-align:center;font-size:12px;color:var(--muted)}
</style>
<script nonce="${safeNonce}">
document.addEventListener("click",function(e){
  var b=e.target.closest("[data-link]");
  if(b){location.href=b.getAttribute("data-link");return;}
  var m=e.target.closest("#moreAppsBtn");
  if(m){
    var panel=document.getElementById("moreAppsPanel");
    if(!panel)return;
    var open=panel.classList.toggle("hidden");
    m.setAttribute("aria-expanded",String(!open));
    m.textContent=open?"More apps":"Less apps";
  }
});
document.addEventListener("error",function(e){
  var img=e.target;
  if(img&&img.classList&&img.classList.contains("app-logo-img")){
    img.classList.add("hidden");
    var fb=img.nextElementSibling;
    if(fb)fb.classList.remove("hidden");
  }
},true);
</script>
</head>
<body>
<span class="bg-orb bg-orb-tl" aria-hidden="true"></span>
<span class="bg-orb bg-orb-br" aria-hidden="true"></span>
<main class="picker-card">
  ${isPreview ? '<span class="preview-chip">Preview</span>' : ''}
  <header class="picker-header">
    <h1 class="picker-title">Pay with</h1>
    ${upiName ? `<p class="payee-name">${escapeHtml(upiName)}</p>` : ''}
    <p class="upi-pill">${escapeHtml(upiId)}</p>
  </header>
  <div class="apps-grid">${primaryHtml}
  </div>
  ${
    extraApps.length > 0
      ? `<div id="moreAppsPanel" class="apps-grid apps-grid-more hidden">${extraHtml}
  </div>
  <button type="button" id="moreAppsBtn" class="more-apps-btn" aria-expanded="false">More apps</button>`
      : ''
  }
  <p class="picker-note">Can't find your app? Tap Other UPI apps.</p>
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
