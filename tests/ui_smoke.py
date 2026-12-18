import asyncio, json, sys
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
errors = []
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='he-IL', timezone_id='Asia/Jerusalem')
        page = await ctx.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(URL)
        await page.wait_for_selector('text=ברוך הבא')
        await page.screenshot(path='tests/shots/01-welcome.png')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]')
        await pw.nth(0).fill('משפט בדיקה ארוך 12345')
        await pw.nth(1).fill('משפט בדיקה ארוך 12345')
        await page.click('text=יצירת מפתח הצפנה')
        await page.wait_for_selector('.recovery', timeout=20000)
        rk = await page.inner_text('.recovery')
        await page.screenshot(path='tests/shots/02-recovery.png')
        await page.check('input[type=checkbox]')
        await page.click('text=שמרתי את המפתח')
        await page.wait_for_selector('text=אין עדיין מספיק נתונים לחישוב')
        await page.goto(URL + '#/settings/data'); await page.wait_for_selector('text=טעינת נתוני ניסיון')
        await page.click('text=טעינת נתוני ניסיון')
        await page.wait_for_selector('.fin .amount, .fin .fin-missing')
        await page.wait_for_timeout(500)
        await page.screenshot(path='tests/shots/03-home.png', full_page=True)
        for i, r in enumerate(['fin', 'fin/budget', 'fin/tx', 'fin/flow', 'fin/commit', 'fin/afford', 'fin/import', 'goals', 'more', 'settings/general', 'backup', 'settings/security', 'settings/sync', 'trash', 'log']):
            await page.goto(URL + '#/' + r); await page.wait_for_timeout(350)
            await page.screenshot(path=f'tests/shots/r{i:02d}-{r.replace("/", "_")}.png', full_page=True)
        # quick add
        await page.goto(URL + '#/home'); await page.wait_for_timeout(300)
        await page.click('.tabbar .add')
        await page.wait_for_selector('.menu-sheet.open'); await page.click('.menu-sheet .mrow >> nth=0')
        await page.wait_for_selector('.sheet.open input.amount')
        await page.fill('.sheet.open input.amount', '37.5')
        await page.fill('.sheet input[list=merchants-dl]', 'קיוסק בדיקה')
        await page.click('.sheet .chip >> nth=0')
        await page.screenshot(path='tests/shots/04-quickadd.png')
        await page.click('.sheet button[type=submit]')
        await page.wait_for_timeout(700)
        await page.goto(URL + '#/fin/tx'); await page.wait_for_timeout(300)
        found = await page.locator('text=קיוסק בדיקה').count()
        # persistence after reload (auto-lock on: unlock with the phrase)
        await page.reload(); await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        await page.fill('input[type=password]', 'משפט בדיקה ארוך 12345'); await page.click('button[type=submit]')
        await page.wait_for_selector('#main', timeout=20000)
        await page.goto(URL + '#/fin/tx'); await page.wait_for_timeout(500)
        found2 = await page.locator('text=קיוסק בדיקה').count()
        # afford check
        await page.goto(URL + '#/fin/afford'); await page.wait_for_timeout(300)
        await page.fill('.amount-big', '250'); await page.wait_for_selector('.verdict3')
        await page.screenshot(path='tests/shots/05-afford.png', full_page=True)
        verdict = await page.locator('.verdict3 .v-title').inner_text()
        # lock & unlock with recovery key
        await page.goto(URL + '#/settings/security'); await page.click('button:has-text("נעילה עכשיו")')
        await page.wait_for_selector('text=פתיחת הנתונים')
        await page.fill('input[type=password]', 'wrong pass')
        await page.click('button[type=submit]'); await page.wait_for_selector('text=הביטוי הסודי שגוי', timeout=20000)
        await page.click('text=שכחתי - שימוש במפתח השחזור')
        await page.fill('form input:not([readonly])', rk)
        await page.click('button[type=submit]')
        await page.wait_for_selector('.fin', timeout=20000)
        # check IndexedDB holds no plaintext
        raw = await page.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('project30'); q.onsuccess = () => r(q.result); });
          const all = await new Promise(r => { const q = db.transaction('records').objectStore('records').getAll(); q.onsuccess = () => r(q.result); });
          return JSON.stringify(all); }""")
        plaintext_leak = any(s in raw for s in ['קיוסק', 'ניסיון', '37.5', 'merchant'])
        # desktop
        await page.set_viewport_size({'width': 1366, 'height': 900})
        await page.goto(URL + '#/home'); await page.wait_for_timeout(500)
        await page.screenshot(path='tests/shots/06-desktop-home.png')
        await page.goto(URL + '#/fin/budget'); await page.wait_for_timeout(400)
        await page.screenshot(path='tests/shots/07-desktop-budget.png')
        # horizontal overflow check on mobile
        await page.set_viewport_size({'width': 393, 'height': 852})
        overflow = []
        for r in ['home', 'fin/budget', 'fin/tx', 'fin/flow', 'goals', 'settings/general']:
            await page.goto(URL + '#/' + r); await page.wait_for_timeout(300)
            w = await page.evaluate('document.documentElement.scrollWidth')
            if w > 393: overflow.append((r, w))
        print(json.dumps({'tx_saved': found, 'tx_after_reload': found2, 'afford_verdict': verdict, 'plaintext_in_indexeddb': plaintext_leak, 'h_overflow': overflow, 'console_errors': errors[:20]}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
