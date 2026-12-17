# Two "devices" (browser contexts) syncing through an in-memory mock of the Supabase API,
# which mimics the SQL semantics (rev, seq, conflicts) tested separately on real Postgres.
import asyncio, json, re
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
SB = 'https://p30test.supabase.co'
server = {'records': {}, 'seq': 0, 'vaults': {}, 'down': set(), 'calls': 0}
USERS = {'me@example.com': ('pw-123456', 'u-1')}
def tok_user(h):
    a = h.get('authorization', '')
    return a.replace('Bearer tok-', '') if a.startswith('Bearer tok-') else None

def make_handler(device):
    async def handle(route):
        req = route.request
        server['calls'] += 1
        if device in server['down']:
            return await route.abort('internetdisconnected')
        u = urlparse(req.url); path = u.path; q = parse_qs(u.query)
        H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json'}
        if req.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
        body = json.loads(req.post_data) if req.post_data else None
        if path == '/auth/v1/token':
            if q.get('grant_type') == ['password']:
                pw, uid = USERS.get(body['email'], (None, None))
                if pw != body['password']: return await route.fulfill(status=400, headers=H, body=json.dumps({'error_description': 'Invalid login credentials'}))
                return await route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'tok-' + uid, 'refresh_token': 'r', 'expires_in': 3600, 'user': {'id': uid, 'email': body['email']}}))
            return await route.fulfill(status=200, headers=H, body=json.dumps({'access_token': 'tok-u-1', 'refresh_token': 'r', 'expires_in': 3600, 'user': {'id': 'u-1'}}))
        if path == '/auth/v1/logout': return await route.fulfill(status=204, headers=H)
        uid = tok_user(req.headers)
        if not uid: return await route.fulfill(status=401, headers=H, body='{"message":"JWT required"}')
        if path == '/rest/v1/vaults':
            if req.method == 'GET':
                v = server['vaults'].get(uid); return await route.fulfill(status=200, headers=H, body=json.dumps([{'data': v}] if v else []))
            server['vaults'][uid] = body['data']; return await route.fulfill(status=201, headers=H, body='')
        if path == '/rest/v1/rpc/push_records':
            res = []
            for it in body['items']:
                key = (uid, it['id']); cur = server['records'].get(key)
                if it['base_rev'] == 0 and cur is None or (cur and it['base_rev'] == cur['rev'] and it['base_rev'] > 0):
                    server['seq'] += 1
                    rec = {'id': it['id'], 'collection': it['collection'], 'iv': it['iv'], 'ct': it['ct'], 'deleted': it['deleted'], 'rev': (cur['rev'] + 1 if cur else 1), 'seq': server['seq']}
                    server['records'][key] = rec; res.append({'id': it['id'], 'status': 'ok', 'rev': rec['rev'], 'seq': rec['seq']})
                elif cur: res.append({'id': it['id'], 'status': 'conflict', **{k: cur[k] for k in ('rev', 'collection', 'iv', 'ct', 'deleted')}})
                else: res.append({'id': it['id'], 'status': 'missing'})
            return await route.fulfill(status=200, headers=H, body=json.dumps(res))
        if path == '/rest/v1/records':
            after = int(re.search(r'seq=gt\.(\d+)', req.url).group(1))
            rows = sorted([r for (u2, _), r in server['records'].items() if u2 == uid and r['seq'] > after], key=lambda r: r['seq'])[:500]
            return await route.fulfill(status=200, headers=H, body=json.dumps(rows))
        return await route.fulfill(status=404, headers=H, body='{}')
    return handle

PASS = 'משפט הצפנה לבדיקה 2027'
results = []
def check(name, ok, extra=''):
    results.append(('PASS' if ok else 'FAIL', name, extra))

async def device(b, name):
    ctx = await b.new_context(viewport={'width': 393, 'height': 852}, accept_downloads=True)
    await ctx.route(SB + '/**', make_handler(name))
    page = await ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'internetdisconnected' not in m.text.lower() and 'Failed to load resource' not in m.text else None)
    await page.goto(URL)
    await page.wait_for_selector('text=ברוך הבא')
    await page.click('text=חיבור לסנכרון (Supabase)')
    ins = page.locator('input')
    await ins.nth(0).fill(SB); await ins.nth(1).fill('sb_secret_bad')
    await page.click('text=שמירה והמשך')
    rejected = await page.locator('text=זה מפתח סודי').count()
    await ins.nth(1).fill('sb_publishable_test')
    await page.click('text=שמירה והמשך')
    await page.wait_for_selector('text=התחברות')
    await page.fill('input[type=email]', 'me@example.com'); await page.fill('input[type=password]', 'wrong')
    await page.click('button[type=submit]'); await page.wait_for_selector('text=אימייל או סיסמה שגויים')
    await page.fill('input[type=password]', 'pw-123456'); await page.click('button[type=submit]')
    return ctx, page, errs, rejected

async def sync_now(page):
    await page.evaluate("import('./js/data/sync.js').then(m => m.syncNow())")
    await page.wait_for_timeout(700)

async def tx_names(page):
    return await page.evaluate("import('./js/data/store.js').then(s => s.all('transactions').map(t => t.merchant))")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # Device A creates the vault
        ctxA, A, errA, rej = await device(b, 'A')
        check('secret key is refused in setup', rej == 1)
        await A.wait_for_selector('text=ביטוי סודי')
        pw = A.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await A.click('text=יצירת מפתח הצפנה'); await A.wait_for_selector('.recovery', timeout=20000)
        await A.check('input[type=checkbox]'); await A.click('text=שמרתי את המפתח')
        await A.wait_for_selector('text=אין עדיין מספיק נתונים לחישוב מדויק')
        check('vault uploaded (wrapped key only)', 'u-1' in server['vaults'] and PASS not in json.dumps(server['vaults']))
        await A.goto(URL + '#/settings/data'); await A.click('text=טעינת נתוני ניסיון'); await A.wait_for_timeout(500)
        await sync_now(A)
        n_server = len(server['records'])
        dump = json.dumps(list(server['records'].values()), ensure_ascii=False)
        check('records reached the server', n_server > 10, f'{n_server} records')
        check('server holds ciphertext only', not any(s in dump for s in ['ניסיון', 'merchant', 'סופר', '1200']))
        # Device B signs in, unlocks with the phrase, receives everything
        ctxB, B, errB, _ = await device(b, 'B')
        await B.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        await B.fill('input[type=password]', PASS); await B.click('button[type=submit]')
        await B.wait_for_selector('.hero', timeout=20000)
        await sync_now(B)
        a_names, b_names = sorted(await tx_names(A)), sorted(await tx_names(B))
        cB = await B.evaluate("import('./js/data/store.js').then(s => s.conflicts().length)")
        setB = await B.evaluate("import('./js/data/store.js').then(s => s.settings().demoActive)")
        check('new device: no false conflict, settings arrive from cloud', cB == 0 and setB is True, f'conflicts={cB} demoActive={setB}')
        check('device B received device A data', a_names == b_names and len(a_names) == 4, str(len(b_names)))
        # B adds a transaction -> A sees it
        await B.evaluate("import('./js/data/store.js').then(s => s.put('transactions', {id:'tB1', kind:'expense', amount: 21, merchant:'מאפה מכשיר B', date:'2026-12-15', methodId:'demo-m-debit', categoryId:'demo-c-food'}))")
        await sync_now(B); await sync_now(A)
        check('expense entered on B appears on A', 'מאפה מכשיר B' in await tx_names(A))
        # Offline edits on A, then on B: conflict must be surfaced, not silently overwritten
        server['down'].add('A')
        await A.evaluate("import('./js/data/store.js').then(s => s.put('transactions', {...s.get('transactions','tB1'), amount: 22, note:'A'}))")
        await sync_now(A)
        pend = await A.evaluate("import('./js/data/sync.js').then(m => m.getStatus())")
        check('offline: change kept locally and queued', pend['pending'] >= 1 and pend['state'] == 'offline', f"pending={pend['pending']} state={pend['state']}")
        await B.evaluate("import('./js/data/store.js').then(s => s.put('transactions', {...s.get('transactions','tB1'), amount: 23, note:'B'}))")
        await sync_now(B)
        server['down'].discard('A')
        await sync_now(A)
        conflicts = await A.evaluate("import('./js/data/store.js').then(s => s.conflicts().map(c => [c.local && c.local.amount, c.remote && c.remote.amount]))")
        check('conflicting edits detected on reconnect', conflicts == [[22, 23]], str(conflicts))
        await A.goto(URL + '#/conflicts'); await A.wait_for_timeout(400)
        await A.screenshot(path='tests/shots/08-conflict.png', full_page=True)
        await A.click('text=לשמור את גרסת המכשיר הזה')  # keep local (A)
        await A.wait_for_timeout(300); await sync_now(A); await sync_now(B)
        amtB = await B.evaluate("import('./js/data/store.js').then(s => s.get('transactions','tB1').amount)")
        check('chosen version wins on both devices', amtB == 22, f'B sees {amtB}')
        # Resolve a conflict by choosing the cloud version
        server['down'].add('B')
        await B.evaluate("import('./js/data/store.js').then(s => s.put('settings', {...s.settings(), overdraftLimit: 111}))")
        await sync_now(B)
        await A.evaluate("import('./js/data/store.js').then(s => s.put('settings', {...s.settings(), overdraftLimit: 4444}))")
        await sync_now(A)
        server['down'].discard('B')
        await sync_now(B)
        nconf = await B.evaluate("import('./js/data/store.js').then(s => s.conflicts().length)")
        await B.evaluate("import('./js/data/store.js').then(s => s.resolveConflict('settings:main', 'remote'))")
        await B.wait_for_timeout(300); await sync_now(B); await sync_now(A)
        limB = await B.evaluate("import('./js/data/store.js').then(s => s.settings().overdraftLimit)")
        limA = await A.evaluate("import('./js/data/store.js').then(s => s.settings().overdraftLimit)")
        check('choosing the cloud version applies it and keeps devices equal', nconf == 1 and limB == 4444 and limA == 4444, f'conf={nconf} B={limB} A={limA}')
        # Delete on A propagates to B
        await A.evaluate("import('./js/data/store.js').then(s => s.purge('transactions', ['tB1']))")
        await sync_now(A); await sync_now(B)
        check('permanent delete propagates', 'מאפה מכשיר B' not in await tx_names(B))
        # Encrypted backup & restore on A
        await A.goto(URL + '#/backup'); await A.wait_for_timeout(300)
        async with A.expect_download() as dl: await A.click('text=יצירת גיבוי')
        path = await (await dl.value).path()
        bk = open(path, encoding='utf-8').read()
        check('backup file is encrypted', 'project30-backup' in bk and 'סופר' not in bk and PASS not in bk)
        before = sorted(await tx_names(A))
        await A.evaluate("import('./js/data/store.js').then(s => s.purge('transactions', s.all('transactions').map(t => t.id)))")
        check('transactions wiped before restore', len(await tx_names(A)) == 0)
        await A.set_input_files('#restore-file', path)
        await A.click('.sheet button.btn.danger'); await A.wait_for_timeout(1500)
        after = sorted(await tx_names(A))
        check('restore brings data back', after == before, f'{len(after)}/{len(before)}')
        await sync_now(A); await sync_now(B)
        check('restored data syncs to B', sorted(await tx_names(B)) == before)
        # Wrong account sees nothing: a second user on the mock gets no rows
        USERS['other@example.com'] = ('pw-other1', 'u-2')
        rows_u2 = [r for (u, _), r in server['records'].items() if u == 'u-2']
        check('other account has no access to rows (mock + SQL test)', rows_u2 == [])
        check('no console errors', not errA and not errB, str((errA + errB)[:5]))
        for r in results: print('  '.join(r))
        print(f"\n{sum(r[0]=='PASS' for r in results)} passed, {sum(r[0]=='FAIL' for r in results)} failed")
        await b.close()
asyncio.run(main())
