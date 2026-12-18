# Safari may close the IndexedDB connection by itself ("The database connection is closing").
# Reproduces that by closing the connection, then checks every operation reopens it and succeeds.
import json, sys, threading, functools, http.server
from playwright.sync_api import sync_playwright
ROOT = sys.argv[1] if len(sys.argv) > 1 else 'app'
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8793), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
results = []
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = b.new_page(); p.goto('http://127.0.0.1:8793/index.html')
    r = p.evaluate("""async () => {
      const db = await import('/js/data/db.js'); const out = {};
      const close = async () => (await db.openDB()).close();
      await close(); try { await db.metaSet('t1', 1); out.write = (await db.metaGet('t1')) === 1; } catch (e) { out.write = 'ERR ' + e.message; }
      await close(); try { out.read = (await db.metaGet('t1')) === 1; } catch (e) { out.read = 'ERR ' + e.message; }
      await close(); try { await db.putRecords([{ key: 'x:1', collection: 'x', id: '1', dirty: 1 }]); out.records = (await db.allRecords()).some((r) => r.key === 'x:1'); } catch (e) { out.records = 'ERR ' + e.message; }
      await close(); try { out.dirty = (await db.dirtyRecords()).length >= 1; } catch (e) { out.dirty = 'ERR ' + e.message; }
      await close(); try { await db.addSnapshot({ at: 1, reason: 't', records: [] }); out.snapshot = (await db.listSnapshots()).length === 1; } catch (e) { out.snapshot = 'ERR ' + e.message; }
      try { await db.metaSet('bad', { f: () => 1 }); out.realErrorsStillThrown = false; } catch (e) { out.realErrorsStillThrown = e.name === 'DataCloneError'; }
      return out; }""")
    b.close()
srv.shutdown()
for k, v in r.items(): results.append((k, v is True))
print(json.dumps(r, ensure_ascii=False)); bad = [k for k, ok in results if not ok]
print(f"{len(results) - len(bad)} passed, {len(bad)} failed"); sys.exit(1 if bad else 0)
