// Writes the same 100 tests as a bwork file and as a @playwright/test spec.
// usage: node bench/gen-suite100.mjs OUTDIR
import { writeFileSync } from 'node:fs';

// One step list per flow; each tool renders it in its own words.
const flows = {
  todo: (i) => [['goto', 'todo'], ['fill', '#new', `milk ${i}`], ['press', 'Enter'], ['fill', '#new', `eggs ${i}`], ['press', 'Enter'], ['count', '#list li', 2], ['click', '#list li:first-child input'], ['checked', '#list li:first-child input'], ['click', '#done'], ['hidden', '#list li:nth-child(2)'], ['click', '#all'], ['text', '#list li:nth-child(2)', `eggs ${i}`]],
  login: (i) => [['goto', 'login'], ['fill', '#user', `user${i}`], ['fill', '#pass', 'hunter2'], ['click', '#go'], ['text', '#hello', `Welcome user${i}`], ['hidden', '#veil']],
  checkout: (i) => [['goto', 'checkout'], ['text', '#total', '42'], ['click', '#next'], ['fill', '#street', `${i} Red Lane`], ['select', '#ship', 'fast'], ['click', '#next'], ['text', '#summary', `${i} Red Lane / fast`], ['click', '#terms'], ['click', '#pay'], ['text', '#receipt', 'Paid']],
  search: () => [['goto', 'search'], ['fill', '#q', 'red'], ['text', '#count', '3 results'], ['count', '#hits li', 3], ['fill', '#q', 'kettle'], ['text', '#count', '1 results'], ['text', '#hits li', 'Ash kettle']],
  account: () => [['goto', 'account'], ['click', '#open'], ['visible', '#yes'], ['click', '#yes'], ['text', '#plan', 'Plan: pro'], ['text', '#toast', 'Upgraded']],
};
const q = (s) => JSON.stringify(String(s));
const url = (flow) => `/app.html?flow=${flow}`;
const bwork = {
  goto: (f) => `goto ${url(f)}`, fill: (s, v) => `fill ${q(s)} ${q(v)}`, press: (k) => `press ${k}`, click: (s) => `click ${q(s)}`, select: (s, v) => `select ${q(s)} ${v}`,
  text: (s, v) => `expect text ${q(s)} ${q(v)}`, count: (s, n) => `expect count ${q(s)} ${n}`, checked: (s) => `expect checked ${q(s)}`, hidden: (s) => `expect hidden ${q(s)}`, visible: (s) => `expect visible ${q(s)}`,
};
const pw = {
  goto: (f) => `await page.goto(base + ${q(url(f))})`, fill: (s, v) => `await page.fill(${q(s)}, ${q(v)})`, press: (k) => `await page.keyboard.press(${q(k)})`, click: (s) => `await page.click(${q(s)})`, select: (s, v) => `await page.selectOption(${q(s)}, ${q(v)})`,
  text: (s, v) => `await expect(page.locator(${q(s)})).toContainText(${q(v)})`, count: (s, n) => `await expect(page.locator(${q(s)})).toHaveCount(${n})`, checked: (s) => `await expect(page.locator(${q(s)})).toBeChecked()`, hidden: (s) => `await expect(page.locator(${q(s)})).toBeHidden()`, visible: (s) => `await expect(page.locator(${q(s)})).toBeVisible()`,
};
const out = process.argv[2];
let a = '';
let b = "import { test, expect } from '@playwright/test';\nconst base = process.env.BASE;\n";
for (let i = 0; i < 20; i++) {
  for (const [name, steps] of Object.entries(flows)) {
    a += `test "${name} ${i}"\n${steps(i).map(([v, ...args]) => `  ${bwork[v](...args)}`).join('\n')}\n`;
    b += `test('${name} ${i}', async ({ page }) => {\n${steps(i).map(([v, ...args]) => `  ${pw[v](...args)};`).join('\n')}\n});\n`;
  }
}
writeFileSync(`${out}/suite100.bwork`, a);
writeFileSync(`${out}/suite100.spec.mjs`, b);
