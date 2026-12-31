// Against development services only. Use the same cookie path rewrite as nginx.
// Build with VITE_API_URL=/api. Test accounts and store records are disposable.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';

const proxy = (port) => ({
  target: 'http://127.0.0.1:' + port,
  cookiePathRewrite: { '/v1/auth': '/api/v1/auth' },
  rewrite: (path) => path.replace(/^\/api/, ''),
});
const port = 15281;
const server = await preview({
  preview: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    proxy: {
      '/api/v1/auth': proxy(18281),
      '/api/v1/workspaces': proxy(18282),
    },
  },
});
const out = 'test-results/counter';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--js-flags=--max-old-space-size=64', '--disable-gpu'],
});
const context = await browser.newContext({
  hasTouch: true,
  viewport: { width: 1024, height: 768 },
  reducedMotion: 'reduce',
});
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const errors = [];
const scripts = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (r.resourceType() === 'script') scripts.push(r.url());
});
page.setDefaultTimeout(12000);
const button = (name) => page.getByRole('button', { name, exact: true });
const field = (label) => page.getByLabel(label, { exact: true });
const tap = async (name) => button(name).tap();
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(180);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflow');
  await page.screenshot({ path: out + '/' + name + '.png' });
};
const violations = [];
async function audit(name) {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const results = await page.evaluate(async () =>
    (
      await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  );
  if (results.length) violations.push([name, results]);
}
try {
  await page.goto('http://127.0.0.1:' + port + '/counter');
  await field('Email address').waitFor();
  await shot('login');
  await audit('login');
  await field('Email address').fill('counter.' + Date.now() + '@example.test');
  const ack = page.waitForResponse((r) => r.url().endsWith('/otp/request'));
  await tap('Send code');
  const { dev_code } = await (await ack).json();
  assert(dev_code, 'Run only with development OTP echo');
  await field('Six-digit code').fill(dev_code);
  await tap('Sign in');
  await field('New store name').fill('Mowana Pharmacy · Sample store');
  await tap('Create store');
  await page.getByText('Add an item, then receive the first delivery.').waitFor();
  await shot('empty');
  await tap('Add item');
  for (const [name, value] of Object.entries({
    'Item name': 'Exam gloves',
    SKU: 'GLV-M-08',
    Barcode: '6001234500081',
    Unit: 'box',
    'Reorder at': '6',
    Batch: 'A208',
    'Expiry date': '2028-08-31',
  }))
    await field(name).fill(value);
  await field('Expiry date').blur();
  await shot('item');
  await tap('Save item');
  await field('Quantity').fill('24');
  await shot('delivery');
  await tap('Receive 24');
  await page.getByText(/Received 24/).waitFor();
  await shot('received');
  const firstPage = new URL(
    await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .find((s) => s.includes('/stock?')),
    ),
  );
  const stockURL = firstPage.origin + firstPage.pathname;
  const site = firstPage.searchParams.get('site_id');
  for (const [sku, name, unit] of [
    ['DRE-01', 'Sterile dressings', 'pack'],
    ['GEL-04', 'Hand sanitiser', 'bottle'],
    ['MSK-02', 'Face masks', 'box'],
    ['SWB-18', 'Cotton swabs', 'pack'],
  ]) {
    const res = await context.request.post(stockURL, {
      data: {
        site_id: site,
        sku,
        name,
        unit,
        reorder_at: 4,
      },
    });
    assert.equal(res.status(), 201);
    const { id } = await res.json();
    assert(
      (
        await context.request.post(stockURL + '/' + id + '/adjust', {
          headers: { 'Idempotency-Key': sku },
          data: { delta: sku === 'MSK-02' ? 3 : 18, reason: 'Delivery' },
        })
      ).ok(),
    );
  }
  await tap('Clear');
  await page.getByText('Cotton swabs').waitFor();
  await shot('stock');
  await audit('stock');
  await field('Show stock').selectOption('low');
  await page.getByText('Cotton swabs').waitFor({ state: 'hidden' });
  await page.getByText('Face masks').waitFor();
  assert.equal(await page.getByText('Exam gloves').count(), 0);
  const keys = [];
  page.on('request', (req) => {
    if (req.url().endsWith('/adjust')) keys.push(req.headers()['idempotency-key']);
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await field('Search or scan').fill('6001234500081');
  await shot('lookup');
  await field('Search or scan').press('Enter');
  await button('Increase quantity').waitFor();
  await shot('one');
  await tap('Increase quantity');
  await shot('issue');
  // Lose the response after commit. Retrying must not issue twice.
  await page.route(
    '**/adjust',
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await tap('Issue 2');
  await button('Retry movement').waitFor();
  await shot('retry');
  for (const control of ['Close', 'Stores', 'Refresh stock', 'Add item'])
    assert(await button(control).isDisabled());
  assert(await field('Quantity').isDisabled());
  await page.route('**/adjust', (route) => route.fulfill({ status: 429 }), { times: 1 });
  await tap('Retry movement');
  await page.getByText(/Too many requests/).waitFor();
  await tap('Retry movement');
  await page.getByText(/Issued 2 · 22 on hand/).waitFor();
  await shot('receipt');
  assert(keys[0] && keys.length === 3 && new Set(keys).size === 1);
  // USB wedge scanners emit real keystrokes, with no click or fill between codes.
  for (const code of ['DRE-01', 'MSK-02', 'MSK-02']) {
    await page.keyboard.type(code);
    await page.keyboard.press('Enter');
    await page.getByRole('region', { name: 'Stock movement' }).getByText(new RegExp(code)).waitFor();
    await page.keyboard.press('Escape');
    await button('Close').waitFor({ state: 'hidden' });
  }
  await tap('Activity');
  await page.getByText(/-2 · 22 on hand/).waitFor();
  await shot('history');
  await page.keyboard.press('Escape');
  await tap('Clear');
  await page.getByText('Cotton swabs').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone');
  await page.getByText('Exam gloves', { exact: true }).tap();
  await field('Quantity').fill('23');
  assert(await button('Issue 23').isDisabled());
  await field('Quantity').fill('1');
  await shot('phone-item');
  await field('Quantity').blur();
  await tap('Switch to the dark theme');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('phone-dark');
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('input,button')]
      .filter((el) => el.offsetHeight < 44 || el.offsetWidth < 44)
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  assert.deepEqual(small, []);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await audit('phone-dark');
  await page.setViewportSize({ width: 1440, height: 900 });
  await field('Quantity').blur();
  await shot('wide-dark');
  await tap('Switch to the light theme');
  await shot('wide-light');
  await page.setViewportSize({ width: 800, height: 600 });
  await shot('till');
  const issue = await button('Issue 1').boundingBox();
  assert(issue.y + issue.height <= 600, 'Issue action falls below the till screen');
  await cdp.send('HeapProfiler.collectGarbage');
  console.log('JS heap before reload, including axe', await cdp.send('Runtime.getHeapUsage'));
  assert(!scripts.some((url) => /maplibre|xlsx|hooks-|JsBarcode|Scanner-/.test(url)));
  await context.clearCookies({ name: 'tw_session' });
  await page.reload();
  await page.getByText(/Mowana Pharmacy/).tap();
  await page.getByText('Cotton swabs').waitFor();
  await cdp.send('HeapProfiler.collectGarbage');
  console.log('JS heap after reload', await cdp.send('Runtime.getHeapUsage'));
  // Issue the last three boxes. Reload with zero left and no acknowledgement.
  await page.getByText('Face masks').tap();
  await field('Quantity').fill('3');
  await page.route(
    '**/adjust',
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.fulfill({ status: 408 });
    },
    { times: 1 },
  );
  await tap('Issue 3');
  await button('Retry movement').waitFor();
  await page.reload();
  await page.getByText(/Mowana Pharmacy/).tap();
  await button('Retry movement').waitFor();
  assert.equal(keys.length, 4, 'No automatic write on reload');
  assert.equal(await field('Quantity').inputValue(), '3');
  await tap('Retry movement');
  await page.getByText(/Issued 3 · 0 on hand/).waitFor();
  assert.equal(keys.length, 5);
  assert.equal(keys[3], keys[4]);
  assert.notEqual(keys[0], keys[3]);
  assert.equal(
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('tw:movement:')).length),
    0,
  );
  await tap('Activity');
  await page.getByText(/-3 · 0 on hand/).waitFor();
  assert.equal(await page.getByText(/-3 · 0 on hand/).count(), 1);
  await page.keyboard.press('Escape');

  // Scanning should expose all batches, even when one was hidden by a filter.
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  for (const [batch, expires_on] of [
    ['B209', tomorrow],
    ['A207', '2000-01-01'],
  ]) {
    const res = await context.request.post(stockURL, {
      data: {
        site_id: site,
        sku: batch,
        batch,
        name: 'Exam gloves',
        unit: 'box',
        barcode: '6001234500081',
        expires_on,
        reorder_at: 0,
      },
    });
    assert.equal(res.status(), 201);
    const { id } = await res.json();
    const result = await context.request.post(stockURL + '/' + id + '/adjust', {
      headers: { 'Idempotency-Key': batch },
      data: { delta: 12, reason: 'Delivery' },
    });
    assert.equal(result.status(), 200);
  }
  await field('Show stock').selectOption('expired');
  await page.getByText(/A207/).waitFor();
  assert.equal(await page.getByText(/B209/).count(), 0);
  await field('Show stock').selectOption('expiring');
  await page.getByText(/B209/).waitFor();
  assert.equal(await page.getByText(/A207/).count(), 0);
  await field('Search or scan').fill('6001234500081');
  await field('Search or scan').press('Enter');
  await page.getByText(/A207/).waitFor();
  assert.equal(await page.getByText('Exam gloves').count(), 3);
  assert.equal(await button('Issue 1').count(), 0);
  assert.equal(await field('Show stock').inputValue(), 'all');

  // A second tab signs out while this tab has a refresh in flight.
  const secondTab = await context.newPage();
  await secondTab.goto(page.url());
  const signOut = secondTab.getByRole('button', { name: 'Sign out' });
  await signOut.waitFor();
  await context.clearCookies({ name: 'tw_session' });
  const hold = Promise.withResolvers();
  const started = Promise.withResolvers();
  await page.route(
    '**/auth/refresh',
    async (route) => {
      started.resolve();
      await hold.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await tap('Refresh stock');
  await Promise.race([
    started.promise,
    page.waitForTimeout(5000).then(() => {
      throw new Error('missing refresh');
    }),
  ]);
  await signOut.tap();
  assert(await signOut.isDisabled(), 'Waiting for the other tab to finish refreshing');
  hold.resolve();
  await secondTab.getByLabel('Email address').waitFor();
  await secondTab.close();
  await field('Email address').waitFor();
  assert(!(await context.cookies()).some((c) => c.name.startsWith('tw_')));
  await page.reload();
  await field('Email address').waitFor();
  // Exercise the browser decoder with a real label in a synthetic video feed.
  await page.goto('http://127.0.0.1:' + port + '/app/labels?ids=MCT-00001,MCT-00002,MCT-00003');
  const qr = page.locator('[aria-label="QR code for MCT-00001"] svg').first();
  await qr.waitFor();
  const svg = await qr.evaluate((el) => el.outerHTML);
  await page.evaluate(() => {
    window.print = () => {};
  });
  await tap('Print 3 labels');
  await page.waitForFunction(() => document.querySelectorAll('[aria-label^="QR code for"] svg').length >= 6);
  await page.pdf({ path: out + '/labels.pdf', printBackground: true, preferCSSPageSize: true });
  await page.addInitScript((markup) => {
    Object.defineProperty(window, 'BarcodeDetector', { value: undefined });
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
      await img.decode();
      const draw = () => {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 640, 480);
        ctx.drawImage(img, 160, 80, 320, 320);
      };
      draw();
      setInterval(draw, 200);
      return canvas.captureStream(5);
    };
  }, svg);
  await page.goto('http://127.0.0.1:' + port + '/app/scan');
  await page.locator('a[href="/app/assets/MCT-00001"]').first().waitFor();
  console.log('Synthetic video decoded the generated QR label.');
  assert.deepEqual(errors, []);
  assert.deepEqual(violations, []);
  console.log('Counter passed, no automated WCAG A/AA violations in tested states.');
} catch (error) {
  console.error(errors, violations, await page.locator('body').innerText());
  await page.screenshot({ path: out + '/failure.png' });
  throw error;
} finally {
  await browser.close();
  await server.close();
}
