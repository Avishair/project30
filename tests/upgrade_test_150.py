# Upgrade rehearsal: a device running 1.3.0 (with "remember on this device", demo data,
# manual entries and a synced cloud copy) receives the new version through the normal
# service-worker update. Nothing may be lost, changed, duplicated or put in conflict.
# Needs /tmp/serve.py on :8767 serving the folder that /tmp/site points to.
import asyncio, json, os, sys
src = open('tests/sync_e2e.py', encoding='utf-8').read().split("async def main():")[0]
exec(src)  # mock Supabase (server dict, make_handler, device)
from playwright.async_api import async_playwright
URL = 'http://localhost:8767/'
PASS = 'משפט הצפנה לבדיקה 2027'
results = []
def check(name, ok, extra=''):
    results.append(('PASS' if ok else 'FAIL', name, extra))

SNAP = """() => import('./js/data/store.js').then((s) => { const C = ['settings','methods','categories','budgets','transactions','recurring','commitments','anchors','marks','goals','rules','log','docs']; const o = {}; for (const c of C) o[c] = s.all(c, { includeTrashed: true }).map((x) => JSON.stringify(x)).sort(); return JSON.stringify(o); })"""
RAW = """() => new Promise((res) => { const r = indexedDB.open('project30'); r.onsuccess = () => { const g = r.result.transaction('records').objectStore('records').getAll(); g.onsuccess = () => res(g.result.length); }; })"""

def flip(to):
    os.remove('/tmp/site'); os.symlink(to, '/tmp/site')

async def main():
    flip('/tmp/site133b')
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, locale='he-IL', timezone_id='Asia/Jerusalem')
        await ctx.route(SB + '/**', make_handler('A'))
        page = await ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=חיבור לסנכרון (Supabase)')
        ins = page.locator('input'); await ins.nth(0).fill(SB); await ins.nth(1).fill('sb_publishable_test')
        await page.click('text=שמירה והמשך'); await page.wait_for_selector('text=התחברות')
        await page.fill('input[type=email]', 'me@example.com'); await page.fill('input[type=password]', 'pw-123456'); await page.click('button[type=submit]')
        await page.wait_for_selector('text=ביטוי סודי')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח')
        await page.wait_for_selector('#main', timeout=20000)
        v_old = await page.evaluate("import('./js/app.js').then(m => m.APP_VERSION)")
        check('starting version is the live one (1.4.0)', v_old == '1.4.0', v_old)
        await page.goto(URL + '#/settings/data'); await page.click('text=טעינת נתוני ניסיון'); await page.wait_for_timeout(800)
        # entries of the kinds the fixes touch: manual expense, shared expense, reimbursement, note, goal doc
        await page.evaluate("""import('./js/data/store.js').then(async (s) => {
          await s.put('transactions', { id: 'u1', kind: 'expense', amount: 87.5, merchant: 'סופר שכונה', date: '2026-12-10', categoryId: s.all('categories')[0].id, methodId: s.all('methods')[0].id, source: 'manual', note: 'הערה ידנית', createdAt: Date.now() });
          await s.put('transactions', { id: 'u2', kind: 'expense', amount: 600, personalShare: 300, merchant: 'חשבון משותף', date: '2026-12-08', categoryId: s.all('categories')[0].id, methodId: s.all('methods')[0].id, createdAt: Date.now() });
          await s.put('transactions', { id: 'u3', kind: 'reimbursement', amount: 300, merchant: 'החזר', date: '2026-12-12', methodId: s.all('methods')[0].id, createdAt: Date.now() });
          await s.put('docs', { id: 'd1', title: 'טיוטה', body: 'טקסט שנכתב בגרסה הישנה' });
          await s.trash('transactions', 'u1'); await s.untrash('transactions', 'u1');
        })""")
        await page.evaluate("import('./js/data/sync.js').then(m => m.syncNow())"); await page.wait_for_timeout(1200)
        before = await page.evaluate(SNAP)
        raw_before = await page.evaluate(RAW)
        server_before = json.dumps(sorted((k[1], v['rev']) for k, v in server['records'].items()))
        pending = await page.evaluate("import('./js/data/sync.js').then(m => m.getStatus().pending)")
        check('1.3.0 synced everything before the update', pending == 0, f'pending={pending}')
        for _ in range(60):
            if await page.evaluate("!!navigator.serviceWorker.controller"): break
            await page.wait_for_timeout(250)

        # --- the new version is published ---
        flip('/tmp/site140')
        await page.reload(); await page.wait_for_timeout(1500)
        # 1.3.3 asks for the phrase after reload (auto-lock); unlock, then the update is offered
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=20000)
        await page.fill('input[type=password]', PASS); await page.click('button[type=submit]')
        await page.wait_for_selector('#main', timeout=20000)
        await page.wait_for_selector('text=גרסה חדשה של האפליקציה מוכנה', timeout=30000)
        check('update offered on the running 1.3.3', True)
        await page.click('.toast button:has-text("עדכון")')
        await page.wait_for_selector('text=פתיחת הנתונים', timeout=20000)
        check('after update: app asks for the passphrase (auto-lock on)', True)
        await page.fill('input[type=password]', PASS); await page.click('button[type=submit]')
        await page.wait_for_selector('#main', timeout=20000)
        v_new = await page.evaluate("import('./js/app.js').then(m => m.APP_VERSION)")
        check('running version after update (1.5.0)', v_new == '1.5.0', v_new)
        after = await page.evaluate(SNAP)
        check('every record identical after the update (incl. trash, log, settings)', after == before, f'{len(before)} vs {len(after)} chars')
        check('encrypted record count unchanged', await page.evaluate(RAW) == raw_before, str(raw_before))
        dec_err = await page.evaluate("import('./js/data/store.js').then(s => s.decryptErrors())")
        check('no record failed to decrypt', dec_err == 0, str(dec_err))
        await page.evaluate("import('./js/data/sync.js').then(m => m.syncNow())"); await page.wait_for_timeout(1200)
        st = await page.evaluate("import('./js/data/sync.js').then(m => m.getStatus())")
        conf = await page.evaluate("import('./js/data/store.js').then(s => s.conflicts().length)")
        check('sync after update: nothing pending, no conflicts', st['pending'] == 0 and conf == 0, f"pending={st['pending']} conflicts={conf} state={st['state']}")
        server_after = json.dumps(sorted((k[1], v['rev']) for k, v in server['records'].items()))
        check('server untouched by the update (no re-upload, no new revisions)', server_after == server_before)
        # the fixes apply to old data without rewriting it
        bills = await page.evaluate("""import('./js/core/finance.js').then(async (F) => { const s = await import('./js/data/store.js'); const st = s.snapshot(); const cat = s.get('transactions', 'u2').categoryId; const k = F.cycleOf('2026-12-12', st.settings.cycleStartDay).key; const all = F.spendingByCategory(st, k)[cat] || 0; const only = F.spendingByCategory({ ...st, transactions: st.transactions.filter((t) => ['u2', 'u3'].includes(t.id)) }, k)[cat] || 0; return [all, only, F.openReceivables(st).length]; })""")
        check('shared expense + reimbursement now counted once (old data, no rewrite)', bills[1] == 300 and bills[2] == 0, f'u2+u3 → {bills[1]} (category incl. demo {bills[0]}), open receivables {bills[2]}')
        await page.goto(URL + '#/home'); await page.wait_for_timeout(500)
        for r in ['fin', 'fin/tx', 'fin/flow', 'fin/budget', 'fin/dash', 'goals', 'tasks', 'career', 'suggest', 'goals/doc', 'more', 'settings/security', 'backup', 'fin/afford', 'fin/commit', 'fin/import', 'settings', 'settings/data', 'settings/sync', 'trash', 'log', 'conflicts']:
            await page.goto(URL + '#/' + r); await page.wait_for_timeout(250)
            bad = await page.locator('text=שגיאה בהצגת המסך').count()
            if bad: check(f'screen opens after update: {r}', False)
        check('all main screens open after update', not any(x[1].startswith('screen opens') for x in results))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    flip('/tmp/site133b')
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed")
    sys.exit(1 if fails else 0)
asyncio.run(main())
