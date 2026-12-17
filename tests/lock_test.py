# Auto-lock tests (synthetic vault, local only). Run from repo root with the app served on :8765.
import asyncio, sys, datetime
def at_ms(ms): return datetime.datetime.fromtimestamp(ms / 1000, tz=datetime.timezone.utc)
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(name, cond, extra=''):
    results.append(('ok' if cond else 'FAIL', name, extra))

META = """(key) => new Promise((res, rej) => { const r = indexedDB.open('project30'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('meta'); const g = tx.objectStore('meta').get(key); g.onsuccess = () => res(g.result === undefined ? null : (g.result && g.result.value !== undefined ? 'set' : 'set')); g.onerror = () => rej(g.error); }; r.onerror = () => rej(r.error); })"""

async def create_vault(page):
    await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
    await page.click('text=התחלה במכשיר הזה בלבד')
    pw = page.locator('input[type=password]')
    await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
    await page.click('text=יצירת מפתח הצפנה')
    await page.wait_for_selector('.recovery', timeout=20000)
    await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח')
    await page.wait_for_selector('#main', timeout=20000)

async def unlock(page):
    await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
    await page.fill('input[type=password]', PASS)
    await page.click('button[type=submit]')
    await page.wait_for_selector('#main', timeout=20000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, locale='he-IL', timezone_id='Asia/Jerusalem')
        page = await ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.clock.install()
        await create_vault(page)
        dek = await page.evaluate(META, 'dek')
        check('new vault: key is not stored on the device', dek is None, str(dek))

        # demo data with recognisable text
        await page.goto(URL + '#/settings/data'); await page.click('text=טעינת נתוני ניסיון'); await page.wait_for_timeout(800)

        await page.reload()
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        check('reload asks for the passphrase', True)
        user_focus = await page.evaluate("document.activeElement && document.activeElement.type")
        check('focus goes to the passphrase field', user_focus == 'password', str(user_focus))
        await unlock(page)

        # idle 4 minutes: still open; idle past 5 minutes: locked
        await page.clock.run_for(4 * 60 * 1000)
        check('not locked after 4 idle minutes', await page.locator('#main').count() == 1)
        await page.mouse.click(200, 400)  # activity resets the timer
        await page.clock.run_for(4 * 60 * 1000)
        check('activity postpones the lock', await page.locator('#main').count() == 1)
        await page.clock.run_for(70 * 1000)
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        check('locked after 5 idle minutes', True)
        reason = await page.locator('text=המידע ננעל אחרי חוסר שימוש').count()
        check('lock message shown', reason == 1)
        html = await page.content()
        check('no decrypted data left in the page after lock', 'קניות לבית' not in html and 'יתרת עו״ש' not in html)
        await unlock(page)

        # background for 6 minutes (phone asleep: timers do not run) → locked on return
        await page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }""")
        covered = await page.evaluate("document.body.classList.contains('privacy-cover')")
        check('content hidden while in background', covered)
        await page.clock.set_system_time(at_ms(await page.evaluate('Date.now()') + 6 * 60 * 1000))
        await page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }""")
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        check('locked after returning from 6 minutes in background', True)
        await unlock(page)

        # short switch (1 minute) does not lock
        await page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }""")
        await page.clock.set_system_time(at_ms(await page.evaluate('Date.now()') + 60 * 1000))
        await page.evaluate("""() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }""")
        await page.wait_for_timeout(300)
        covered = await page.evaluate("document.body.classList.contains('privacy-cover')")
        check('short app switch does not lock', await page.locator('#main').count() == 1 and not covered)

        # second tab locks with the first
        page2 = await ctx.new_page()
        await page2.goto(URL); await unlock(page2)
        await page.goto(URL + '#/settings/security'); await page.wait_for_timeout(400)
        await page.click('button:has-text("נעילה עכשיו")')
        await page2.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        check('manual lock also locks the other tab', True)
        await page2.close()

        # existing user who had "remember on this device" (version 1.3.x)
        await unlock(page)
        await page.goto(URL + '#/settings/security'); await page.wait_for_timeout(400)
        await page.select_option('select', '0')
        await page.click('button:has-text("הבנתי, בלי נעילה")'); await page.wait_for_timeout(400)
        check('lock off: key stored (old behaviour available on request)', await page.evaluate(META, 'dek') == 'set')
        await page.reload(); await page.wait_for_selector('#main', timeout=15000)
        check('lock off: opens without passphrase', True)
        # simulate an upgrade from 1.3.x: key remembered, no lock setting saved yet
        await page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('project30'); r.onsuccess = () => { const tx = r.result.transaction('meta', 'readwrite'); tx.objectStore('meta').delete('lockPolicy'); tx.oncomplete = res; }; })""")
        await page.reload()
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        check('upgrade: remembered key no longer opens the app by itself', True)
        check('upgrade: explanation shown', await page.locator('text=חדש: נעילה אוטומטית').count() == 1)
        check('upgrade: remembered key kept until passphrase is proven', await page.evaluate(META, 'dek') == 'set')
        await page.fill('input[type=password]', 'wrong pass'); await page.click('button[type=submit]')
        await page.wait_for_selector('text=הביטוי הסודי שגוי', timeout=20000)
        check('upgrade: wrong passphrase keeps the remembered key', await page.evaluate(META, 'dek') == 'set')
        await page.fill('input[type=password]', PASS); await page.click('button[type=submit]')
        await page.wait_for_selector('#main', timeout=20000)
        check('upgrade: key removed after correct passphrase', await page.evaluate(META, 'dek') is None)
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed")
    sys.exit(1 if fails else 0)
asyncio.run(main())
