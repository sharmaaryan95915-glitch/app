// End-to-end walkthrough of the Credit Paisa app (web build) in a phone viewport.
const { chromium } = require('playwright');

const BASE = process.env.APP_URL || 'http://localhost:8081';
const OUT = process.argv[2] || '/tmp/claude-0/s/139340077280/scratchpad/shots';
const W = 390;
const H = 844;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'en-IN', isMobile: true, hasTouch: true });
  // Demo: no automatic listening after Saathi speaks (headless Chromium has no microphone).
  await ctx.addInitScript(() => localStorage.setItem('cp.handsFree', 'false'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 240)}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes(':8000/') && r.status() >= 400) errors.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`);
  });

  const step = async (name, fn) => {
    try {
      await fn();
      console.log('ok  ', name);
    } catch (e) {
      console.log('FAIL', name, '-', e.message.split('\n')[0]);
      await page.screenshot({ path: `${OUT}/FAIL-${name}.png` });
    }
  };
  const shot = async (name, tall = 0) => {
    await page.waitForTimeout(500);
    if (tall) await page.setViewportSize({ width: W, height: tall });
    await page.waitForTimeout(tall ? 600 : 0);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    if (tall) await page.setViewportSize({ width: W, height: H });
  };
  const click = (text, opts = {}) => page.getByText(text, { exact: true, ...opts }).first().click();
  const button = (name) => page.getByRole('button', { name, exact: true }).first().click();

  await step('language', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForURL(/\/language/);
    await click('English');
    await shot('01-language');
    await button('Continue');
  });
  await step('welcome', async () => {
    await page.waitForURL(/\/welcome/);
    await shot('02-welcome');
    await button('Get started');
  });
  const phone = '9' + String(Math.floor(100000000 + Math.random() * 899999999));
  await step('login', async () => {
    await page.waitForURL(/\/login/);
    await page.getByLabel('Mobile number').fill(phone);
    await shot('03-login');
    await button('Get OTP');
  });
  await step('otp', async () => {
    await page.waitForURL(/\/otp/);
    await page.getByText(/Demo mode: OTP is/).waitFor();
    await shot('04-otp');
    await page.getByText(/Demo mode: OTP is/).click();
    await page.waitForURL(/\/home/, { timeout: 15000 });
  });
  await step('home', async () => {
    await page.getByText('Loans for every need').waitFor();
    await shot('05-home');
    await shot('05-home-full', 1400);
  });
  await step('voice-start', async () => {
    await click('Business / Shop');
    await page.waitForURL(/\/voice/);
    await page.getByRole('button', { name: 'Play again' }).nth(1).waitFor({ timeout: 20000 });
    await page.waitForTimeout(6000);
    await shot('06-voice');
  });
  await step('voice-typed', async () => {
    await button('Type instead');
    const box = page.getByPlaceholder('Type your answer…');
    await box.fill('2 lakh');
    await box.press('Enter');
    await page.getByRole('button', { name: 'Play again' }).nth(2).waitFor({ timeout: 20000 });
    await page.waitForTimeout(4000);
    await shot('07-voice-typed');
    await button('Close');
    await page.waitForURL(/\/home/);
  });
  await step('home-continue', async () => {
    await page.getByText('Continue your application').waitFor({ timeout: 10000 });
    await shot('08-home-continue');
  });
  await step('form-loan', async () => {
    await page.goto(BASE + '/apply/loan', { waitUntil: 'networkidle' });
    await page.getByText('What is the loan for?').waitFor();
    await click('24 months');
    await shot('09-form-loan', 1300);
    await button('Next');
  });
  await step('form-personal', async () => {
    await page.getByText('Your full name').waitFor();
    const inputs = page.locator('input');
    await inputs.nth(0).fill('Ramesh Kumar');
    await inputs.nth(1).fill('34');
    await inputs.nth(2).fill('302001');
    await click('Male');
    await page.waitForTimeout(1200);
    await shot('10-form-personal', 1100);
    await button('Next');
  });
  await step('form-work', async () => {
    await page.getByText('What work do you do?').waitFor();
    await click('Shop / Business owner');
    await click('Kirana / Retail shop');
    const inputs = page.locator('input');
    await inputs.nth(0).fill('6');
    await inputs.nth(1).fill('45000');
    await click('UPI');
    await page.getByRole('button', { name: 'Yes', exact: true }).nth(0).click();
    await page.getByRole('button', { name: 'No', exact: true }).nth(1).click();
    await shot('11-form-work', 1900);
    await button('Next');
  });
  await step('form-credit', async () => {
    await page.getByText('Your CIBIL / credit score').waitFor();
    await click('₹0');
    await click('700 – 749');
    await page.getByRole('button', { name: 'No', exact: true }).nth(0).click();
    await page.getByRole('button', { name: 'Yes', exact: true }).nth(1).click();
    await shot('12-form-credit', 1350);
    await button('Next');
  });
  await step('review', async () => {
    await page.getByText('Check your details').waitFor();
    await page.getByText(/I agree to share these details/).click();
    await shot('13-review', 2300);
    await button('Show my loan offers');
    await page.waitForURL(/\/offers\//, { timeout: 20000 });
  });
  await step('offers', async () => {
    await page.getByText('Best match').waitFor({ timeout: 15000 });
    await shot('14-offers');
    await shot('14-offers-full', 2600);
    await page.getByRole('button', { name: 'Full details' }).first().click();
    await shot('15-offer-details');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if (await page.getByLabel('Close').count()) await page.getByLabel('Close').first().click().catch(() => {});
    await page.getByRole('button', { name: /^Apply on / }).first().click();
    await page.getByText(/^You're going to/).waitFor();
    await shot('16-leaving');
    await button('Cancel');
  });
  await step('loans', async () => {
    await page.goto(BASE + '/loans', { waitUntil: 'networkidle' });
    await page.getByText(/^Ref /).first().waitFor();
    await shot('17-loans');
  });
  await step('help', async () => {
    await page.goto(BASE + '/help', { waitUntil: 'networkidle' });
    await page.getByText('Common questions').waitFor();
    await click('Does Credit Paisa charge any fee?');
    await shot('18-help', 2300);
  });
  await step('profile', async () => {
    await page.goto(BASE + '/profile', { waitUntil: 'networkidle' });
    await page.getByText('Privacy & data').waitFor();
    await shot('19-profile', 1900);
  });
  await step('emi', async () => {
    await page.goto(BASE + '/emi', { waitUntil: 'networkidle' });
    await page.getByText('Your monthly EMI').waitFor();
    await shot('20-emi', 1350);
  });
  await step('lenders', async () => {
    await page.goto(BASE + '/lenders', { waitUntil: 'networkidle' });
    await page.getByText(/RBI-regulated lenders/).first().waitFor();
    await shot('21-lenders');
  });
  await step('notifications', async () => {
    await page.goto(BASE + '/notifications', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await shot('22-notifications');
  });
  await step('ticket', async () => {
    await page.goto(BASE + '/tickets/new', { waitUntil: 'networkidle' });
    await click('Problem with a lender');
    await page.getByPlaceholder('In a few words').fill('Lender asked me for an upfront fee');
    await page.getByPlaceholder(/What happened\?/).fill('Someone called me saying they are from the lender and asked for a processing fee on UPI before the loan. Is this real?');
    await shot('23-ticket-new');
    await button('Submit');
    await page.waitForURL(/\/tickets\/[^n]/, { timeout: 15000 });
    await page.getByText(/registered/).waitFor();
    await shot('24-ticket');
  });
  await step('chat', async () => {
    await page.goto(BASE + '/chat', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Play again' }).first().waitFor({ timeout: 20000 });
    const box = page.getByPlaceholder('Type a message…');
    await box.fill('Is my data safe with you?');
    await box.press('Enter');
    await page.getByRole('button', { name: 'Play again' }).nth(1).waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await shot('25-chat');
  });
  await step('hindi', async () => {
    await page.goto(BASE + '/language?from=profile', { waitUntil: 'networkidle' });
    await click('हिन्दी');
    await page.getByRole('button', { name: 'आगे बढ़ें' }).click();
    await page.goto(BASE + '/home', { waitUntil: 'networkidle' });
    await page.getByText('हर ज़रूरत के लिए लोन').waitFor({ timeout: 8000 }).catch(() => {});
    await shot('26-home-hi');
    await page.goto(BASE + '/voice', { waitUntil: 'networkidle' });
    await page.waitForTimeout(7000);
    await shot('27-voice-hi');
  });

  console.log('\nphone used:', phone);
  console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no errors');
  await browser.close();
})();
