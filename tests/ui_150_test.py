# 1.5.0 UI: knowledge card with a simulator, "always / only this time" when changing a category,
# home with one primary and up to two secondary recommendations, the breakdown in agorot.
import asyncio, sys, json
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'; PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(n, ok, extra=''): results.append(('ok' if ok else 'FAIL', n, extra))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 393, 'height': 852}, locale='he-IL', timezone_id='Asia/Jerusalem'); page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        hosts = set(); page.on('request', lambda r: hosts.add(r.url.split('/')[2]))
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא'); await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000); await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_selector('#main', timeout=20000)
        await page.goto(URL + '#/settings/data'); await page.click('text=טעינת נתוני ניסיון'); await page.wait_for_timeout(800)
        # knowledge
        await page.goto(URL + '#/suggest'); await page.wait_for_timeout(600)
        await page.click('summary:has-text("ידע קצר")'); await page.click('.erow:has-text("ריבית על מינוס")'); await page.wait_for_timeout(400)
        check('knowledge card opens with its source and review date', await page.locator('.sheet.open:has-text("נבדק ב-18.12.2026")').count() == 1)
        out0 = await page.locator('.sheet.open .notice').inner_text()
        check('no rate typed: no invented number', 'להזין' in out0, out0)
        rate = page.locator('.sheet.open input[aria-label^="ריבית שנתית"]'); await rate.fill('12'); await page.wait_for_timeout(200)
        out1 = await page.locator('.sheet.open .notice').inner_text()
        check('3,000 at 12% for 30 days = 29.59 (hand-computed)', '29.59' in out1, out1)
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        # always / only this time
        tid = await page.evaluate("""import('./js/data/store.js').then(s => { const t = s.all('transactions').find(x => x.merchant && x.categoryId && x.kind === 'expense'); return t.id; })""")
        cats = json.loads(await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(s.all('categories').map(c => c.id)))"))
        await page.evaluate(f"Promise.all([import('./js/data/store.js'), import('./js/screens/quickadd.js')]).then(([s, q]) => q.quickAdd(s.get('transactions', '{tid}')))"); await page.wait_for_timeout(500)
        cur = await page.evaluate(f"import('./js/data/store.js').then(s => s.get('transactions', '{tid}').categoryId)")
        other = [c for c in cats if c != cur][0]
        await page.select_option('.sheet.open select >> nth=0', other); await page.wait_for_timeout(200)
        check('changing a known merchant asks: always or only this time', await page.locator('.sheet.open .field:has-text("לבית העסק הזה")').is_visible())
        await page.click('.sheet.open .seg button:has-text("רק הפעם")'); await page.click('.sheet.open button[type=submit]'); await page.wait_for_timeout(700)
        rules = await page.evaluate("import('./js/data/store.js').then(s => s.all('rules').length)")
        check('"only this time" teaches no rule', rules == 0, str(rules))
        # home
        await page.goto(URL + '#/home'); await page.wait_for_timeout(700)
        # decision 18.12: one "next step" line (an action, or a calm "nothing"), actions and information kept apart
        n_next = await page.locator('.next-step').count()
        calm = await page.locator('.next-step.calm').count()
        n_more = await page.locator('section[aria-labelledby="h-att"] .hrow').count()
        info_dots = await page.locator('section[aria-labelledby="h-ins"] .dot-i').count()
        check('home: one next-step line; no "nothing to do" next to other actions; information has no action markers', n_next == 1 and not (calm and n_more) and n_more <= 3 and info_dots == 0, json.dumps([n_next, calm, n_more, info_dots]))
        check('home explains the number with two figures: the balance and what leaves it until the salary', await page.locator('.fin .fin-pair .cell').count() == 2 and await page.locator('.fin:has-text("ירד עד המשכורת")').count() == 1)
        await page.click('.fin button:has-text("איך זה חושב")'); await page.wait_for_timeout(600)
        txt = await page.locator('.sheet.open').inner_text()
        check('breakdown in agorot and the habits scenario kept separate', '.' in txt and 'תרחיש נפרד' in txt)
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        # undo after a newer edit: the edited record is kept and reported
        open('/tmp/u150.csv', 'w', encoding='utf-8').write('תאריך,תיאור,בחובה,בזכות\n16/12/2026,ספר,55.00,\n17/12/2026,קפה,12.00,\n')
        await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(400); await page.set_input_files('#imp-file', '/tmp/u150.csv'); await page.wait_for_timeout(700)
        if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה'); await page.wait_for_timeout(500)
        await page.click('.card button.btn:text-is("ייבוא")'); await page.wait_for_timeout(900)
        await page.wait_for_timeout(5200)
        res = json.loads(await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/screens/import.js')]).then(async ([s, im]) => {
          const b = s.settings().imports[0].id; const t = s.all('transactions').find(x => x.importBatch === b && x.merchant === 'ספר');
          await s.put('transactions', { ...t, note: 'עריכה אחרי הייבוא' });
          const r = await im.undoImport(b); const kept = s.get('transactions', t.id);
          return JSON.stringify({ r, kept: !!kept && !kept.trashedAt && kept.note });
        })"""))
        check('undo does not overwrite an edit made after the import; it reports it', res['r']['conflicts'] and res['kept'] == 'עריכה אחרי הייבוא' and res['r']['removed'] == 1, json.dumps(res, ensure_ascii=False))
        check('no request leaves the device (no AI service, no analytics)', hosts <= {'localhost:8765'}, ', '.join(sorted(hosts)))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    f = [r for r in results if r[0] == 'FAIL']; print(f"\n{len(results) - len(f)} passed, {len(f)} failed"); sys.exit(1 if f else 0)
asyncio.run(main())
