# Import screen: a bank row that matches a manual entry is merged (not duplicated),
# a second import of the same file adds nothing, and undo restores the manual entry.
import asyncio, sys, json
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(name, ok, extra=''): results.append(('ok' if ok else 'FAIL', name, extra))
CSV = 'תאריך,תיאור,בחובה,בזכות\n11/12/2026,סופר השכונה בע"מ,87.50,\n12/12/2026,מאפייה,20.00,\n'

async def main():
    open('/tmp/merge-test.csv', 'w', encoding='utf-8').write(CSV)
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
        await page.evaluate("""import('./js/data/store.js').then((s) => s.put('transactions', { id: 'man1', kind: 'expense', amount: 87.5, merchant: 'סופר שכונה', date: '2026-12-10', categoryId: s.all('categories')[0].id, methodId: s.all('methods').find((m) => m.type === 'debit').id, source: 'manual', note: 'חלב ולחם', createdAt: 1 }))""")
        count = lambda: page.evaluate("import('./js/data/store.js').then(s => s.all('transactions').length)")
        n0 = await count()
        man_before = await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(s.get('transactions','man1')))")

        async def run_import():
            await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400)
            await page.set_input_files('#imp-file', '/tmp/merge-test.csv'); await page.wait_for_timeout(500)
            await page.wait_for_timeout(300)
            if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה')
            await page.wait_for_timeout(500)
        await run_import()
        check('preview shows the match with the manual entry', await page.locator('text=תואם להזנה ידנית').count() == 1)
        check('preview summary counts one merge', await page.locator('text=ימוזגו עם הזנות ידניות').count() >= 1)
        await page.screenshot(path='tests/shots/import-merge.png', full_page=True)
        await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        n1 = await count()
        check('only the new row was added (merge did not duplicate)', n1 == n0 + 1, f'{n0} → {n1}')
        man = json.loads(await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(s.get('transactions','man1')))"))
        check('merged entry keeps note and category, gains bank details', man['note'] == 'חלב ולחם' and man.get('importedMerchant') == 'סופר השכונה בע"מ' and man.get('fingerprint'), json.dumps({k: man.get(k) for k in ['note', 'importedMerchant', 'source']}, ensure_ascii=False))
        await run_import()
        fresh = await page.locator('.stack .between:has-text("חדשות") >> text="0"').count()
        check('re-importing the same file adds nothing', fresh == 1)
        # undo the first import from the list of recent imports
        await page.click('.row button:has-text("ביטול") >> nth=0'); await page.click('.sheet button.danger, dialog button.danger, button.btn.danger >> nth=0'); await page.wait_for_timeout(900)
        n2 = await count()
        man_after = await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(s.get('transactions','man1')))")
        check('undo removes the imported row', n2 == n0, f'{n2} vs {n0}')
        a, b2 = json.loads(man_before), json.loads(man_after)
        diff = {k: (a.get(k), b2.get(k)) for k in set(a) | set(b2) if k != "updatedAt" and a.get(k) != b2.get(k)}
        check("undo restores the manual entry exactly", not diff, json.dumps(diff, ensure_ascii=False))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed"); sys.exit(1 if fails else 0)
asyncio.run(main())
