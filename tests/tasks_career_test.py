import asyncio, json
from playwright.async_api import async_playwright
URL='http://localhost:8765/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width':393,'height':852}, accept_downloads=True, permissions=['clipboard-read','clipboard-write'], timezone_id='Asia/Jerusalem')
        page = await ctx.new_page(); errs=[]; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill('משפט בדיקה ארוך 12345'); await pw.nth(1).fill('משפט בדיקה ארוך 12345')
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_timeout(400)
        await page.goto(URL+'#/settings/data'); await page.set_input_files('#seed-file', 'tests/fixture-seed.json'); await page.click('.sheet button.btn:has-text("ייבוא")'); await page.wait_for_timeout(900)
        # tasks
        await page.goto(URL+'#/tasks?view=all'); await page.wait_for_timeout(400)
        n_all = await page.locator('.row').count()
        await page.click('text=משימה חדשה'); await page.fill('.sheet input[placeholder="מה צריך לעשות?"]', 'לבדוק תלוש שכר')
        await page.evaluate("document.querySelector('.sheet input[type=date]').value = new Date().toISOString().slice(0,10)")
        await page.click('.sheet button:has-text("הוספת תת־משימה")'); await page.fill('.sheet .flex input:not([type=checkbox])', 'להוריד מהפורטל')
        await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(500)
        await page.goto(URL+'#/tasks?view=today'); await page.wait_for_timeout(400)
        today_has = await page.locator('text=לבדוק תלוש שכר').count()
        await page.screenshot(path='tests/shots/16-tasks.png', full_page=True)
        # toggle a milestone from the tasks list
        await page.goto(URL+'#/tasks?view=all'); await page.wait_for_timeout(300)
        ms = page.locator('.row', has_text='הכנת קייס').first
        await ms.locator('input[type=checkbox]').check(); await page.wait_for_timeout(500)
        done_in_goal = await page.evaluate("import('./js/data/store.js').then(s => s.get('goals','g-2').milestones.find(m=>m.title.includes('קייס')).done)")
        # ICS
        async with page.expect_download() as dl: 
            await page.click('button:has-text("ייצוא ללוח השנה")'); await page.click('.sheet button.btn:has-text("ייצוא")')
        ics = open(await (await dl.value).path(), encoding='utf-8').read()
        # career
        await page.goto(URL+'#/career'); await page.wait_for_timeout(400)
        await page.screenshot(path='tests/shots/17-career.png', full_page=True)
        await page.goto(URL+'#/career?tab=log'); await page.wait_for_timeout(300)
        await page.click('button:has-text("+ הישג")'); await page.fill('.sheet input[placeholder="מה עשיתי?"]', 'הובלתי השקת קמפיין ללקוח גדול')
        await page.fill('.sheet textarea[placeholder^="מה יצא"]', 'הלקוח הגדיל תקציב ב-20%'); await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(400)
        await page.goto(URL+'#/career?tab=talk'); await page.wait_for_timeout(300)
        await page.click('button:has-text("העתקת סיכום לשיחה")'); await page.wait_for_timeout(300)
        clip = await page.evaluate("navigator.clipboard.readText()")
        await page.screenshot(path='tests/shots/18-talk.png', full_page=True)
        await page.goto(URL+'#/career?tab=overview'); await page.wait_for_timeout(300)
        await page.click('button:has-text("תיעוד בקשה")'); await page.fill('.sheet input[placeholder="עם מי"]', 'רותם')
        await page.evaluate("document.querySelectorAll('.sheet input[type=date]')[1].value = '2027-01-17'"); await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(500)
        follow = await page.evaluate("import('./js/data/store.js').then(s => s.all('tasks').filter(t=>t.title.includes('מעקב')).map(t=>t.dueDate))")
        await page.goto(URL+'#/career?tab=opps'); await page.wait_for_timeout(300)
        await page.click('button:has-text("הזדמנות חדשה")'); await page.fill('.sheet input[placeholder="חברה"]', 'חברה לדוגמה'); await page.click('.sheet button[type=submit]'); await page.wait_for_timeout(500)
        table = await page.locator('table').count()
        await page.screenshot(path='tests/shots/19-opps.png', full_page=True)
        await page.goto(URL+'#/home'); await page.wait_for_timeout(400)
        home_tasks = await page.locator('text=משימות קרובות').count()
        ov = []
        for r in ['tasks','career','career?tab=talk','career?tab=opps','career?tab=log','home','goals']:
            await page.goto(URL+'#/'+r); await page.wait_for_timeout(250)
            w = await page.evaluate('document.documentElement.scrollWidth'); 
            if w > 393: ov.append((r,w))
        print(json.dumps({'items_all': n_all, 'today_has_task': today_has, 'milestone_done_in_goal': done_in_goal, 'ics_ok': ics.startswith('BEGIN:VCALENDAR') and 'VEVENT' in ics, 'ics_events': ics.count('BEGIN:VEVENT'),
          'clip_has_achievement': 'הובלתי השקת קמפיין' in clip, 'followup_task': follow, 'compare_table': table, 'home_tasks_widget': home_tasks, 'overflow': ov, 'errors': errs[:5]}, ensure_ascii=False, indent=1))
        await b.close()
asyncio.run(main())
