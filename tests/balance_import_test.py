# 1.4.1: importing a bank file with a balance column updates the balance (as of the file's last day),
# movements in the file are not subtracted again, the home label says so, and undo removes it.
import asyncio, sys, json
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(name, ok, extra=''): results.append(('ok' if ok else 'FAIL', name, extra))
CSV = 'תאריך,תיאור,בחובה,בזכות,היתרה בש"ח\n17/12/2026,מאפייה,20.00,,4980.00\n16/12/2026,סופר השכונה,100.00,,5000.00\n15/12/2026,העברה מחבר,,100.00,5100.00\n'
# overlaps the first file (16-17) and adds 18.12; has the bank's own "as of" block
CSV2 = 'בנק לאומי | תנועות בחשבון\n\nיתרה,מסגרת האשראי,תאריך נכונות\n"₪ 4,930.00","₪ 10,000.00",2026-12-18 12:05:00\n* כולל תנועות היום\n\nתאריך,תיאור,בחובה,בזכות,היתרה בש"ח\n18/12/2026,קפה,50.00,,4930.00\n17/12/2026,מאפייה,20.00,,4980.00\n16/12/2026,סופר השכונה,100.00,,5000.00\n'
MAX = 'תאריך עסקה,שם בית העסק,סכום חיוב\n17/12/2026,ספרים,80\n'

async def main():
    open('/tmp/bal-test.csv', 'w', encoding='utf-8').write(CSV)
    open('/tmp/bal-test2.csv', 'w', encoding='utf-8').write(CSV2)
    open('/tmp/max-test.csv', 'w', encoding='utf-8').write(MAX)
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
        # an old typed balance, 5 days ago
        await page.evaluate("import('./js/data/store.js').then(async s => { for (const a of s.all('anchors')) await s.put('anchors', { ...a, trashedAt: Date.now() }); await s.put('anchors', { id: 'old', amount: 777, at: Date.now() - 5*86400000 }); })")
        await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400)
        await page.set_input_files('#imp-file', '/tmp/bal-test.csv'); await page.wait_for_timeout(500)
        await page.wait_for_timeout(300)
        if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה')
        await page.wait_for_timeout(500)
        box = page.locator('text=לעדכן את יתרת העו״ש לפי הקובץ')
        check('preview offers the balance from the file', await box.count() == 1)
        check('the offered balance is the last one in the file', await page.locator('label.check:has-text("4,980")').count() == 1)
        await page.screenshot(path='tests/shots/import-balance.png', full_page=True)
        await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        info = json.loads(await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/core/finance.js'), import('./js/core/dates.js')]).then(([s, F, D]) => {
          const st = s.snapshot ? s.snapshot() : null;
          const anchors = s.all('anchors'); const a = anchors.sort((x, y) => y.at - x.at)[0];
          const state = { settings: s.settings(), transactions: s.all('transactions'), anchors: s.all('anchors'), methods: s.all('methods'), recurring: s.all('recurring'), commitments: s.all('commitments'), categories: s.all('categories'), budgets: {}, marks: {} };
          const eb = F.estimatedBalance(state, D.todayISO());
          const imp = s.all('transactions').filter(t => t.source === 'import');
          const tz = state.settings.timezone, today = D.todayISO();
          const counted = state.transactions.filter(t => { const e = F.bankEffect(t, state); return e && e.date <= today && !F.includedInAnchor(t, a, tz); });
          const expect = Math.round((4980 + counted.reduce((x, t) => x + F.bankEffect(t, state).amount, 0)) * 100) / 100;
          return JSON.stringify({ a, eb: eb.balance, expect, countedFromFile: counted.filter(t => t.source === 'import').length, inc: imp.map(t => t.bankIncluded) });
        })"""))
        a = info['a']
        check('a balance from the file is saved, as of the last day', a['amount'] == 4980 and a.get('asOf') == '2026-12-17' and a.get('source') == 'import', json.dumps(a))
        check('every imported row is marked as inside the balance', all(info['inc']) and len(info['inc']) == 3, str(info['inc']))
        check('nothing from the file is subtracted again (only later entries are)', info['countedFromFile'] == 0 and info['eb'] == info['expect'], json.dumps({'eb': info['eb'], 'expect': info['expect'], 'fromFile': info['countedFromFile']}))
        await page.goto(URL + '#/home'); await page.wait_for_timeout(600)
        # 1.5.0 acceptance: exact dates and source labels live in "איך זה חושב?", not on the home screen
        check('home shows no technical source labels', await page.locator('.fin .src').count() == 0)
        await page.click('.fin button:has-text("איך זה חושב")'); await page.wait_for_timeout(600)
        label = await page.locator('.explain').first.inner_text()
        check('the breakdown says where the balance came from and when', 'מהבנק, נכון ל-17.12' in label, label[:200])
        check('the breakdown opens with all its parts', all([await page.locator(f'.explain h3:has-text("{t}")').count() == 1 for t in ['אפשר להוציא עד המשכורת', '1. יש עכשיו', 'חיובים שעוד לא ירדו', 'הוצאות צפויות', 'נקודת השפל']]))
        await page.screenshot(path='tests/shots/explain.png', full_page=True)
        await page.keyboard.press('Escape'); await page.wait_for_timeout(400)
        check('the breakdown closes', await page.locator('.sheet.open').count() == 0)
        await page.screenshot(path='tests/shots/home-after-balance.png')
        # re-import the same file: no new rows, but the balance can be refreshed alone
        await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400)
        await page.set_input_files('#imp-file', '/tmp/bal-test.csv'); await page.wait_for_timeout(500)
        await page.wait_for_timeout(300)
        if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה')
        await page.wait_for_timeout(500)
        check('re-import offers a balance-only update', await page.locator('button:has-text("עדכון היתרה מהקובץ")').count() == 1)
        # undo the import
        await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400)
        await page.click('.row button:has-text("ביטול") >> nth=0'); await page.click('.sheet button.danger, dialog button.danger, button.btn.danger >> nth=0'); await page.wait_for_timeout(900)
        left = json.loads(await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(s.all('anchors').map(a => a.id)))"))
        check('undo removes the balance from the file, the old one stays', left == ['old'], str(left))
        async def preview(path):
            await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400)
            await page.set_input_files('#imp-file', path); await page.wait_for_timeout(500)
            await page.wait_for_timeout(300)
            if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה')
            await page.wait_for_timeout(500)
        state_js = """Promise.all([import('./js/data/store.js'), import('./js/core/finance.js'), import('./js/core/dates.js')]).then(([s, F, D]) => {
          const state = { settings: s.settings(), transactions: s.all('transactions'), anchors: s.all('anchors'), methods: s.all('methods'), recurring: s.all('recurring'), commitments: s.all('commitments'), categories: s.all('categories'), budgets: {}, marks: {} };
          const a = F.currentAnchor(state); const tz = state.settings.timezone, today = D.todayISO();
          const counted = state.transactions.filter(t => { const e = F.bankEffect(t, state); return e && e.date <= today && !F.includedInAnchor(t, a, tz); });
          return JSON.stringify({ a, eb: F.estimatedBalance(state, today).balance, fromFile: counted.filter(t => /import/.test(t.source || '')).length, other: Math.round(counted.filter(t => !/import/.test(t.source || '')).reduce((x, t) => x + F.bankEffect(t, state).amount, 0) * 100) / 100, n: state.transactions.length });
        })"""
        # several files on the same day: file 1 again, then an overlapping newer file, then a credit file
        await preview('/tmp/bal-test.csv'); await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        s1 = json.loads(await page.evaluate(state_js))
        await preview('/tmp/bal-test.csv')
        check('same file again: no new rows, balance-only update offered', await page.locator('button:has-text("עדכון היתרה מהקובץ")').count() == 1)
        await page.click('button:has-text("עדכון היתרה מהקובץ")'); await page.wait_for_timeout(900)
        s2 = json.loads(await page.evaluate(state_js))
        check('same file again: nothing added, balance unchanged', s2['n'] == s1['n'] and s2['eb'] == s1['eb'], json.dumps({'n': [s1['n'], s2['n']], 'eb': [s1['eb'], s2['eb']]}))
        await preview('/tmp/bal-test2.csv')
        check('overlapping file: only the new day is new', await page.locator('.stack .between:has-text("חדשות") >> text="1"').count() == 1)
        check('overlapping file: the bank summary (date and time) is used', await page.locator('label.check:has-text("12:05")').count() == 1 and await page.locator('label.check:has-text("לפי הבנק")').count() == 1)
        await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        s3 = json.loads(await page.evaluate(state_js))
        check('overlapping file: balance = the bank figure + only entries not in any file', s3['a']['amount'] == 4930 and s3['a']['asOf'] == '2026-12-18' and s3['a']['asOfTime'] == '12:05' and s3['fromFile'] == 0 and abs(s3['eb'] - (4930 + s3['other'])) < 0.01, json.dumps(s3))
        await preview('/tmp/max-test.csv')
        check('credit file: no balance offer', await page.locator('text=לעדכן את יתרת העו״ש').count() == 0)
        await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        s4 = json.loads(await page.evaluate(state_js))
        check('credit file: the balance is untouched', s4['a']['id'] == s3['a']['id'] and s4['eb'] == s3['eb'], json.dumps({'eb': [s3['eb'], s4['eb']]}))
        await preview('/tmp/bal-test.csv')
        check('older file after a newer one: balance not offered', await page.locator('text=וזה לפני היתרה ששמורה כבר').count() == 1)
        # a typed balance from today is newer than the file: the file must not overwrite it
        await page.evaluate("import('./js/data/store.js').then(s => s.put('anchors', { id: 'today', amount: 1, at: Date.parse('2026-12-18T12:40:00+02:00') }))")
        await preview('/tmp/bal-test2.csv')
        check('a file as of 12:05 does not replace a balance typed at 12:40', await page.locator('text=וזה לפני היתרה ששמורה כבר').count() == 1)
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed"); sys.exit(1 if fails else 0)
asyncio.run(main())
