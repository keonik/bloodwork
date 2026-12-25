// Same operations as `bwork bench` and bench/suite50.bwork, in Playwright or Puppeteer.
// usage: node baseline.mjs playwright|puppeteer ops|suite|one BASE [workers] [executable|bundled]
const [tool, mode, base, workersArg = '4', exe = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'] = process.argv.slice(2);
const workers = Number(workersArg);
const lib = await import(tool === 'playwright' ? 'playwright' : 'puppeteer');
const launch = () => tool === 'playwright'
  ? lib.chromium.launch(exe === 'bundled' ? { headless: true } : { headless: true, executablePath: exe })
  : lib.default.launch({ headless: true, executablePath: exe });
const newContext = (b) => (tool === 'playwright' ? b.newContext() : b.createBrowserContext());
const now = () => performance.now();
const stats = (xs) => {
  xs.sort((a, b) => a - b);
  return `median ${xs[Math.floor(xs.length / 2)].toFixed(1)}ms  p90 ${xs[Math.floor(xs.length * 0.9)].toFixed(1)}ms  (n=${xs.length})`;
};
const expectText = (page, sel, text) => tool === 'playwright'
  ? page.locator(sel, { hasText: text }).waitFor()
  : page.waitForFunction((s, t) => document.querySelector(s)?.textContent.includes(t), {}, sel, text);
const fill = async (page, sel, value) => {
  if (tool === 'playwright') return page.fill(sel, value);
  return page.locator(sel).fill(value);
};
const select = (page, sel, value) => (tool === 'playwright' ? page.selectOption(sel, value) : page.select(sel, value));
const click = (page, sel) => (tool === 'playwright' ? page.click(sel) : page.locator(sel).click());

async function testCase(browser, i) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${base}/bench.html`);
  await fill(page, '#email', `u${i}@example.com`);
  await select(page, '#plan', 'pro');
  await click(page, '#go');
  await expectText(page, '#welcome', `Welcome u${i}@example.com (pro)`);
  await ctx.close();
}

if (mode === 'ops') {
  const launches = [];
  for (let i = 0; i < 5; i++) {
    const t = now();
    const b = await launch();
    await (await newContext(b)).newPage();
    launches.push(now() - t);
    await b.close();
  }
  console.log('cold launch to first page   ' + stats(launches));
  const b = await launch();
  let ctx = await newContext(b);
  let page = await ctx.newPage();
  const contexts = [], navs = [], clicks = [];
  for (let i = 0; i < 50; i++) {
    const t = now();
    await ctx.close();
    ctx = await newContext(b);
    page = await ctx.newPage();
    contexts.push(now() - t);
  }
  for (let i = 0; i < 50; i++) {
    const t = now();
    await page.goto(`${base}/bench.html`);
    await expectText(page, 'h1', 'Sign in');
    navs.push(now() - t);
  }
  for (let i = 0; i < 50; i++) {
    const t = now();
    await click(page, '#go');
    clicks.push(now() - t);
  }
  console.log('warm context: close + new   ' + stats(contexts));
  console.log('navigate + assert           ' + stats(navs));
  console.log('click                       ' + stats(clicks));
  await b.close();
} else if (mode === 'one') {
  const b = await launch();
  const page = await (await newContext(b)).newPage();
  await page.goto(`${base}/bench.html`);
  await expectText(page, 'h1', 'Sign in');
  await b.close();
} else {
  const b = await launch();
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < 50) await testCase(b, next++);
  }));
  await b.close();
}
