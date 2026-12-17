// Opens TikTok Ads Manager and walks toward the Instant Form editor. It does NOT
// create or publish a form. You log in, fill it in, review it and press Complete.
//
// Selectors come from TikTok's help-page labels and have not been run against a
// logged-in account. When one misses, the script pauses and you click it yourself.
//
//   npm i --no-save playwright && npx playwright install chromium
//   node tools/tiktok-open-instant-form.mjs
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { chromium } from 'playwright';

const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
const you = message => terminal.question(`\nMANUAL: ${message}\nPress Enter when done. `);

// The profile holds your login cookies, so it lives outside the repo.
const context = await chromium.launchPersistentContext(
  path.join(os.homedir(), '.clipspike-tiktok-profile'), { headless: false });
const page = context.pages()[0] ?? await context.newPage();

async function click(label) {
  try {
    await page.getByText(label, { exact: true }).first().click({ timeout: 8000 });
  } catch {
    await you(`click "${label}" in the browser.`);
  }
}

await page.goto('https://ads.tiktok.com/');
await you('log in, including any 2FA or CAPTCHA, and open your ad account.');
await click('Tools');
await click('Instant Page');
await click('Create');
await click('Instant Form');
await you('pick a template, paste the copy from docs/TIKTOK_LEADS.md, add the privacy URL.');
await you('preview it, then press Save or Complete yourself. A completed form cannot be edited.');
terminal.close();
await context.close();
