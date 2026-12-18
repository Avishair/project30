# 1.5.0 acceptance: one user journey, end to end, on synthetic Leumi and Max files in the real
# formats (summary block, today's temporary rows, references, card digits, issuer categories).
# Import -> no duplicates -> balance = bank figure -> mostly automatic -> recommended plan ->
# spending capacity -> purchase check -> newer overlapping files update everything -> undo -> health.
import asyncio, sys, json, random, datetime as dt
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/'
PASS = 'משפט בדיקה ארוך 12345'
results = []
def check(name, ok, extra=''): results.append(('ok' if ok else 'FAIL', name, extra))
random.seed(7)
D = lambda s: dt.date.fromisoformat(s)
fmt = lambda d: d.strftime('%d/%m/%Y')

# ---------- synthetic history: 5.9 - 18.12 ----------
start, today = D('2026-09-05'), D('2026-12-18')
bank_rows, card_rows = [], []   # (date, desc, ref, debit, credit, info, pending)
ref = [700000]
def nref(): ref[0] += 1; return str(ref[0])
day = start
card_by_cycle = {}
while day <= today:
    if day.day == 5: bank_rows.append((day, 'משכורת', nref(), 0, 9000, '', False))
    if day.day == 10: bank_rows.append((day, 'שכירות', nref(), 3500, 0, '', False))
    if day.day == 10 and day > start:
        prev = (day.replace(day=1) - dt.timedelta(days=1)).strftime('%Y-%m')
        amt = round(card_by_cycle.get(prev, 0), 2)
        if amt: bank_rows.append((day, 'מקס איט פיננסים', nref(), amt, 0, '', False))
    wd = day.weekday()
    if wd in (6, 2):  # Sunday, Wednesday: supermarket by debit
        a = round(random.uniform(180, 260), 2); bank_rows.append((day, 'לאומי דביט', nref(), a, 0, f'בכרטיס המסתיים ב-4321 ב-שופרסל דיל', False))
    if wd < 5:  # weekday rides: two identical ones
        for _ in range(2): bank_rows.append((day, 'לאומי דביט', nref(), 5.33, 0, 'בכרטיס המסתיים ב-4321 ב-רב קו', False))
    if day.day == 7: card_rows.append((day, 'קרוספיט ת"א', 'ספורט', 450))
    if wd in (3, 4): card_rows.append((day, random.choice(['בר שכונתי', 'מסעדת הים', 'קפה גרג']), 'מסעדות', round(random.uniform(60, 140), 2)))
    if day.day == 20: card_rows.append((day, 'סינמה סיטי', 'פנאי', 90))
    if day.day == 15: card_rows.append((day, 'סופר פארם', 'פארם', 120))
    day += dt.timedelta(days=1)
card_rows.append((D('2026-10-22'), 'מחשב נייד KSP', 'מחשבים', 3900))  # a one-off
for (d, m, c, a) in card_rows:
    key = d.strftime('%Y-%m'); card_by_cycle[key] = card_by_cycle.get(key, 0) + a

def leumi_csv(rows, until, asof, pend_today=()):
    """Newest first, running balance; today's temporary rows without a balance; summary block."""
    rows = sorted([r for r in rows if r[0] <= until], key=lambda r: (r[0], r[2]))
    bal, out = -3000.0, []
    for r in rows:
        bal = round(bal - r[3] + r[4], 2); out.append((r, bal))
    total = bal + sum(-p[3] + p[4] for p in pend_today)
    lines = ['בנק לאומי | תנועות בחשבון', '', 'יתרה,מסגרת האשראי,תאריך נכונות', f'"₪ {total:,.2f}","₪ 10,000.00",{asof}', '* כולל תנועות היום', '',
             'תאריך,תאריך ערך,תיאור,אסמכתה,חובה,זכות,יתרה בש"ח,הערה,מידע נוסף']
    for p in pend_today: lines.append(f'{fmt(p[0])},{fmt(p[0])},{p[1]},,{p[3] or ""},{p[4] or ""},,* תנועות היום,{p[5]}')
    for (r, b) in reversed(out): lines.append(f'{fmt(r[0])},{fmt(r[0])},{r[1]},{r[2]},{r[3] or ""},{r[4] or ""},{b},,{r[5]}')
    return '\n'.join(lines) + '\n', round(total, 2)

def max_csv(rows, frm, until):
    lines = ['תאריך עסקה,שם בית העסק,קטגוריה,4 ספרות אחרונות של כרטיס האשראי,סוג עסקה,סכום חיוב,מטבע חיוב,סכום עסקה מקורי,מטבע עסקה מקורי,תאריך חיוב']
    for (d, m, c, a) in rows:
        if frm <= d <= until:
            ch = (d.replace(day=1) + dt.timedelta(days=40)).replace(day=10)
            lines.append(f'{fmt(d)},{m},{c},9876,רגילה,{a},₪,{a},₪,{fmt(ch)}')
    return '\n'.join(lines) + '\n'

L1, bal1 = leumi_csv(bank_rows, D('2026-12-16'), '2026-12-16 18:00:00')
pend = [(today, 'לאומי דביט', '', 5.33, 0, '', True), (today, 'לאומי דביט', '', 212.4, 0, '', True)]
L2, bal2 = leumi_csv(bank_rows, D('2026-12-17'), '2026-12-18 09:10:00', pend_today=pend)
# later the same day: the temporary rows became final with details and references
final_rows = bank_rows + [(today, 'לאומי דביט', '880001', 5.33, 0, 'בכרטיס המסתיים ב-4321 ב-רב קו', False), (today, 'לאומי דביט', '880002', 212.4, 0, 'בכרטיס המסתיים ב-4321 ב-שופרסל דיל', False)]
L3_rows = [r for r in final_rows if r[0] >= D('2026-12-01')]
L3, bal3 = leumi_csv(final_rows, today, '2026-12-18 13:30:00')
# keep only the tail of L3 (an overlapping, shorter file), recomputed rows keep the same balances
L3 = '\n'.join([l for l in L3.split('\n') if not l[:2].isdigit() or D('2026-%s-%s' % (l[3:5], l[0:2])) >= D('2026-12-01')]) + '\n'
MX1 = max_csv(card_rows, D('2026-09-01'), D('2026-11-30'))
MX2 = max_csv(card_rows, D('2026-11-15'), today)
for n, txt in [('L1', L1), ('L2', L2), ('L3', L3), ('MX1', MX1), ('MX2', MX2)]: open(f'/tmp/j_{n}.csv', 'w', encoding='utf-8').write(txt)
rides_expected = sum(1 for r in final_rows if r[5].endswith('רב קו'))
today_new = sum(1 for r in bank_rows if r[0] == today)  # rows of today that were not in the earlier file at all

STATE = """Promise.all([import('./js/data/store.js'), import('./js/core/finance.js'), import('./js/core/plan.js'), import('./js/core/dates.js'), import('./js/core/health.js')]).then(([s, F, P, D, H]) => {
  const st = s.snapshot(); const t = D.todayISO();
  const tx = st.transactions;
  const eb = F.estimatedBalance(st, t);
  const plan = P.buildPlan(st, t); const cap = P.spendingCapacity(st, t, plan);
  const f = F.freeUntilSalary(st, t, { scenario: 'realistic' });
  const parts = f.status === 'ok' ? F.explainEstimate(st, t, D.addDays(f.salaryDate, -1), 'realistic').reduce((a, x) => a + x.amount, 0) : null;
  const h = H.diagnose(st, t);
  const rides = tx.filter((x) => Math.round(x.amount * 100) === 533).length;
  const pending = tx.filter((x) => x.pending).length;
  const budgetTx = tx.filter((x) => F.KINDS[x.kind]?.budget === 1);
  return JSON.stringify({ n: tx.length, bal: eb && eb.balance, anchor: eb && eb.anchor, rides, pending, review: tx.filter((x) => x.needsReview).length,
    auto: budgetTx.filter((x) => x.categoryId && !x.needsReview).length, budgetN: budgetTx.length,
    plan: { status: plan.status, missing: plan.missing, irregular: plan.irregular, spend: plan.spend, surplus: plan.surplus, reduce: plan.reduce, exit: plan.exit, income: plan.income, rec: (plan.rec || []).map((r) => [r.name, r.amount, r.care, r.typical]) },
    cap: { status: cap.status, amount: cap.amount, estimate: cap.estimate, limitBy: cap.limitBy }, est: f.estimate, parts, dupes: h.counts.dupes, merges: h.counts.merges, healthReview: h.counts.review });
})"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, locale='he-IL', timezone_id='Asia/Jerusalem')
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_selector('text=ברוך הבא')
        await page.click('text=התחלה במכשיר הזה בלבד')
        pw = page.locator('input[type=password]'); await pw.nth(0).fill(PASS); await pw.nth(1).fill(PASS)
        await page.click('text=יצירת מפתח הצפנה'); await page.wait_for_selector('.recovery', timeout=20000)
        await page.check('input[type=checkbox]'); await page.click('text=שמרתי את המפתח'); await page.wait_for_selector('#main', timeout=20000)
        # Setup a person like Avishai would have: methods, categories, salary, rent, card charge day, bank limit.
        await page.evaluate("""import('./js/data/store.js').then(async (s) => {
          await s.putMany('methods', [{ id: 'm-bank', name: 'עו״ש לאומי', type: 'bank' }, { id: 'm-debit', name: 'לאומי דביט', type: 'debit' }, { id: 'm-max', name: 'מקס', type: 'credit' }]);
          await s.putMany('categories', [{ id: 'c-rent', name: 'שכירות', group: 'fixed', budget: 3500, linkedRecurringId: 'r-rent' }, { id: 'c-food', name: 'סופר ומכולת', group: 'variable', budget: 900 },
            { id: 'c-cf', name: 'קרוספיט', group: 'variable', budget: 450 }, { id: 'c-out', name: 'בילויים ומסעדות', group: 'variable', budget: 500 }, { id: 'c-tr', name: 'תחבורה', group: 'variable', budget: 150 },
            { id: 'c-health', name: 'בריאות ופארם', group: 'variable', budget: 100 }, { id: 'c-misc', name: 'שונות', group: 'variable', budget: 200 }]);
          await s.putMany('recurring', [{ id: 'r-sal', name: 'משכורת', kind: 'income', amount: 9000, day: 5, everyMonths: 1, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'm-bank' },
            { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 3500, day: 10, everyMonths: 1, startDate: '2026-01-01', active: true, methodId: 'm-bank', categoryId: 'c-rent' }]);
          await s.put('settings', { ...s.settings(), creditChargeDay: 10, overdraftLimit: 10000 });
        })""")
        async def imp(path):
            await page.goto(URL + '#/fin/tx'); await page.wait_for_timeout(200)
            await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(500)
            await page.set_input_files('#imp-file', path); await page.wait_for_timeout(900)
            if await page.locator('button:has-text("תצוגה מקדימה")').count(): await page.click('text=תצוגה מקדימה'); await page.wait_for_timeout(600)
            btn = page.locator('.card button.btn:text-is("ייבוא"), .card button.btn:text-is("עדכון היתרה מהקובץ")').first
            tag = path.split('/')[-1].split('.')[0]
            await page.screenshot(path=f'tests/shots/journey-imp-{tag}-preview.png', full_page=True)
            await btn.click(); await page.wait_for_timeout(1500)
            await page.screenshot(path=f'tests/shots/journey-imp-{tag}-summary.png', full_page=True)
            return await page.locator('.card h2').first.inner_text()
        S = lambda: page.evaluate(STATE)

        # 1. the bank file: balance = the bank's figure, no duplicates
        await imp('/tmp/j_L1.csv')
        s1 = json.loads(await S())
        check('1. bank import: balance equals the bank figure', abs(s1['bal'] - bal1) < 0.01, f"{s1['bal']} vs {bal1}")
        check('1. balance date is the bank\'s, not the import time', s1['anchor']['asOf'] == '2026-12-16' and s1['anchor']['asOfTime'] == '18:00', json.dumps(s1['anchor']))
        # 2. the card file
        await imp('/tmp/j_MX1.csv')
        s2 = json.loads(await S())
        check('2. no duplicates after both files', s2['dupes'] == 0 and s2['merges'] == 0, json.dumps({k: s2[k] for k in ['dupes', 'merges']}))
        # 3. first time: the user teaches each new merchant once (one decision per merchant)
        taught = await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/screens/smart.js')]).then(async ([s, sm]) => {
          const map = { 'שופרסל': 'c-food', 'רב קו': 'c-tr', 'קרוספיט': 'c-cf', 'בר שכונתי': 'c-out', 'מסעדת הים': 'c-out', 'קפה גרג': 'c-out', 'סינמה': 'c-out', 'סופר פארם': 'c-health', 'KSP': 'c-misc' };
          const seen = new Set(); let n = 0;
          for (const t of s.all('transactions')) {
            if (!t.needsReview && t.categoryId) continue;
            const k = Object.keys(map).find((m) => (t.merchant || '').includes(m));
            if (!k || seen.has(k)) continue;
            seen.add(k); n++;
            const u = { ...t, categoryId: map[k], needsReview: false }; delete u.autoCat;
            await s.put('transactions', u); await sm.learn([u]);
          }
          return n; })""")
        s3 = json.loads(await S())
        check('3. one decision per merchant is enough', taught <= 9 and s3['review'] <= 3, json.dumps({'taught': taught, 'review': s3['review']}))
        # 4. newer, overlapping files: today's temporary rows, then the final ones, plus the card file again
        await imp('/tmp/j_L2.csv')
        s4 = json.loads(await S())
        check('4. temporary rows arrive as temporary', s4['pending'] == 2, str(s4['pending']))
        check('4. balance = the bank figure including today', abs(s4['bal'] - bal2) < 0.01, f"{s4['bal']} vs {bal2}")
        before_l3 = s4
        await imp('/tmp/j_L3.csv')
        s5 = json.loads(await S())
        check('5. temporary rows became final: updated, not duplicated', s5['pending'] == 0 and s5['n'] == s4['n'] + today_new, json.dumps({'n': [s4['n'], s5['n']], 'today_new': today_new, 'pending': s5['pending']}))
        check('5. identical real rides all kept, none doubled', s5['rides'] == rides_expected, f"{s5['rides']} vs {rides_expected}")
        check('5. balance = the latest bank figure', abs(s5['bal'] - bal3) < 0.01, f"{s5['bal']} vs {bal3}")
        await imp('/tmp/j_MX2.csv')
        s6 = json.loads(await S())
        new_rows = s6['budgetN'] - s5['budgetN']
        check('6. overlapping card file: only the new purchases', s6['dupes'] == 0, json.dumps({'new': new_rows, 'dupes': s6['dupes']}))
        rate = s6['auto'] / max(1, s6['budgetN'])
        check('6. at least 95% of transactions handled automatically', rate >= 0.95, f'{rate:.3f} ({s6["auto"]}/{s6["budgetN"]})')
        # 7. the plan: recommended budget from real behaviour, protected categories not cut, capacity, breakdown
        pl = s6['plan']
        check('7. a full plan exists', pl['status'] == 'ok', json.dumps(pl.get('missing')))
        rec = {r[0]: r for r in pl['rec']}
        food = rec.get('סופר ומכולת')
        check('7. food: recommended at least what is really spent (protected)', food and food[2] == 'protected' and food[1] >= (food[3] or 0), json.dumps(food, ensure_ascii=False))
        check('7. CrossFit kept', rec.get('קרוספיט') and rec['קרוספיט'][1] >= 450, json.dumps(rec.get('קרוספיט'), ensure_ascii=False))
        misc = rec.get('שונות')
        check('7. the laptop is not the habit, and its cost is not deleted', misc and misc[3] is not None and misc[3] < 1000 and pl['irregular'] > 0, json.dumps({'misc': misc, 'irregular': pl.get('irregular')}, ensure_ascii=False))
        check('7. income from actual salary', pl['income']['source'] == 'actual' and abs(pl['income']['amount'] - 9000) < 1, json.dumps(pl['income']))
        check('7. before approval: a labelled estimate, no safe number', s6['cap']['status'] == 'estimate' and s6['cap']['amount'] is None and s6['cap'].get('estimate') is not None, json.dumps(s6['cap']))
        check('7. breakdown adds up to the forecast', s6['parts'] is not None and abs(s6['parts'] - s6['est']) < 0.05, f"{s6['parts']} vs {s6['est']}")
        await page.goto(URL + '#/home'); await page.wait_for_timeout(900)
        check('8. home leads with "can spend until salary"', await page.locator('.fin .fin-label:text-is("אפשר להוציא עד המשכורת")').count() == 1)
        await page.screenshot(path='tests/shots/journey-home.png', full_page=True)
        await page.goto(URL + '#/fin/budget'); await page.wait_for_timeout(900)
        await page.screenshot(path='tests/shots/journey-plan.png', full_page=True)
        approve = page.locator('button:has-text("אישור התוכנית")')
        if await approve.count():
            await approve.click(); await page.wait_for_timeout(400); await page.click('dialog button:has-text("אישור"), .sheet button:has-text("אישור"), button.btn:has-text("אישור") >> nth=-1'); await page.wait_for_timeout(1200)
        approved = json.loads(await page.evaluate("import('./js/data/store.js').then(s => JSON.stringify(!!s.settings().plan))"))
        check('8. plan approved with one action', approved)
        capA = json.loads(await page.evaluate("""Promise.all([import('./js/data/store.js'), import('./js/core/plan.js'), import('./js/core/dates.js')]).then(([s, P, D]) => { const st = s.snapshot(); const t = D.todayISO(st.settings.timezone); const c = P.spendingCapacity(st, t, P.buildPlan(st, t)); return JSON.stringify({ status: c.status, amount: c.amount }); })"""))
        check('8. after approval: the number is computed', capA['status'] == 'ok' and capA['amount'] is not None, json.dumps(capA))
        # 9. purchase check against the plan
        await page.goto(URL + '#/fin/afford'); await page.wait_for_timeout(700)
        await page.fill('input.amount, .afford-form input[inputmode=decimal] >> nth=0', '600'); await page.wait_for_timeout(900)
        check('9. purchase check shows the effect on the plan', await page.locator('.cmp:has-text("אפשר להוציא עד המשכורת")').count() == 1)
        await page.screenshot(path='tests/shots/journey-afford.png', full_page=True)
        # 10. undo the last bank import: balance and temporary rows come back exactly
        await page.goto(URL + '#/fin/import'); await page.wait_for_timeout(600)
        rows = page.locator('.row button:has-text("ביטול")')
        # the list is newest first: MX2, L3, ... -> undo MX2 then L3
        for _ in range(2):
            await rows.first.click(); await page.wait_for_timeout(300); await page.click('.sheet button.danger, dialog button.danger, button.btn.danger >> nth=0'); await page.wait_for_timeout(1200)
        s7 = json.loads(await S())
        check('10. undo: back to the previous file\'s balance and temporary rows', abs(s7['bal'] - bal2) < 0.01 and s7['pending'] == 2 and s7['n'] == before_l3['n'], json.dumps({'bal': [s7['bal'], bal2], 'pending': s7['pending'], 'n': [s7['n'], before_l3['n']]}))
        # 11. health check on the final data
        await imp('/tmp/j_L3.csv'); await imp('/tmp/j_MX2.csv')
        s8 = json.loads(await S())
        check('11. after redo: same result, health check finds nothing to fix', s8['dupes'] == 0 and s8['merges'] == 0 and s8['n'] == s6['n'] and abs(s8['bal'] - bal3) < 0.01, json.dumps({'n': [s8['n'], s6['n']], 'dupes': s8['dupes']}))
        check('no page errors', not errs, '; '.join(errs[:3]))
        await b.close()
    for r in results: print('  '.join(map(str, r)))
    fails = [r for r in results if r[0] == 'FAIL']
    print(f"\n{len(results) - len(fails)} passed, {len(fails)} failed"); sys.exit(1 if fails else 0)
asyncio.run(main())
