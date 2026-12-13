const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const sharp = require('sharp');

const { loadConfig } = require('../src/config');
const { createCodesRepo } = require('../src/db/codesRepo');
const {
  buildQrUrl,
  buildUpiLink,
  isValidUpiId,
  normalizeBaseUrl,
  sanitizeNextPath,
  stripUpiAid,
  validateDestinationUrl,
} = require('../src/utils/qr');
const appModule = require('../src/app');
const createApp = appModule.createApp;

/**
 * In-memory Supabase client stub that faithfully mirrors Postgres + PostgREST
 * behavior for `public.codes` and `increment_scan` RPC so `createCodesRepo`
 * and all Express routes can be verified end-to-end without live credentials.
 */
function createMockSupabase() {
  let seq = 0;
  const rows = [];

  function clone(row) {
    return row ? { ...row } : null;
  }

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.op = null;
      this.payload = null;
      this.filters = [];
      this.orderBy = null;
      this.wantsSingle = false;
      this.wantsSelect = false;
    }

    select() {
      if (!this.op) this.op = 'select';
      this.wantsSelect = true;
      return this;
    }

    insert(items) {
      this.op = 'insert';
      this.payload = Array.isArray(items) ? items : [items];
      return this;
    }

    update(patch) {
      this.op = 'update';
      this.payload = patch;
      return this;
    }

    delete() {
      this.op = 'delete';
      return this;
    }

    eq(col, val) {
      this.filters.push((r) => r[col] === val);
      return this;
    }

    neq(col, val) {
      this.filters.push((r) => r[col] !== val);
      return this;
    }

    in(col, vals) {
      const set = new Set(vals);
      this.filters.push((r) => set.has(r[col]));
      return this;
    }

    is(col, val) {
      this.filters.push((r) => r[col] === val);
      return this;
    }

    order(col, { ascending = true } = {}) {
      this.orderBy = { col, ascending };
      return this;
    }

    maybeSingle() {
      this.wantsSingle = true;
      return this.execute();
    }

    then(resolve, reject) {
      return this.execute().then(resolve, reject);
    }

    async execute() {
      if (this.table !== 'codes') {
        return { data: null, error: { message: 'Unknown table' } };
      }

      if (this.op === 'insert') {
        const inserted = [];
        for (const item of this.payload) {
          if (rows.some((r) => r.id === item.id)) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          seq += 1;
          const now = new Date().toISOString();
          const record = {
            id: item.id,
            number: seq,
            name: item.name ?? null,
            upi_id: item.upi_id ?? null,
            upi_name: item.upi_name ?? null,
            picker: item.picker !== undefined ? Boolean(item.picker) : true,
            type: item.type || 'normal',
            direct: Boolean(item.direct),
            destination: item.destination ?? null,
            locked: Boolean(item.locked),
            scan_count: Number(item.scan_count ?? 0),
            created_at: now,
            updated_at: now,
          };
          rows.push(record);
          inserted.push(clone(record));
        }
        return { data: this.wantsSingle ? inserted[0] || null : inserted, error: null };
      }

      const matches = rows.filter((r) => this.filters.every((fn) => fn(r)));

      if (this.op === 'select') {
        const result = matches.map(clone);
        if (this.orderBy) {
          const { col, ascending } = this.orderBy;
          result.sort((a, b) => (ascending ? a[col] - b[col] : b[col] - a[col]));
        }
        return { data: this.wantsSingle ? result[0] || null : result, error: null };
      }

      if (this.op === 'update') {
        const updated = [];
        for (const row of matches) {
          Object.assign(row, this.payload, { updated_at: new Date().toISOString() });
          updated.push(clone(row));
        }
        return { data: this.wantsSingle ? updated[0] || null : updated, error: null };
      }

      if (this.op === 'delete') {
        const deleted = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          if (matches.includes(rows[i])) {
            deleted.push(clone(rows[i]));
            rows.splice(i, 1);
          }
        }
        return { data: this.wantsSingle ? deleted[0] || null : deleted, error: null };
      }

      return { data: null, error: null };
    }
  }

  return {
    from(table) {
      return new QueryBuilder(table);
    },
    async rpc(fnName, args) {
      if (fnName === 'increment_scan') {
        const target = rows.find((r) => r.id === args.code_id);
        if (!target) return { data: null, error: null };
        target.scan_count += 1;
        return { data: target.scan_count, error: null };
      }
      return { data: null, error: { message: 'Unknown RPC' } };
    },
  };
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  capture(res) {
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const val = pair.slice(eqIdx + 1).trim();
        this.cookies.set(name, val);
      }
    }
  }

  header() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function startTestServer(rateLimitOptions = {}) {
  const config = loadConfig({
    PORT: '0',
    NODE_ENV: 'test',
    BASE_URL: 'https://qr.example.com',
    ADMIN_PASSWORD: 'TestAdminPassword!99',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    SUPABASE_URL: 'https://fdpqmggzgbnmajllyvhe.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    COOKIE_SECURE: 'false',
  });

  const mockSupabase = createMockSupabase();
  const codesRepo = createCodesRepo(mockSupabase);
  const app = createApp({ config, codesRepo, rateLimitOptions });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return { server, baseUrl };
}

test('Full Dynamic QR Code Manager lifecycle (auth, CSRF, generate, scan, lock, unlock, redirect, delete)', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  const adminJar = new CookieJar();

  // 1. GET / redirects 302 to /admin; unauthenticated /admin redirects to /login; unknown routes return plain 404
  {
    const rootRes = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(rootRes.status, 302);
    assert.equal(rootRes.headers.get('location'), '/admin');

    const res = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/login');

    const unknownRes = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(unknownRes.status, 404);
    const unknownText = await unknownRes.text();
    assert.equal(unknownText, '404 Not Found');
    assert.ok(!unknownText.includes('Generate blank QR codes'));

    const apiRes = await fetch(`${baseUrl}/admin/api/codes`);
    assert.equal(apiRes.status, 401);
  }

  // 2. Fetch /login to get CSRF token & session cookie
  let loginCsrf = '';
  {
    const res = await fetch(`${baseUrl}/login`);
    assert.equal(res.status, 200);
    adminJar.capture(res);
    const html = await res.text();
    const match = html.match(/name="csrf-token" content="([^"]+)"/);
    assert.ok(match, 'Login page must include CSRF meta token');
    loginCsrf = match[1];
  }

  // 3. Reject missing CSRF on POST /login
  {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Cookie: adminJar.header(),
      },
      body: JSON.stringify({ password: 'TestAdminPassword!99' }),
    });
    assert.equal(res.status, 403);
  }

  // 4. Reject invalid password on POST /login
  {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': loginCsrf,
      },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    assert.equal(res.status, 401);
  }

  // 5. Login succeeds & verifies session cookie flags
  {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': loginCsrf,
      },
      body: JSON.stringify({ password: 'TestAdminPassword!99' }),
    });
    assert.equal(res.status, 200);
    const setCookies = res.headers.getSetCookie();
    assert.ok(
      setCookies.some(
        (c) =>
          c.toLowerCase().includes('httponly') &&
          c.toLowerCase().includes('samesite=strict')
      )
    );
    assert.ok(setCookies.some((c) => c.startsWith('qr_admin_sid.sig=')));
    adminJar.capture(res);
  }

  // 5b. Verify authenticated / and /admin render the dashboard HTML with Generate blank QR codes
  {
    const rootAuthed = await fetch(`${baseUrl}/`, {
      headers: { Cookie: adminJar.header() },
      redirect: 'manual',
    });
    assert.equal(rootAuthed.status, 302);
    assert.equal(rootAuthed.headers.get('location'), '/admin');

    const dashRes = await fetch(`${baseUrl}/admin`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(dashRes.status, 200);
    const dashHtml = await dashRes.text();
    assert.ok(dashHtml.includes('Generate blank QR codes'));
  }

  // 6. Get fresh CSRF token after session regeneration
  let csrfToken = '';
  {
    const res = await fetch(`${baseUrl}/admin/api/csrf`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    csrfToken = body.csrfToken;
    assert.ok(csrfToken.length >= 32);
  }

  // 7. Generate 3 blank QR codes in a single batch with optional name
  let codes = [];
  {
    const res = await fetch(`${baseUrl}/admin/api/codes/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ count: 3, name: 'Lobby Table' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    codes = body.codes;
    assert.equal(codes.length, 3);
    assert.equal(codes[0].number, 1);
    assert.equal(codes[0].name, 'Lobby Table');
    assert.equal(codes[1].name, 'Lobby Table');
    assert.equal(codes[1].number, 2);
    assert.equal(codes[2].number, 3);
    assert.match(codes[0].id, /^[A-Za-z0-9]{8}$/);
    assert.equal(codes[0].destination, null);
    assert.equal(codes[0].locked, false);
    assert.equal(codes[0].qrUrl, `https://qr.example.com/q/${codes[0].id}`);
  }

  const code1 = codes[0];
  const code2 = codes[1];
  const code3 = codes[2];

  // 8. Unauthenticated scan of blank QR code redirects to /login?next=/q/<id>; post-login redirects back to /q/<id>
  {
    const res = await fetch(`${baseUrl}/q/${code1.id}`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `/login?next=${encodeURIComponent(`/q/${code1.id}`)}`);

    const scanLoginJar = new CookieJar();
    const loginPageRes = await fetch(`${baseUrl}/login?next=${encodeURIComponent(`/q/${code1.id}`)}`);
    assert.equal(loginPageRes.status, 200);
    scanLoginJar.capture(loginPageRes);
    const loginPageHtml = await loginPageRes.text();
    const nextCsrf = loginPageHtml.match(/name="csrf-token" content="([^"]+)"/)[1];
    assert.ok(loginPageHtml.includes(`value="/q/${code1.id}"`));

    const loginPostRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: scanLoginJar.header(),
      },
      body: new URLSearchParams({
        _csrf: nextCsrf,
        next: `/q/${code1.id}`,
        password: 'TestAdminPassword!99',
      }).toString(),
      redirect: 'manual',
    });
    assert.equal(loginPostRes.status, 302);
    assert.equal(loginPostRes.headers.get('location'), `/q/${code1.id}`);
  }

  // 9. Admin scan of blank QR code shows set-link form with #001 (without showing raw random ID)
  {
    const res = await fetch(`${baseUrl}/q/${code1.id}`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('#001'));
    assert.ok(!html.includes(`ID: <strong>${code1.id}</strong>`));
    assert.ok(html.includes('Save'));
    assert.ok(html.includes('Cancel'));
  }

  // 10. Reject dangerous schemes (javascript:, data:, vbscript:, file:, blob:) with clear errors
  for (const badUrl of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://example.com/123',
    'not-a-valid-url',
  ]) {
    const res = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/destination`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ destination: badUrl }),
    });
    assert.equal(res.status, 400, `Should reject ${badUrl}`);
    const errBody = await res.json();
    assert.ok(errBody.error && errBody.error.length > 5);
  }

  // 11. Set initial link on blank code -> sets destination & locks it
  {
    const res = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/destination`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ destination: 'https://example.com/menu' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.code.destination, 'https://example.com/menu');
    assert.equal(body.code.locked, true);
  }

  // 12. Confirm permanence: editing while locked is rejected (409)
  {
    const res = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/destination`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ destination: 'https://example.com/hijack' }),
    });
    assert.equal(res.status, 409);
  }

  // 13. Public scan of configured QR code -> 302 redirect & increments scan_count
  {
    const scan1 = await fetch(`${baseUrl}/q/${code1.id}`, { redirect: 'manual' });
    assert.equal(scan1.status, 302);
    assert.equal(scan1.headers.get('location'), 'https://example.com/menu');

    const scan2 = await fetch(`${baseUrl}/q/${code1.id}`, { redirect: 'manual' });
    assert.equal(scan2.status, 302);

    const listRes = await fetch(`${baseUrl}/admin/api/codes`, {
      headers: { Cookie: adminJar.header() },
    });
    const listBody = await listRes.json();
    const updated1 = listBody.codes.find((c) => c.id === code1.id);
    assert.equal(updated1.scan_count, 2);
  }

  // 14. Unlock requires correct password, then PUT updates destination & relocks
  {
    const badUnlock = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badUnlock.status, 403);

    const goodUnlock = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ password: 'TestAdminPassword!99' }),
    });
    assert.equal(goodUnlock.status, 200);
    const unlockedBody = await goodUnlock.json();
    assert.equal(unlockedBody.code.locked, false);

    const editRes = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/destination`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ destination: 'https://example.com/updated' }),
    });
    assert.equal(editRes.status, 200);
    const editBody = await editRes.json();
    assert.equal(editBody.code.destination, 'https://example.com/updated');
    assert.equal(editBody.code.locked, true);

    const scan3 = await fetch(`${baseUrl}/q/${code1.id}`, { redirect: 'manual' });
    assert.equal(scan3.status, 302);
    assert.equal(scan3.headers.get('location'), 'https://example.com/updated');
  }

  // 15. Download high-res PNG (>=1000px), SVG (<text> #001 only), and Printable Sheet
  {
    const pngRes = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/qr.png`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    const pngBuf = Buffer.from(await pngRes.arrayBuffer());
    assert.deepEqual(pngBuf.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const meta = await sharp(pngBuf).metadata();
    assert.ok(meta.width >= 1000, `PNG width (${meta.width}) must be at least 1000px`);
    assert.equal(meta.width, 1200);
    assert.ok(meta.height > 1200 && meta.height < 1330, `PNG height (${meta.height}) should be tightly fitted`);
    // Verify label strip (~82%-92% down) contains dark rendered text pixels
    const labelTop = Math.floor(meta.height * 0.82);
    const labelH = Math.floor(meta.height * 0.1);
    const labelPixels = await sharp(pngBuf)
      .extract({ left: 0, top: labelTop, width: 1200, height: labelH })
      .raw()
      .toBuffer();
    assert.ok(labelPixels.some((b) => b < 100), 'PNG label strip must contain dark text pixels');
    // Verify bottom quiet-zone margin is white
    const bottomPad = await sharp(pngBuf)
      .extract({ left: 0, top: meta.height - 40, width: 1200, height: 40 })
      .raw()
      .toBuffer();
    assert.ok(bottomPad.every((b) => b >= 250), 'Bottom margin below label must be clean white');

    const svgRes = await fetch(`${baseUrl}/admin/api/codes/${code1.id}/qr.svg`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(svgRes.status, 200);
    const svgText = await svgRes.text();
    assert.ok(svgText.includes('<svg'));
    assert.ok(!svgText.includes('<text'), 'SVG label must be converted to vector <path>, not <text>');
    assert.ok(svgText.includes('fill="#111"'));
    assert.ok(!svgText.includes(code1.id), 'SVG must not display the random short ID');

    const printRes = await fetch(`${baseUrl}/admin/print`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(printRes.status, 200);
    const printHtml = await printRes.text();
    assert.ok(!printHtml.includes(code1.id), 'Printable sheet must not show the random short ID');
    assert.ok(printHtml.includes('<svg'));
    assert.ok(!printHtml.includes('<text'), 'Printable sheet QR SVGs must use vector <path> labels');
    assert.ok(printHtml.includes('fill="#111"'));
  }

  // 15b. Set link manually by number (2 or #002), reject non-numeric IDs, and enforce lock
  {
    const rejectRawId = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ identifier: code2.id, destination: 'https://example.com/two' }),
    });
    assert.equal(rejectRawId.status, 400);

    const setByNumRes = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ identifier: '#002', destination: 'https://example.com/two' }),
    });
    assert.equal(setByNumRes.status, 200);
    const setBody = await setByNumRes.json();
    assert.equal(setBody.code.id, code2.id);
    assert.equal(setBody.code.destination, 'https://example.com/two');
    assert.equal(setBody.code.locked, true);

    const lockedOverwrite = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ identifier: '2', destination: 'https://example.com/other' }),
    });
    assert.equal(lockedOverwrite.status, 409);
    const lockedBody = await lockedOverwrite.json();
    assert.equal(lockedBody.locked, true);
  }

  // 15c. Save UPI deep link (auto-append &cu=INR when missing, warn on aid=), minimal invisible redirect, direct UPI QR
  {
    // Verify missing cu= is normalized to &cu=INR while preserving everything else, and aid= triggers a warning without blocking
    const aidCheck = validateDestinationUrl('upi://pay?pa=merchant@bank&pn=Shop%20One&aid=uGICAgID');
    assert.equal(aidCheck.valid, true);
    assert.equal(aidCheck.value, 'upi://pay?pa=merchant@bank&pn=Shop%20One&aid=uGICAgID&cu=INR');
    assert.ok(aidCheck.warnings.some((w) => w.includes('aid=')));

    // Submit without cu= and verify backend appends &cu=INR automatically
    const upiInput = 'upi://pay?pa=name@bank&pn=Name';
    const expectedUpi = 'upi://pay?pa=name@bank&pn=Name&cu=INR';
    const setUpiRes = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ identifier: '#003', destination: `  ${upiInput}  ` }),
    });
    assert.equal(setUpiRes.status, 200);
    const upiBody = await setUpiRes.json();
    assert.equal(upiBody.code.destination, expectedUpi);
    assert.equal(upiBody.code.locked, true);

    const upiScan = await fetch(`${baseUrl}/q/${code3.id}`, { redirect: 'manual' });
    assert.equal(upiScan.status, 200);
    assert.equal(upiScan.headers.get('cache-control'), 'no-store');
    assert.equal(upiScan.headers.get('referrer-policy'), 'no-referrer');
    const upiHtml = await upiScan.text();
    assert.ok(upiHtml.includes('<meta name="referrer" content="no-referrer">'));
    assert.ok(upiHtml.includes('prefers-color-scheme:dark'));
    assert.ok(!upiHtml.includes('/css/styles.css'), 'Minimal redirect page must not load dashboard styles');
    assert.ok(!upiHtml.includes('Dynamic QR Manager'), 'Must not include dashboard header/text');
    assert.ok(upiHtml.includes('location.replace("upi:\\/\\/pay?pa=name@bank\\u0026pn=Name\\u0026cu=INR")'));
    assert.ok(upiHtml.includes('Open payment app'));
    assert.ok(upiHtml.includes('href="upi://pay?pa=name@bank&amp;pn=Name&amp;cu=INR"'));
    assert.ok(upiHtml.includes('animation:r 0s linear 2s forwards'));

    // Give background scan_count promise a tick to finish
    await new Promise((r) => setTimeout(r, 20));
    const listAfterUpi = await (
      await fetch(`${baseUrl}/admin/api/codes`, { headers: { Cookie: adminJar.header() } })
    ).json();
    const updated3 = listAfterUpi.codes.find((c) => c.id === code3.id);
    assert.equal(updated3.scan_count, 1);

    // Direct UPI QR endpoints: reject non-UPI codes (400), serve direct UPI PNG/SVG for code3
    const nonUpiReject = await fetch(`${baseUrl}/admin/api/codes/${code2.id}/upi-qr.png`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(nonUpiReject.status, 400);

    const directPngRes = await fetch(`${baseUrl}/admin/api/codes/${code3.id}/upi-qr.png`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(directPngRes.status, 200);
    assert.equal(directPngRes.headers.get('content-type'), 'image/png');
    const directPngBuf = Buffer.from(await directPngRes.arrayBuffer());
    const directMeta = await sharp(directPngBuf).metadata();
    assert.equal(directMeta.width, 1200);

    const directSvgRes = await fetch(`${baseUrl}/admin/api/codes/${code3.id}/upi-qr.svg`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(directSvgRes.status, 200);
    const directSvgText = await directSvgRes.text();
    assert.ok(directSvgText.includes('<svg'));
    assert.ok(!directSvgText.includes('<text'));
    assert.ok(directSvgText.includes('fill="#111"'));

    // Verify all allowed app schemes validate verbatim without re-encoding
    for (const appLink of [
      'tel:+919999999999',
      'mailto:hi@example.com?subject=Hello World',
      'sms:+919999999999?body=Hi',
      'whatsapp://send?text=Hello',
      'tg://resolve?domain=tapto',
      'intent://scan/#Intent;scheme=zxing;end',
      'market://details?id=com.example.app',
      'phonepe://pay?pa=test@ybl',
      'paytmmp://pay?pa=test@paytm',
      'gpay://upi/pay?pa=test@okaxis',
    ]) {
      const check = validateDestinationUrl(appLink);
      assert.equal(check.valid, true, `Should accept ${appLink}`);
      assert.equal(check.value, appLink);
    }
  }

  // 16. Delete code requires admin password and returns 404 on subsequent scan
  {
    const badDel = await fetch(`${baseUrl}/admin/api/codes/${code1.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badDel.status, 403);

    const goodDel = await fetch(`${baseUrl}/admin/api/codes/${code1.id}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ password: 'TestAdminPassword!99' }),
    });
    assert.equal(goodDel.status, 200);

    const afterScan = await fetch(`${baseUrl}/q/${code1.id}`);
    assert.equal(afterScan.status, 404);
  }

  // 17. Edit optional name on a locked code without affecting lock/destination, then test delete selected & delete all
  {
    // code2 is currently locked with https://example.com/two
    const nameRes = await fetch(`${baseUrl}/admin/api/codes/${code2.id}/name`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ name: 'Front Desk VIP' }),
    });
    assert.equal(nameRes.status, 200);
    const nameBody = await nameRes.json();
    assert.equal(nameBody.code.name, 'Front Desk VIP');
    assert.equal(nameBody.code.locked, true);
    assert.equal(nameBody.code.destination, 'https://example.com/two');

    // Confirm name is NOT printed on the SVG QR image
    const svgRes2 = await fetch(`${baseUrl}/admin/api/codes/${code2.id}/qr.svg`, {
      headers: { Cookie: adminJar.header() },
    });
    const svgText2 = await svgRes2.text();
    assert.ok(!svgText2.includes('Front Desk VIP'));

    // Delete selected (code2)
    const badSel = await fetch(`${baseUrl}/admin/api/codes/delete-selected`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ ids: [code2.id], password: 'wrong' }),
    });
    assert.equal(badSel.status, 403);

    const goodSel = await fetch(`${baseUrl}/admin/api/codes/delete-selected`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ ids: [code2.id], password: 'TestAdminPassword!99' }),
    });
    assert.equal(goodSel.status, 200);
    const selBody = await goodSel.json();
    assert.equal(selBody.deletedCount, 1);

    // Delete all requires typing DELETE ALL and admin password
    const badTextAll = await fetch(`${baseUrl}/admin/api/codes`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ confirmText: 'delete', password: 'TestAdminPassword!99' }),
    });
    assert.equal(badTextAll.status, 400);

    const badPassAll = await fetch(`${baseUrl}/admin/api/codes`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ confirmText: 'DELETE ALL', password: 'wrong' }),
    });
    assert.equal(badPassAll.status, 403);

    const goodAll = await fetch(`${baseUrl}/admin/api/codes`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ confirmText: 'DELETE ALL', password: 'TestAdminPassword!99' }),
    });
    assert.equal(goodAll.status, 200);
    const allBody = await goodAll.json();
    assert.equal(allBody.deletedCount, 1); // code3 remained

    const emptyList = await fetch(`${baseUrl}/admin/api/codes`, {
      headers: { Cookie: adminJar.header() },
    });
    const emptyBody = await emptyList.json();
    assert.deepEqual(emptyBody.codes, []);
  }
});

test('Rate limiter blocks brute-force login attempts with 429', async (t) => {
  const { server, baseUrl } = await startTestServer({ loginMax: 2, windowMs: 60_000 });
  t.after(() => server.close());

  const jar = new CookieJar();
  const loginPage = await fetch(`${baseUrl}/login`);
  jar.capture(loginPage);
  const html = await loginPage.text();
  const csrf = html.match(/name="csrf-token" content="([^"]+)"/)[1];

  for (let i = 0; i < 2; i++) {
    const res = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Cookie: jar.header(),
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ password: 'bad' }),
    });
    assert.equal(res.status, 401);
  }

  const blocked = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Cookie: jar.header(),
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({ password: 'bad' }),
  });
  assert.equal(blocked.status, 429);
});

test('Vercel entrypoint & config handle SUPABASE_SECRET_KEY, fallback, and missing env without crashing', async (t) => {
  const secretCfg = loadConfig({
    ADMIN_PASSWORD: 'pw',
    SESSION_SECRET: 'sec',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_primary',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_legacy',
  });
  assert.equal(secretCfg.supabaseSecretKey, 'sb_secret_primary');

  const fallbackCfg = loadConfig({
    ADMIN_PASSWORD: 'pw',
    SESSION_SECRET: 'sec',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_legacy_fallback',
  });
  assert.equal(fallbackCfg.supabaseSecretKey, 'sb_legacy_fallback');

  const missingCfg = loadConfig({
    ADMIN_PASSWORD: '',
    SESSION_SECRET: '',
    SUPABASE_URL: '',
    SUPABASE_SECRET_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
  });
  assert.deepEqual(missingCfg.missingEnv, [
    'ADMIN_PASSWORD',
    'SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SECRET_KEY',
  ]);
  assert.equal(missingCfg.adminPasswordHash, null);

  // Verify lazy Supabase client + unconfigured app returns 503 gracefully instead of crashing
  const { createSupabaseClient, createLazySupabaseClient } = require('../src/supabase');
  const nullSb = createSupabaseClient(missingCfg.supabaseUrl, missingCfg.supabaseSecretKey);
  assert.equal(nullSb, null);
  const lazyNull = createLazySupabaseClient(missingCfg.supabaseUrl, missingCfg.supabaseSecretKey);
  assert.equal(lazyNull.getClient(), null);
  const unconfiguredApp = createApp({ config: missingCfg, codesRepo: createCodesRepo(lazyNull) });
  const server = http.createServer(unconfiguredApp);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const port = server.address().port;
  const rootRes = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' });
  assert.equal(rootRes.status, 302);
  assert.equal(rootRes.headers.get('location'), '/admin');

  const loginRes = await fetch(`http://127.0.0.1:${port}/login`);
  assert.equal(loginRes.status, 200);

  // Verify URL normalization & next-path sanitization
  assert.equal(normalizeBaseUrl('dynamicqrcodegenerator-kohl.vercel.app/'), 'https://dynamicqrcodegenerator-kohl.vercel.app');
  assert.equal(buildQrUrl('example.com/', 'AbCd1234'), 'https://example.com/q/AbCd1234');
  assert.equal(sanitizeNextPath('/q/AbCd1234'), '/q/AbCd1234');
  assert.equal(sanitizeNextPath('/admin'), '/admin');
  assert.equal(sanitizeNextPath('https://evil.com'), '/admin');
  assert.equal(sanitizeNextPath('//evil.com'), '/admin');
  assert.equal(sanitizeNextPath('/other/path'), '/admin');

  // Verify src/app.js exports the Express app function directly (not { app })
  const exportedApp = require('../src/app');
  assert.equal(typeof exportedApp, 'function');
  assert.equal(typeof exportedApp.handle, 'function');
});

test('UPI QR type selector: blank UPI flow, direct UPI QR immutability, set-by-number, and validation', async (t) => {
  // Unit checks for UPI ID validation, aid= stripping, and link building
  assert.equal(isValidUpiId('cafe.pay@okicici'), true);
  assert.equal(isValidUpiId('invalid-upi'), false);
  assert.equal(isValidUpiId('a@b'), false);
  const badBuild = buildUpiLink({ upiId: 'shop@upi&aid=bad', upiName: 'My Shop' });
  assert.equal(badBuild.valid, false);
  const builtGood = buildUpiLink({ upiId: 'shop@upi', upiName: 'My Shop' });
  assert.equal(builtGood.valid, true);
  assert.equal(builtGood.destination, 'upi://pay?pa=shop@upi&pn=My%20Shop&cu=INR');
  assert.equal(
    stripUpiAid('upi://pay?pa=shop@upi&pn=My%20Shop&aid=secret&cu=INR'),
    'upi://pay?pa=shop@upi&pn=My%20Shop&cu=INR'
  );

  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  const adminJar = new CookieJar();
  const loginPage = await fetch(`${baseUrl}/login`);
  adminJar.capture(loginPage);
  const loginHtml = await loginPage.text();
  const loginCsrf = loginHtml.match(/name="csrf-token" content="([^"]+)"/)[1];

  const loginRes = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': loginCsrf,
    },
    body: JSON.stringify({ password: 'TestAdminPassword!99' }),
  });
  adminJar.capture(loginRes);
  assert.equal(loginRes.status, 200);

  const csrfRes = await fetch(`${baseUrl}/admin/api/csrf`, {
    headers: { Cookie: adminJar.header() },
  });
  const { csrfToken } = await csrfRes.json();

  // 1. Generate 2 blank UPI QR codes
  const genBlankUpi = await fetch(`${baseUrl}/admin/api/codes/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ count: 2, name: 'UPI Counter', type: 'upi', direct: false }),
  });
  assert.equal(genBlankUpi.status, 201);
  const blankUpiData = await genBlankUpi.json();
  assert.equal(blankUpiData.codes.length, 2);
  const blankUpi1 = blankUpiData.codes[0];
  const blankUpi2 = blankUpiData.codes[1];
  assert.equal(blankUpi1.type, 'upi');
  assert.equal(blankUpi1.direct, false);
  assert.equal(blankUpi1.destination, null);
  assert.equal(blankUpi1.upi_id, null);
  assert.equal(blankUpi1.locked, false);

  // 2. Scan blank UPI QR while logged in -> shows UPI ID form (not URL input)
  const scanBlankUpi = await fetch(`${baseUrl}/q/${blankUpi1.id}`, {
    headers: { Cookie: adminJar.header() },
  });
  assert.equal(scanBlankUpi.status, 200);
  const scanHtml = await scanBlankUpi.text();
  assert.match(scanHtml, /Blank UPI QR/);
  assert.match(scanHtml, /id="upiIdInput"/);
  assert.match(scanHtml, /id="upiNameInput"/);
  assert.doesNotMatch(scanHtml, /id="destinationInput"/);

  // 3. Reject invalid UPI ID on blank UPI code, accept valid UPI ID
  const badUpiSave = await fetch(`${baseUrl}/admin/api/codes/${blankUpi1.id}/destination`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ upiId: 'not-a-upi' }),
  });
  assert.equal(badUpiSave.status, 400);

  const goodUpiSave = await fetch(`${baseUrl}/admin/api/codes/${blankUpi1.id}/destination`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ upiId: 'tapto.cafe@okaxis', upiName: 'Tapto Cafe' }),
  });
  assert.equal(goodUpiSave.status, 200);
  const savedUpiBody = await goodUpiSave.json();
  assert.equal(savedUpiBody.code.type, 'upi');
  assert.equal(savedUpiBody.code.upi_id, 'tapto.cafe@okaxis');
  assert.equal(savedUpiBody.code.upi_name, 'Tapto Cafe');
  assert.equal(savedUpiBody.code.destination, 'upi://pay?pa=tapto.cafe@okaxis&pn=Tapto%20Cafe&cu=INR');
  assert.equal(savedUpiBody.code.locked, true);

  // 4. Public scan of configured UPI code with picker=true (default ON) returns UPI app picker page
  assert.equal(savedUpiBody.code.picker, true);

  const androidScan = await fetch(`${baseUrl}/q/${blankUpi1.id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/124.0 Mobile Safari/537.36' },
  });
  assert.equal(androidScan.status, 200);
  assert.equal(androidScan.headers.get('cache-control'), 'no-store');
  assert.equal(androidScan.headers.get('referrer-policy'), 'no-referrer');
  assert.match(androidScan.headers.get('content-security-policy') || '', /img-src 'self'/);
  const androidHtml = await androidScan.text();
  assert.match(androidHtml, /Pay with/);
  assert.match(androidHtml, /Tapto Cafe/);
  assert.match(androidHtml, /<p class="upi-id">tapto\.cafe@okaxis<\/p>/);
  assert.match(androidHtml, /backdrop-filter:blur\(20px\)/);
  assert.match(androidHtml, /object-fit:contain;padding:6px/);
  assert.doesNotMatch(androidHtml, /object-fit:cover/i);
  assert.doesNotMatch(androidHtml, /bg-orb/);
  assert.match(androidHtml, /Can't find your app\? Tap Other UPI apps\./);
  assert.match(androidHtml, /id="moreAppsPanel"/);
  assert.match(androidHtml, /class="more-apps-link"[^>]*>More apps</);
  assert.match(androidHtml, /src="\/public\/upi-logos\/google-pay\.png"[^>]*loading="lazy" width="56" height="56"/);
  assert.match(androidHtml, /class="logo-fallback"[^>]*>S</);
  assert.doesNotMatch(androidHtml, /class="preview-label"/);
  assert.doesNotMatch(androidHtml, /Admin Preview/);
  assert.doesNotMatch(androidHtml, /in\.org\.npci\.upiapp/);
  assert.doesNotMatch(androidHtml, /com\.naviapp/);
  assert.match(
    androidHtml,
    /intent:\/\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR#Intent;scheme=upi;package=com\.google\.android\.apps\.nbu\.paisa\.user;end/
  );
  assert.match(androidHtml, /package=com\.phonepe\.app;end/);
  assert.match(androidHtml, /package=net\.one97\.paytm;end/);
  assert.match(androidHtml, /package=com\.dreamplug\.androidapp;end/);
  assert.match(androidHtml, /package=in\.amazon\.mShop\.android\.shopping;end/);
  assert.match(androidHtml, /package=com\.whatsapp;end/);
  assert.match(androidHtml, /package=money\.super\.payments;end/);
  assert.match(androidHtml, /package=com\.mobikwik_new;end/);
  assert.match(androidHtml, /package=com\.freecharge\.android;end/);
  assert.match(androidHtml, /package=indwin\.c3\.shareapp;end/);
  assert.match(androidHtml, /package=network\.jupiter\.android;end/);
  assert.match(androidHtml, /package=com\.fi\.money;end/);
  assert.match(androidHtml, /data-link="upi:\/\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR"/);
  assert.doesNotMatch(androidHtml, /aid=/i);
  assert.doesNotMatch(androidHtml, /Admin Dashboard/);

  // Static logo asset served at both /public/upi-logos/* and /upi-logos/*
  const logoRes = await fetch(`${baseUrl}/public/upi-logos/google-pay.png`);
  assert.equal(logoRes.status, 200);
  assert.match(logoRes.headers.get('content-type') || '', /image\/png/);

  const iosScan = await fetch(`${baseUrl}/q/${blankUpi1.id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15' },
  });
  assert.equal(iosScan.status, 200);
  const iosHtml = await iosScan.text();
  assert.match(iosHtml, /gpay:\/\/upi\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR/);
  assert.match(iosHtml, /phonepe:\/\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR/);
  assert.match(iosHtml, /paytmmp:\/\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR/);
  assert.match(iosHtml, /credpay:\/\/upi\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR/);
  assert.match(iosHtml, /data-link="upi:\/\/pay\?pa=tapto\.cafe%40okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR"/);

  // Preview picker works for admin with small gray Preview text & without incrementing scan_count
  const previewRes = await fetch(`${baseUrl}/admin/codes/${blankUpi1.id}/preview-picker`, {
    headers: { Cookie: adminJar.header() },
  });
  assert.equal(previewRes.status, 200);
  const previewHtml = await previewRes.text();
  assert.match(previewHtml, /Pay with/);
  assert.match(previewHtml, /<p class="preview-label">Preview<\/p>/);
  assert.doesNotMatch(previewHtml, /Admin Preview/);
  const afterPreviewList = await (
    await fetch(`${baseUrl}/admin/api/codes`, { headers: { Cookie: adminJar.header() } })
  ).json();
  const afterPreviewCode = afterPreviewList.codes.find((c) => c.id === blankUpi1.id);
  assert.equal(afterPreviewCode.scan_count, 2);

  // Activation page includes the "Link for NFC tag / QR" box
  assert.match(scanHtml, /Link for NFC tag \/ QR/);
  assert.match(scanHtml, /id="tagLinkInput"/);
  assert.match(scanHtml, /Write this as a URL\/URI record on the NFC tag\./);

  // Toggle picker OFF even while locked -> /q/:id uses invisible instant redirect
  const pickerOffRes = await fetch(`${baseUrl}/admin/api/codes/${blankUpi1.id}/picker`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ picker: false }),
  });
  assert.equal(pickerOffRes.status, 200);
  const pickerOffBody = await pickerOffRes.json();
  assert.equal(pickerOffBody.code.picker, false);
  assert.equal(pickerOffBody.code.locked, true);

  const publicUpiScan = await fetch(`${baseUrl}/q/${blankUpi1.id}`);
  assert.equal(publicUpiScan.status, 200);
  assert.equal(publicUpiScan.headers.get('cache-control'), 'no-store');
  assert.equal(publicUpiScan.headers.get('referrer-policy'), 'no-referrer');
  const redirectHtml = await publicUpiScan.text();
  assert.match(redirectHtml, /location\.replace\(/);
  assert.match(redirectHtml, /upi:\\\/\\\/pay\?pa=tapto\.cafe@okaxis\\u0026pn=Tapto%20Cafe\\u0026cu=INR/);
  assert.match(redirectHtml, /href="upi:\/\/pay\?pa=tapto\.cafe@okaxis&amp;pn=Tapto%20Cafe&amp;cu=INR"/);
  assert.match(redirectHtml, /Open payment app/);

  // 5. Blank-programmed UPI code can be unlocked with password and updated
  const unlockUpi = await fetch(`${baseUrl}/admin/api/codes/${blankUpi1.id}/unlock`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ password: 'TestAdminPassword!99' }),
  });
  assert.equal(unlockUpi.status, 200);

  const updateUpi = await fetch(`${baseUrl}/admin/api/codes/${blankUpi1.id}/destination`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ upiId: 'updated@icici', upiName: '' }),
  });
  assert.equal(updateUpi.status, 200);
  const updatedUpiBody = await updateUpi.json();
  assert.equal(updatedUpiBody.code.destination, 'upi://pay?pa=updated@icici&cu=INR');
  assert.equal(updatedUpiBody.code.upi_id, 'updated@icici');
  assert.equal(updatedUpiBody.code.upi_name, null);
  assert.equal(updatedUpiBody.code.locked, true);

  // 6. Set link by number works with { identifier, upiId, upiName } on blankUpi2
  const setByNumUpi = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ identifier: `#${blankUpi2.number}`, upiId: 'desk2@ybl', upiName: 'Desk 2' }),
  });
  assert.equal(setByNumUpi.status, 200);
  const setByNumBody = await setByNumUpi.json();
  assert.equal(setByNumBody.code.upi_id, 'desk2@ybl');
  assert.equal(setByNumBody.code.destination, 'upi://pay?pa=desk2@ybl&pn=Desk%202&cu=INR');

  // 7. Generate Direct UPI QR -> locked=true, main PNG works, unlock/edit rejected with 403, PATCH /name allowed
  const genDirectUpi = await fetch(`${baseUrl}/admin/api/codes/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({
      count: 1,
      name: 'Direct Stall',
      type: 'upi',
      direct: true,
      upiId: 'direct.stall@hdfcbank',
      upiName: 'Stall Owner',
    }),
  });
  assert.equal(genDirectUpi.status, 201);
  const directCode = (await genDirectUpi.json()).codes[0];
  assert.equal(directCode.type, 'upi');
  assert.equal(directCode.direct, true);
  assert.equal(directCode.locked, true);
  assert.equal(directCode.upi_id, 'direct.stall@hdfcbank');
  assert.equal(directCode.destination, 'upi://pay?pa=direct.stall@hdfcbank&pn=Stall%20Owner&cu=INR');

  // Main /qr.png renders valid high-res PNG for direct UPI QR
  const directPngRes = await fetch(`${baseUrl}/admin/api/codes/${directCode.id}/qr.png`, {
    headers: { Cookie: adminJar.header() },
  });
  assert.equal(directPngRes.status, 200);
  const directPngBuf = Buffer.from(await directPngRes.arrayBuffer());
  const directMeta = await sharp(directPngBuf).metadata();
  assert.equal(directMeta.width, 1200);

  // Unlock & edit rejected with 403 on direct code
  const directUnlock = await fetch(`${baseUrl}/admin/api/codes/${directCode.id}/unlock`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ password: 'TestAdminPassword!99' }),
  });
  assert.equal(directUnlock.status, 403);

  const directEdit = await fetch(`${baseUrl}/admin/api/codes/${directCode.id}/destination`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ upiId: 'hacker@upi' }),
  });
  assert.equal(directEdit.status, 403);

  const directManual = await fetch(`${baseUrl}/admin/api/codes/set-by-identifier`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ identifier: String(directCode.number), upiId: 'hacker@upi' }),
  });
  assert.equal(directManual.status, 403);

  // Editing name label on direct code IS allowed
  const directName = await fetch(`${baseUrl}/admin/api/codes/${directCode.id}/name`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ name: 'Renamed Direct Stall' }),
  });
  assert.equal(directName.status, 200);
  const directNameBody = await directName.json();
  assert.equal(directNameBody.code.name, 'Renamed Direct Stall');
  assert.equal(directNameBody.code.upi_id, 'direct.stall@hdfcbank');

  // Direct UPI QR rejects picker toggle & preview-picker
  const directPickerRes = await fetch(`${baseUrl}/admin/api/codes/${directCode.id}/picker`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ picker: true }),
  });
  assert.equal(directPickerRes.status, 403);
  const directPreviewRes = await fetch(`${baseUrl}/admin/codes/${directCode.id}/preview-picker`, {
    headers: { Cookie: adminJar.header() },
  });
  assert.equal(directPreviewRes.status, 404);

  // Generate UPI code with picker=false default -> starts with picker: false
  const genPickerOff = await fetch(`${baseUrl}/admin/api/codes/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: adminJar.header(),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ count: 1, type: 'upi', direct: false, picker: false }),
  });
  assert.equal(genPickerOff.status, 201);
  const genPickerOffData = await genPickerOff.json();
  assert.equal(genPickerOffData.codes[0].picker, false);
});
