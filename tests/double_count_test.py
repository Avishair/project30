# 1.4.1: manual entries and balance updates must not count an amount twice.
# Quick add asks "already out?" when the date is on/before the saved balance; the balance update
# requires an answer for every charge that was due since the previous balance.
import asyncio, sys, json
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(name, ok, extra=''): results.append(('ok' if ok else 'FAIL', name, extra))
EB = """Promise.all([import('./js/data/store.js'), import('./js/core/finance.js'), import('./js/core/dates.js')]).then(([s, F, D]) => {
  const state = { settings: s.settings(), transactions: s.all('transactions'), anchors: s.all('anchors'), methods: s.all('methods'), recurring: s.all('recurring'), commitments: s.all('commitments'), categories: s.all('categories'), budgets: {}, marks: Object.fromEntries(s.all('marks').map(m => [m.id, m])) };
  return F.estimatedBalance(state, D.todayISO()).balance; })"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, locale='he-IL', timezone_id='Asia/Jerusalem')
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_selector('#main', timeout=20000)
        await page.goto(URL + '#/settings/data'); await page.click('text=טעינת נתוני ניסיון'); await page.wait_for_timeout(800)
        # a balance typed a moment ago; only a debit method is used below
        await page.evaluate("import('./js/data/store.js').then(async s => { for (const a of s.all('anchors')) await s.put('anchors', { ...a, trashedAt: Date.now() }); for (const t of s.all('transactions')) await s.put('transactions', { ...t, trashedAt: Date.now() }); await s.put('anchors', { id: 'typed', amount: 1000, at: Date.now() - 60000 }); })")
        await page.goto(URL + '#/home'); await page.wait_for_timeout(500)
        b0 = await page.evaluate(EB)
        debit = await page.evaluate("import('./js/data/store.js').then(s => s.all('methods').find(m => m.type === 'debit').name)")
        async def add(amount, answer):
            await page.evaluate("import('./js/screens/quickadd.js').then(m => m.quickAdd())"); await page.wait_for_timeout(500)
            await page.fill('.sheet input.amount', str(amount))
            await page.click(f'.sheet .seg button:has-text("{debit}")'); await page.wait_for_timeout(200)
            shown = await page.locator('.sheet .field:has-text("כבר ירד מהחשבון?")').is_visible()
            await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(300)
            blocked = await page.locator('.sheet .notice.red:has-text("כבר ירד מהחשבון")').is_visible()
            if answer: await page.click(f'.sheet .seg button:has-text("{answer}")'); await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(700)
            return shown, blocked
        shown, blocked = await add(50, 'כן, כלול ביתרה')
        check('quick add asks when a debit entry is dated today, after the balance', shown)
        check('it cannot be saved without an answer', blocked)
        b1 = await page.evaluate(EB)
        check('answered "already out": not subtracted again', b1 == b0, f'{b0} → {b1}')
        await add(30, 'עוד לא ירד')
        b2 = await page.evaluate(EB)
        check('answered "not yet": subtracted once', b2 == b0 - 30, f'{b0} → {b2}')
        await page.screenshot(path='tests/shots/quickadd-inbal.png')
        # balance update with a fixed charge that was due since the previous balance
        await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/core/dates.js')]).then(async ([s, D]) => {
          const t = D.todayISO(); const bank = s.all('methods').find(m => m.type === 'bank').id;
          await s.put('anchors', { id: 'typed', amount: 1000, at: Date.now() - 3*86400000 });
          await s.put('recurring', { id: 'r-test', name: 'ועד בית בדיקה', kind: 'expense', amount: 250, day: +D.addDays(t, -1).slice(8, 10), everyMonths: 1, startDate: '2026-01-01', active: true, methodId: bank });
        })""")
        await page.evaluate("import('./js/screens/finance.js').then(m => m.updateBalance())"); await page.wait_for_timeout(500)
        check('balance update lists the charge that was due', await page.locator('.sheet:has-text("ועד בית בדיקה")').count() == 1)
        check('and the entry marked "not yet" earlier', await page.locator('.sheet .small:has-text("₪30")').count() == 1)
        await page.fill('.sheet input.amount', '700')
        await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(300)
        check('it cannot be saved until every charge is answered', await page.locator('.sheet .notice.red:has-text("נא לסמן לכל חיוב")').is_visible())
        await page.screenshot(path='tests/shots/update-balance.png')
        btns = page.locator('.sheet .seg button:has-text("כבר ירד")')
        for i in range(await btns.count()): await btns.nth(i).click()
        await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(800)
        check('after answering, the balance is saved', await page.locator('.sheet.open').count() == 0)
        f = json.loads(await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/core/finance.js'), import('./js/core/dates.js')]).then(([s, F, D]) => {
          const state = s.snapshot();
          const r = F.freeUntilSalary(state, D.todayISO(), { scenario: 'conservative' });
          return JSON.stringify({ rec: (r.events || []).filter(e => e.label === 'ועד בית בדיקה' && e.date === D.todayISO()).length, bal: r.balance });
        })"""))
        check('the charge marked "already out" is not counted again', f['rec'] == 0, json.dumps(f))
        check('the new balance stands alone: the earlier "not yet" entry, now answered "already out", is not subtracted', f['bal'] == 700, json.dumps(f))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed"); sys.exit(1 if fails else 0)
asyncio.run(main())
