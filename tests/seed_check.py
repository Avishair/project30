import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); page = await (await b.new_context(viewport={'width':393,'height':852}, timezone_id='Asia/Jerusalem')).new_page()
        errs=[]; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto('http://localhost:8765/'); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill('משפט בדיקה ארוך 12345'); await pw.nth(1).fill('משפט בדיקה ארוך 12345')
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_timeout(600)
        await page.goto('http://localhost:8765/#/settings/data'); await page.wait_for_timeout(300)
        await page.set_input_files('#seed-file', 'private/PRIVATE-project30-opening-data.json')
        await page.click('.sheet button.btn:has-text("ייבוא")'); await page.wait_for_timeout(1200)
        r = await page.evaluate("""async () => { const F = await import('./js/core/finance.js'); const s = await import('./js/data/store.js'); const st = s.snapshot();
          const t = '2026-12-15'; const fc = F.forecast(st, {today: t, horizon: '2027-01-04'}); const ps = F.plannedSurplus(st, t); const bs = F.budgetSummary(st, t);
          return {beforeSalary: fc.beforeSalary, surplus: ps, week: bs.week.allowance, cats: st.categories.length, goals: st.goals.length, overLimit: !!fc.overLimit}; }""")
        print(json.dumps(r, ensure_ascii=False)); await page.goto('http://localhost:8765/#/home'); await page.wait_for_timeout(500)
        await page.screenshot(path='tests/shots/09-seed-home.png', full_page=True)
        await page.goto('http://localhost:8765/#/goals'); await page.wait_for_timeout(400)
        await page.screenshot(path='tests/shots/10-seed-goals.png', full_page=True)
        print(errs); await b.close()
asyncio.run(main())
