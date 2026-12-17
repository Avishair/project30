# Canary test: a synthetic, recognisable string is entered into many fields, synced to a mock
# server, backed up, locked. Then every place it could leak is searched for it in plain text:
# IndexedDB (all stores), localStorage, sessionStorage, Cache Storage, every network request
# body/URL, the server rows, the backup file and the page after lock.
import asyncio, json, sys
src = open('tests/sync_e2e.py', encoding='utf-8').read().split("async def main():")[0]
exec(src)  # mock Supabase + device() helper
from playwright.async_api import async_playwright
PASS = 'משפט הצפנה לבדיקה 2027'
CANARY = 'QNRY7731'
CANARY_HE = 'כנרית־בדיקה'
results = []
def check(name, ok, extra=''):
    results.append(('PASS' if ok else 'FAIL', name, extra))

DUMP = """async () => {
  const out = [];
  const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: 'project30' }];
  for (const { name } of dbs) {
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const s of db.objectStoreNames) {
      const all = await new Promise((res) => { const g = db.transaction(s).objectStore(s).getAll(); g.onsuccess = () => res(g.result); });
      const keys = await new Promise((res) => { const g = db.transaction(s).objectStore(s).getAllKeys(); g.onsuccess = () => res(g.result); });
      out.push(`[idb:${name}/${s}] ` + JSON.stringify(keys) + JSON.stringify(all, (k, v) => (v instanceof CryptoKey ? `CryptoKey(extractable=${v.extractable})` : v)));
    }
    db.close();
  }
  out.push('[local] ' + JSON.stringify({ ...localStorage }));
  out.push('[session] ' + JSON.stringify({ ...sessionStorage }));
  for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) { const resp = await c.match(r); const t = await resp.text(); out.push(`[cache:${r.url}] ` + t.slice(0, 200000)); } }
  return out.join('\\n');
}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx, A, errs, _ = await device(b, 'A')
        sent = []
        A.on('request', lambda r: sent.append((r.url, r.post_data or '')))
        await A.wait_for_selector('text=ביטוי סודי')
        pw = A.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await A.click('text=יצירת מפתח הצפנה'); await A.wait_for_selector('.recovery', timeout=20000)
        rk = await A.inner_text('.recovery')
        await A.check('input[type=checkbox]'); await A.click('text=שמרתי את המפתח')
        await A.wait_for_selector('#main', timeout=20000)
        # canary in a transaction, a goal, a task, a doc and the settings
        await A.evaluate(f"""import('./js/data/store.js').then(async (s) => {{
          await s.put('transactions', {{ id: 'tc1', kind: 'expense', amount: 7731.31, merchant: '{CANARY} {CANARY_HE}', note: '{CANARY} note', date: '2026-12-15', methodId: null }});
          await s.put('goals', {{ id: 'gc1', name: '{CANARY} goal', why: '{CANARY_HE}' }});
          await s.put('tasks', {{ id: 'kc1', title: '{CANARY} task' }});
          await s.put('docs', {{ id: 'dc1', title: '{CANARY}', body: '{CANARY_HE} body' }});
          await s.put('settings', {{ ...s.settings(), displayName: '{CANARY}' }});
        }})""")
        await A.evaluate("import('./js/data/sync.js').then(m => m.syncNow())"); await A.wait_for_timeout(900)
        await A.goto(URL + '#/fin/tx'); await A.wait_for_timeout(400)
        check('canary is visible in the app while unlocked (test is valid)', await A.locator(f'text={CANARY}').count() >= 1)

        stored = await A.evaluate(DUMP)
        for needle in (CANARY, CANARY_HE, '7731.31', PASS, rk):
            check(f'not in device storage: {needle[:12]}', needle not in stored)
        check('stored key (if any) is non-extractable', 'extractable=true' not in stored)
        net = json.dumps(sent, ensure_ascii=False)
        for needle in (CANARY, CANARY_HE, '7731.31', PASS, rk):
            check(f'not in network traffic: {needle[:12]}', needle not in net)
        server_dump = json.dumps([list(server['records'].values()), server['vaults']], ensure_ascii=False, default=str)
        check('server received the records', len(server['records']) >= 5, str(len(server['records'])))
        for needle in (CANARY, CANARY_HE, '7731.31', PASS):
            check(f'not on the server: {needle[:12]}', needle not in server_dump)
        meta_cols = sorted({r['collection'] for r in server['records'].values()})
        check('server metadata = collection, id, rev, seq, deleted only (documented)', all(set(r.keys()) <= {'id', 'collection', 'iv', 'ct', 'deleted', 'rev', 'seq'} for r in server['records'].values()), ','.join(meta_cols))
        # encrypted backup
        await A.goto(URL + '#/backup'); await A.wait_for_timeout(300)
        async with A.expect_download() as dl: await A.click('text=יצירת גיבוי')
        bk = open(await (await dl.value).path(), encoding='utf-8').read()
        check('backup file holds no canary', CANARY not in bk and CANARY_HE not in bk and '7731.31' not in bk)
        # after lock
        await A.goto(URL + '#/settings/security'); await A.wait_for_timeout(300)
        await A.click('button:has-text("נעילה עכשיו")'); await A.wait_for_selector('text=פתיחת הנתונים', timeout=15000)
        html = await A.content()
        check('page after lock holds no canary', CANARY not in html and CANARY_HE not in html)
        dek = await A.evaluate("() => new Promise((res) => { const r = indexedDB.open('project30'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').get('dek'); g.onsuccess = () => res(g.result === undefined ? null : 'set'); }; })")
        check('after lock: no key stored on the device', dek is None, str(dek))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(r))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed")
    sys.exit(1 if fails else 0)
asyncio.run(main())
