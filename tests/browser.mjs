import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { sample } from '../src/fixture.js';

const url = process.env.BENCHTRACE_URL || 'http://127.0.0.1:4186';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const wasm = page.waitForResponse(response => response.url().match(/\.wasm(?:\?|$)/) && response.ok());
try {
  await page.goto(url);
  await page.getByRole('heading', { name: 'Trace results' }).waitFor();
  assert.match((await wasm).headers()['content-type'], /application\/wasm/);
  assert.equal(await page.locator('.result').count(), 4);
  assert.deepEqual(await page.locator('.metric-count').allTextContents(), ['1', '2', '1']);
  assert.match(await page.locator('#evidence').innerText(), /KIT-14/);
  if (process.env.BENCHTRACE_SCREENSHOT) await page.screenshot({ path: process.env.BENCHTRACE_SCREENSHOT, fullPage: true });
  console.log('PASS initial trace queries Relate and displays the expected counts and kit path');

  await page.getByRole('button', { name: 'Needs review', exact: true }).click();
  assert.equal(await page.locator('.result').count(), 1);
  assert.match(await page.locator('#evidence').innerText(), /PK-098.*illegible/);
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Export trace' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  assert.equal(download.suggestedFilename(), 'CBL-042-trace.csv');
  assert.match(csv, /CBL-042 > KIT-14 > R-204/);
  assert.match(csv, /unverified: PK-098/);
  assert.match(csv, /B-07/);
  console.log('PASS review filter surfaces the ambiguous link and CSV keeps the full trace');

  await page.getByLabel('Supplier lot').selectOption('CBL-059');
  assert.deepEqual(await page.locator('.record-id').allTextContents(), ['B-19', 'R-247']);
  await page.getByLabel('Supplier lot').selectOption('PAD-117');
  assert.match(await page.locator('#results').innerText(), /No downstream records/);
  assert.equal(await page.getByRole('button', { name: 'Export trace' }).isDisabled(), true);
  console.log('PASS lot changes isolate results and no-record state disables export');

  await page.locator('#file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.getByText('Could not load that JSON.', { exact: false }).waitFor();
  assert.equal(await page.getByLabel('Supplier lot').inputValue(), 'PAD-117');
  const dataset = structuredClone(sample);
  dataset.name = 'Import test';
  dataset.links.push({ from: 'CBL-042', to: 'R-236', kind: 'fitted', state: 'confirmed', record: 'WO-236 reviewed' });
  await page.locator('#file').setInputFiles({ name: 'import.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(dataset)) });
  await page.getByText('Loaded the dataset', { exact: false }).waitFor();
  await page.getByRole('button', { name: /R-236/ }).click();
  await page.getByLabel('Evidence path').selectOption('1');
  assert.match(await page.locator('#evidence').innerText(), /PK-098.*illegible/);
  await page.getByRole('button', { name: 'Reset demo' }).click();
  assert.equal(await page.locator('#dataset').innerText(), 'Synthetic workshop dataset');
  console.log('PASS malformed import preserves the trace, valid import supports multiple paths, and reset restores the fixture');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.getByRole('button', { name: /R-236/ }).click();
    assert.match(await page.locator('#evidence').innerText(), /PK-098/);
  }
  assert.deepEqual(errors, []);
  console.log('PASS 390px and 320px layouts keep the trace usable, with no page errors');
} finally {
  await browser.close();
}
