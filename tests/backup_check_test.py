# A backup made by the live version (1.3.3) is checked in 1.4.0 without restoring anything.
import asyncio, json, sys, threading, functools, http.server
from playwright.async_api import async_playwright
def serve(root, port):
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(Q, directory=root)); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
OLD, NEW = sys.argv[1], sys.argv[2]
s1, s2 = serve(OLD, 8781), serve(NEW, 8782)
PA, PB = 'ביטוי מקורי ארוך 2027', 'ביטוי אחר לגמרי 9876'
COUNT = "import('./js/data/db.js').then(d => d.allRecords()).then(r => r.length)"
async def vault(page, url, pw):
    await page.goto(url); await page.wait_for_selector('text=ברוך הבא')
    await page.click('text=התחלה במכשיר הזה בלבד')
    f = page.locator('input[type=password]'); await f.nth(0).fill(pw); await f.nth(1).fill(pw)
    await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=30000)
    await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_timeout(500)
async def main():
    R = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        A = await (await b.new_context(accept_downloads=True)).new_page(); U1 = 'http://127.0.0.1:8781/'
        await vault(A, U1, PA)
        await A.goto(U1 + '#/settings/data'); await A.click('text=טעינת נתוני ניסיון'); await A.wait_for_timeout(800)
        R['recordsInOldVersion'] = await A.evaluate(COUNT)
        await A.goto(U1 + '#/backup'); await A.wait_for_timeout(400)
        async with A.expect_download() as dl: await A.click('text=יצירת גיבוי')
        data = open(await (await dl.value).path(), encoding='utf-8').read(); open('/tmp/bk.json', 'w', encoding='utf-8').write(data)
        bk = json.loads(data); R['recordsInBackupFile'] = len(bk['records'])
        bad = json.loads(data); r0 = bad['records'][0]; r0['ct'] = r0['ct'][:-6] + ('AAAAAA' if not r0['ct'].endswith('AAAAAA') else 'BBBBBB')
        open('/tmp/bk-bad.json', 'w', encoding='utf-8').write(json.dumps(bad))
        # 1.4.0, another vault, another passphrase
        B = await (await b.new_context()).new_page(); U2 = 'http://127.0.0.1:8782/'
        await vault(B, U2, PB)
        before = await B.evaluate(COUNT)
        await B.goto(U2 + '#/backup'); await B.wait_for_timeout(400)
        await B.set_input_files('#check-file', '/tmp/bk.json'); await B.wait_for_selector('text=בדיקת הגיבוי')
        await B.fill('.sheet.open input[type=password]', 'ביטוי שגוי'); await B.click('.sheet.open button[type=submit]'); await B.wait_for_timeout(2500)
        R['wrongPassphraseNoReport'] = await B.locator('text=קובץ הגיבוי תקין').count() == 0
        await B.set_input_files('#check-file', '/tmp/bk.json'); await B.wait_for_selector('.sheet.open input[type=password]')
        await B.fill('.sheet.open input[type=password]', PA); await B.click('.sheet.open button[type=submit]')
        await B.wait_for_selector('text=קובץ הגיבוי תקין', timeout=30000)
        R['report'] = (await B.locator('.sheet.open .notice').inner_text())
        R['nothingWritten'] = (await B.evaluate(COUNT)) == before
        await B.keyboard.press('Escape'); await B.wait_for_timeout(400)
        await B.set_input_files('#check-file', '/tmp/bk-bad.json'); await B.wait_for_selector('.sheet.open input[type=password]')
        await B.fill('.sheet.open input[type=password]', PA); await B.click('.sheet.open button[type=submit]')
        await B.wait_for_selector('text=בגיבוי יש רשומות שלא נפתחו', timeout=30000)
        R['tamperedDetected'] = (await B.locator('.sheet.open .notice').inner_text())
        await b.close()
    ok = R['recordsInBackupFile'] == R['recordsInOldVersion'] and R['wrongPassphraseNoReport'] and R['nothingWritten'] and str(R['recordsInBackupFile']) in R['report'] and 'לא נפתחו' in R['tamperedDetected']
    print(json.dumps(R, ensure_ascii=False, indent=1)); print('BACKUP CHECK', 'PASS' if ok else 'FAIL'); sys.exit(0 if ok else 1)
asyncio.run(main())
