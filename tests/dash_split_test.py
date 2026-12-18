import asyncio, json
from playwright.async_api import async_playwright
URL='http://localhost:8765/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); page = await (await b.new_context(viewport={'width':393,'height':852}, timezone_id='Asia/Jerusalem')).new_page()
        errs=[]; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill('משפט בדיקה ארוך 12345'); await pw.nth(1).fill('משפט בדיקה ארוך 12345')
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_timeout(400)
        await page.goto(URL+'#/settings/data'); await page.click('text=טעינת נתוני ניסיון'); await page.wait_for_timeout(500)
        await page.evaluate("""import('./js/data/store.js').then(async s => { const T = []; const d = (m, day) => `2026-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
          let i = 0; for (const m of [9,10,11,12]) for (const [mer, cat, a] of [['סופר לדוגמה','demo-c-food',420],['בית קפה','demo-c-out',180],['שונות','demo-c-misc',90]]) T.push({id:'h'+(i++), kind:'expense', amount:a+m, merchant:mer, date:d(m,10), methodId: i%2?'demo-m-credit':'demo-m-debit', viaCard: i%2===1, categoryId:cat});
          await s.putMany('transactions', T); })""")
        await page.goto(URL+'#/fin/dash'); await page.wait_for_timeout(500)
        await page.screenshot(path='tests/shots/20-dash.png', full_page=True)
        w = await page.evaluate('document.documentElement.scrollWidth')
        # split in quick add
        await page.click('.tabbar .add'); await page.click('.menu-sheet .mrow >> nth=0'); await page.wait_for_selector('.sheet.open input.amount')
        await page.fill('.sheet input.amount', '900'); await page.fill('.sheet input[list=merchants-dl]', 'העברה לשותף')
        await page.click('.sheet summary'); await page.select_option('.sheet select:not([aria-label])', 'reimbursement') if False else None
        await page.click('.sheet button:has-text("פיצול לכמה קטגוריות")'); await page.wait_for_timeout(200)
        sels = page.locator('.sheet .flex select'); await sels.nth(0).select_option('demo-c-bills'); await sels.nth(1).select_option('demo-c-food')
        await page.screenshot(path='tests/shots/21-split.png', full_page=True)
        await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(600)
        r = await page.evaluate("import('./js/data/store.js').then(s => s.all('transactions').filter(t=>t.merchant==='העברה לשותף').map(t=>t.splits))")
        print(json.dumps({'overflow_width': w, 'splits': r, 'errors': errs[:5]}, ensure_ascii=False))
        await b.close()
asyncio.run(main())
