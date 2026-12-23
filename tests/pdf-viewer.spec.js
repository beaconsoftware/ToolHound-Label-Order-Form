const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const config = require('../vercel.json');

const id = '12345678-1234-4234-9234-123456789012';
const viewerPolicy = config.headers.find(rule => rule.source === '/:path(quote|order-pdf)(.*)')
  .headers.find(header => header.key === 'Content-Security-Policy').value;

async function openViewer(page, path, data, { signedIn = true, disablePreview = false } = {}) {
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  // The local file server doesn't set Vercel's CSP. A blocked frame would
  // otherwise look like a working preview in these tests.
  await page.route('**/' + path, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': viewerPolicy } });
  });
  await page.addInitScript(({ data, signedIn, disablePreview }) => {
    if (disablePreview) Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false });
    window.calls = [];
    window.__TOOLHOUND_CLIENT__ = {
      auth: { getSession: async () => ({ data: { session: signedIn ? {} : null } }) },
      functions: { invoke: async (_, { body }) => { window.calls.push(body); return { data }; } }
    };
  }, { data, signedIn, disablePreview });
  await page.goto('/' + path);
}

async function savePdf(page, link) {
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(await download.failure()).toBeNull();
  return { name: download.suggestedFilename(), bytes: await fs.readFile(await download.path()) };
}

for (const [path, body, filename] of [
  ['order-pdf?order=' + id, { action: 'order_pdf', id, audience: 'vendor' }, 'THL-123-vendor.pdf'],
  ['order-pdf?order=' + id + '&audience=record', { action: 'order_pdf', id, audience: 'record' }, 'THL-123-record.pdf'],
  ['quote?request=' + id, { action: 'quote', id }, 'Acme quote.pdf'],
  ['quote?document=previous_order&request=' + id, { action: 'previous_order', id }, 'Previous order.pdf']
]) {
  test('keeps the preview available and downloads the original ' + filename, async ({ page }) => {
    await page.setContent('<h1>Label order</h1>');
    const bytes = await page.pdf();
    const key = body.action === 'order_pdf' ? 'pdf' : 'quote';
    await openViewer(page, path, { [key + '_name']: filename, [key + '_data']: bytes.toString('base64') });

    const link = page.getByRole('link', { name: 'Download PDF' });
    await expect(link).toBeVisible();
    await expect(page).toHaveTitle(filename);
    const url = await link.getAttribute('href');
    expect(url).toMatch(/^blob:/);
    if (await page.evaluate(() => navigator.pdfViewerEnabled)) {
      await expect(page.locator('iframe')).toHaveAttribute('src', url);
      await expect.poll(() => page.frames().some(frame => frame.url() === url)).toBe(true);
    }
    expect(await savePdf(page, link)).toEqual({ name: filename, bytes });
    expect(await page.evaluate(() => window.calls)).toEqual([body]);
  });
}

test('download works without a built-in PDF viewer', async ({ page }) => {
  const bytes = await page.pdf();
  await openViewer(page, 'quote?request=' + id, {
    quote_data: bytes.toString('base64'), quote_name: 'Sample'
  }, { disablePreview: true });
  await expect(page.getByRole('status')).toContainText('cannot preview');
  await expect(page.locator('iframe')).toHaveCount(0);
  const link = page.getByRole('link', { name: 'Download PDF' });
  expect(await savePdf(page, link)).toEqual({ name: 'Sample.pdf', bytes });
});

test('signed-out staff cannot fetch or download an order', async ({ page }) => {
  await openViewer(page, 'order-pdf?order=' + id, {}, { signedIn: false });
  await expect(page.getByRole('status')).toContainText('Sign in to admin');
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await expect(page.locator('iframe, a[download]')).toHaveCount(0);
});

test('invalid PDF content is never offered for preview or download', async ({ page }) => {
  await openViewer(page, 'quote?request=' + id, { quote_name: 'bad.pdf', quote_data: btoa('invalid') });
  await expect(page.getByRole('status')).toContainText('not a valid PDF');
  await expect(page.locator('iframe, a[download]')).toHaveCount(0);
});
