import asyncio, json
from playwright.async_api import async_playwright
URL='http://localhost:8765/'
JSON_ANSWER = '''המסמך המאוחד
שנה של עצמאות.

```json
{"format":"project30-seed","v":1,"settings":{"priorities":["שיחת שכר","תקציב","אימון"]},
 "goals":[{"name":"עצמאות כלכלית","why":"חופש","category":"כספים","priority":1,"status":"active","targetDate":"2027-12-31","metricSource":"none","milestones":[{"title":"לצאת מהמינוס","date":"2027-06-30"}]},
          {"name":"קרן ביטחון","priority":2,"metricSource":"emergency_fund","targetValue":5000,"baseline":0,"targetDate":"bad-date","milestones":[]}]}
```'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width':393,'height':852}, permissions=['clipboard-read','clipboard-write'])
        page = await ctx.new_page(); errs=[]; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill('משפט בדיקה ארוך 12345'); await pw.nth(1).fill('משפט בדיקה ארוך 12345')
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_timeout(500)
        await page.goto(URL+'#/goals/doc'); await page.wait_for_selector('text=מחשבה מהירה')
        await page.fill('textarea', 'לחסוך לטיסה לפרנקפורט'); await page.click('button:has-text("שמירה")'); await page.wait_for_timeout(400)
        await page.click('text=טיוטה חדשה'); await page.wait_for_selector('textarea')
        await page.fill('input[aria-label=כותרת]', 'כיוון כספי')
        ta = page.locator('textarea'); await ta.click(); await page.keyboard.type('שורה ראשונה של מחשבות')
        await page.evaluate("import('./js/data/store.js').then(s => s.emit())"); await page.wait_for_timeout(200)
        await page.keyboard.type(' והמשך')
        focus_kept = await page.evaluate("document.activeElement && document.activeElement.tagName")
        await page.wait_for_timeout(1300)
        await page.screenshot(path='tests/shots/11-doc-editor.png')
        saved = await page.evaluate("import('./js/data/store.js').then(s => s.all('docs').filter(d=>d.type==='draft').map(d=>[d.title,d.body]))")
        await page.goto(URL+'#/goals/doc'); await page.wait_for_timeout(500)
        vers = await page.evaluate("import('./js/data/store.js').then(s => s.all('docs').filter(d=>d.type==='draft')[0].versions.length)")
        await page.screenshot(path='tests/shots/12-doc-hub.png', full_page=True)
        await page.click('text=איגוד לטקסט אחד'); await page.wait_for_selector('.sheet.open textarea[readonly]')
        bundle = await page.input_value('.sheet textarea[readonly]')
        await page.screenshot(path='tests/shots/13-bundle.png', full_page=True)
        await page.click('.sheet button[aria-label=סגירה]'); await page.wait_for_timeout(400)
        await page.click('text=הדבקת התוצר מ-ChatGPT'); await page.fill('.sheet textarea', JSON_ANSWER)
        await page.click('.sheet button.btn.block'); await page.wait_for_selector('text=תצוגה מקדימה לפני החלה')
        await page.screenshot(path='tests/shots/14-apply-preview.png', full_page=True)
        await page.click('text=אישור והחלה'); await page.wait_for_timeout(800)
        goals = await page.evaluate("import('./js/data/store.js').then(s => s.all('goals').map(g=>[g.name,g.priority,g.metricSource,g.targetDate,g.milestones.length]))")
        prios = await page.evaluate("import('./js/data/store.js').then(s => s.settings().priorities)")
        master = await page.evaluate("import('./js/data/store.js').then(s => !!s.get('docs','master'))")
        print(json.dumps({'focus_kept': focus_kept, 'saved': saved, 'versions_after_leave': vers, 'bundle_has_prompt': 'project30-seed' in bundle, 'bundle_has_draft': 'שורה ראשונה של מחשבות והמשך' in bundle, 'bundle_has_thought': 'פרנקפורט' in bundle,
          'goals': goals, 'prios': prios, 'master_saved': master, 'errors': errs}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
