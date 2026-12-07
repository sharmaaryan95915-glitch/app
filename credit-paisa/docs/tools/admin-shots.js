// Screenshots of the admin console (vite preview on :4173). Usage: node admin-shots.js <outdir> <route>[=name] ...
const { chromium } = require('playwright');
const BASE = process.env.ADMIN_URL || 'http://localhost:4173';
const OUT = process.argv[2];
const routes = process.argv.slice(3);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DSF || 1), locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text().slice(0, 300)));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => r.url().includes('/api/') && r.status() >= 400 && errors.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`));
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' });
  if (routes.includes('login')) await page.screenshot({ path: `${OUT}/admin-login.png` });
  await page.getByLabel('Work email').fill(process.env.ADMIN_EMAIL || 'admin@creditpaisa.example');
  await page.getByLabel('Password', { exact: true }).fill('Demo@12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  for (const spec of routes.filter((r) => r !== 'login')) {
    const [route, name = route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'overview'] = spec.split('=');
    try {
      await page.goto(BASE + route, { waitUntil: 'networkidle' });
      await page.waitForTimeout(900);
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: 1440, height: Math.min(Math.max(h, 900), 4000) });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/admin-${name}.png` });
      await page.setViewportSize({ width: 1440, height: 900 });
      console.log('ok  ', route);
    } catch (e) {
      console.log('FAIL', route, e.message.split('\n')[0]);
    }
  }
  console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no errors');
  await browser.close();
})();
