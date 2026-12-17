// Local, rule-based recommendations. No AI service: statistics and comparisons over the user's own data.
// Every insight states what was found, the data behind it, the period, why it matters, a possible action,
// an estimated money effect and how certain it is. Nothing is applied automatically.
import * as F from './finance.js';
import { addDays, dayOfWeek, diffDays } from './dates.js';

const r0 = (n) => Math.round(n);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function completedCycles(state, today, n) {
  const sd = state.settings.cycleStartDay;
  const cur = F.cycleOf(today, sd).key;
  const out = [];
  for (let i = 1; i <= n; i++) out.push(F.cycleByKey(F.shiftCycleKey(cur, -i), sd));
  return out;
}
function hasDataIn(state, cyc) { return state.transactions.some((t) => t.date >= cyc.start && t.date <= cyc.end && F.KINDS[t.kind]?.budget === 1); }
const catName = (state, id) => state.categories.find((c) => c.id === id)?.name || id;
const conf = (n, need) => (n >= need + 2 ? 'גבוהה' : n >= need ? 'בינונית' : 'נמוכה');

export function computeInsights(state, today) {
  const out = [];
  const cycles = completedCycles(state, today, 4).filter((c) => hasDataIn(state, c));
  const ncy = cycles.length;
  const perCycle = cycles.map((c) => ({ c, spent: F.spendingByCategory(state, c.key), budget: F.budgetFor(state, c.key).items }));
  const label = (c) => `${F.fmtDate(c.start)}–${F.fmtDate(c.end)}`;
  const period = ncy ? `${F.fmtDate(cycles[ncy - 1].start, { year: true })} – ${F.fmtDate(cycles[0].end, { year: true })} (${ncy} מחזורים)` : '';

  // 1–2. Budget realism per category (repeated over / under)
  if (ncy >= 2) {
    for (const cat of state.categories.filter((c) => !c.archived && c.group === 'variable')) {
      const vals = perCycle.map((p) => ({ spent: p.spent[cat.id] || 0, budget: p.budget[cat.id] || 0 }));
      const budget = Number(cat.budget) || 0;
      const avg = vals.reduce((a, v) => a + v.spent, 0) / ncy;
      const overN = vals.filter((v) => v.budget > 0 && v.spent > v.budget * 1.1).length;
      const underN = vals.filter((v) => v.budget > 0 && v.spent < v.budget * 0.7).length;
      if (budget > 0 && overN >= Math.ceil(ncy * 0.66) && avg > budget) {
        out.push({ key: `over:${cat.id}`, domain: 'כספים', title: `${cat.name}: התקציב לא תואם את המציאות`,
          finding: `ב־${overN} מתוך ${ncy} המחזורים האחרונים ההוצאה עברה את התקציב. ממוצע: ${F.fmtMoney(avg)} לעומת תקציב של ${F.fmtMoney(budget)}.`,
          evidence: perCycle.map((p, i) => `${label(p.c)}: ${F.fmtMoney(vals[i].spent)}`).join(' · '), period,
          why: 'תקציב שנחרג באופן קבוע מאבד את ערכו ככלי, והתחזית לסוף החודש נעשית אופטימית מדי.',
          action: { type: 'budget', label: `לבחון תקציב ריאלי (~${F.fmtMoney(Math.ceil(avg / 10) * 10)}) או תוכנית צמצום`, categoryId: cat.id, amount: Math.ceil(avg / 10) * 10 },
          impact: -(avg - budget), confidence: conf(ncy, 2), limits: 'ממוצע פשוט. מחזורים עם עסקאות חסרות מורידים את הדיוק.' });
      } else if (budget > 0 && avg > 0 && vals.filter((v) => v.spent > 0).length >= Math.ceil(ncy / 2) && underN >= Math.ceil(ncy * 0.66) && avg < budget * 0.7 && budget - avg >= 50) {
        out.push({ key: `under:${cat.id}`, domain: 'כספים', title: `${cat.name}: נשאר כסף באופן קבוע`,
          finding: `ב־${underN} מתוך ${ncy} מחזורים ההוצאה הייתה נמוכה ב־30% ומעלה מהתקציב. ממוצע ${F.fmtMoney(avg)} מתוך ${F.fmtMoney(budget)}.`,
          evidence: perCycle.map((p, i) => `${label(p.c)}: ${F.fmtMoney(vals[i].spent)}`).join(' · '), period,
          why: 'כסף שמתוקצב ולא נוצל יכול לעבור לקרן הביטחון במקום להתפזר.',
          action: { type: 'budget', label: `להקטין ל־${F.fmtMoney(Math.ceil(avg / 10) * 10)} ולהעביר את ההפרש לחיסכון`, categoryId: cat.id, amount: Math.ceil(avg / 10) * 10 },
          impact: budget - avg, confidence: conf(ncy, 2), limits: 'אם חסרים נתונים במחזורים מסוימים, ההוצאה נראית נמוכה מהאמת.' });
      }
    }
  }

  // 3. Small frequent purchases that add up (last 60 days)
  const since60 = addDays(today, -60);
  const recent = state.transactions.filter((t) => t.date >= since60 && t.date <= today && F.KINDS[t.kind]?.budget === 1);
  const byM = {};
  for (const t of recent) { const k = F.normMerchant(String(t.merchant || '').replace(/\d+/g, '')); if (k.length < 3) continue; (byM[k] ||= { name: t.merchant, n: 0, sum: 0 }); byM[k].n++; byM[k].sum += F.personalAmount(t); }
  const small = Object.values(byM).filter((m) => m.n >= 8 && m.sum / m.n <= 45).sort((a, b) => b.sum - a.sum).slice(0, 2);
  for (const m of small) {
    const monthly = (m.sum / 60) * 30.4;
    out.push({ key: `small:${F.normMerchant(m.name)}`, domain: 'הרגלים', title: `קניות קטנות ב${m.name}`,
      finding: `${m.n} עסקאות ב־60 הימים האחרונים, בממוצע ${F.fmtMoney(m.sum / m.n, { decimals: true })}. יחד: כ־${F.fmtMoney(monthly)} בחודש.`,
      evidence: `סה״כ ${F.fmtMoney(m.sum)} ב־60 יום`, period: `${F.fmtDate(since60, { year: true })} – ${F.fmtDate(today, { year: true })}`,
      why: 'הוצאות קטנות ותכופות כמעט לא מורגשות, אבל מצטברות לסכום של תשלום קבוע.',
      action: { type: 'task', label: 'לבדוק מה נקנה שם בדרך כלל, ואם אפשר לרכז את זה בקנייה שבועית', title: `לבדוק הרגלי קנייה ב${m.name}` },
      impact: monthly * 0.3, confidence: conf(Math.floor(m.n / 4), 2), limits: 'ההשפעה מניחה צמצום של כשליש. לא ידוע מה בדיוק נקנה.' });
  }

  // 4. Weekend vs weekday (correlation, not cause)
  const since90 = addDays(today, -90);
  const days = {};
  for (const t of state.transactions) if (t.date >= since90 && t.date <= today && F.KINDS[t.kind]?.budget === 1 && state.categories.find((c) => c.id === t.categoryId)?.group === 'variable') days[t.date] = (days[t.date] || 0) + F.personalAmount(t);
  const span = Math.min(90, diffDays(Object.keys(days).sort()[0] || today, today) + 1);
  if (span >= 42) {
    let we = 0, wd = 0, nwe = 0, nwd = 0;
    for (let d = addDays(today, -span + 1); d <= today; d = addDays(d, 1)) { const dw = dayOfWeek(d); const v = days[d] || 0; if (dw === 5 || dw === 6) { we += v; nwe++; } else { wd += v; nwd++; } }
    const a = we / Math.max(1, nwe), b = wd / Math.max(1, nwd);
    if (a > b * 1.4 && a - b > 30) out.push({ key: 'weekend', domain: 'הרגלים', title: 'סופי שבוע יקרים יותר',
      finding: `בממוצע ${F.fmtMoney(a)} ביום שישי–שבת לעומת ${F.fmtMoney(b)} ביום חול (הוצאות משתנות).`, evidence: `${span} ימים של נתונים`, period: `${span} הימים האחרונים`,
      why: 'זה קשר סטטיסטי, לא הוכחה לסיבה. אם זה מתאים לך — אפשר לתכנן מראש מסגרת לסוף השבוע.',
      action: { type: 'experiment', label: 'ניסוי: מסגרת קבועה לסוף שבוע למשך 4 שבועות', title: 'ניסוי: תקציב מראש לסופי שבוע' },
      impact: (a - b) * 2 * 4.3 * 0.3, confidence: conf(Math.floor(span / 21), 2), limits: 'עסקאות אשראי נספרות לפי יום הרכישה. ימים בלי עסקאות נספרים כאפס.' });
  }

  // 5. Delivery orders trend (merchant contains wolt)
  const wolt = state.transactions.filter((t) => /wolt|וולט/i.test(t.merchant || '') && F.KINDS[t.kind]?.budget === 1);
  if (ncy >= 2 && wolt.length >= 4) {
    const per = cycles.map((c) => wolt.filter((t) => t.date >= c.start && t.date <= c.end)).map((arr) => ({ n: arr.length, sum: arr.reduce((a, t) => a + F.personalAmount(t), 0) }));
    const avg = per.reduce((a, p) => a + p.sum, 0) / ncy;
    out.push({ key: 'wolt', domain: 'הרגלים', title: 'משלוחי Wolt',
      finding: `בממוצע ${F.fmtMoney(avg)} למחזור על Wolt (${per.map((p) => p.n).join(' / ')} הזמנות במחזורים האחרונים, מהחדש לישן).`,
      evidence: per.map((p, i) => `${label(cycles[i])}: ${F.fmtMoney(p.sum)}`).join(' · '), period,
      why: 'האבחון מצא שבשבועות בלי הכנה מראש עולות ההוצאות על אוכל מוכן ומשלוחים.',
      action: { type: 'experiment', label: 'ניסוי: עד 2 הזמנות במחזור, עם תכנון ארוחות ביום ראשון', title: 'ניסוי: עד 2 הזמנות Wolt במחזור' },
      impact: avg * 0.5, confidence: conf(ncy, 2), limits: 'הזמנות שלא דרך Wolt לא נכללות.' });
  }

  // 6. Overdraft interest
  const interest = state.transactions.filter((t) => /ריבית חובה/.test(t.merchant || '') && t.date >= addDays(today, -120));
  if (interest.length) {
    const sum = interest.reduce((a, t) => a + t.amount, 0);
    out.push({ key: 'interest', domain: 'כספים', title: 'המינוס עולה כסף',
      finding: `חויבו ${F.fmtMoney(sum, { decimals: true })} ריבית חובה ב־4 החודשים האחרונים (${interest.length} חיובים) — בערך ${F.fmtMoney((sum / 4) * 12)} בשנה.`,
      evidence: interest.map((t) => `${F.fmtDate(t.date)}: ${F.fmtMoney(t.amount, { decimals: true })}`).join(' · '), period: '120 הימים האחרונים',
      why: 'כל שקל שיוצא מהמינוס חוסך ריבית. זה תומך במטרה "יציאה מהמינוס".',
      action: { type: 'goal', label: 'להגדיר יעד: לסיים כל חודש בלי מינוס עד תאריך שתבחר', name: 'לסיים חודש בלי מינוס', category: 'כספים' },
      impact: sum / 4, confidence: 'גבוהה', limits: 'לפי חיובי הריבית שבדוח הבנק בלבד.' });
  }

  // 7. Structural deficit: spending vs salary income per cycle
  if (ncy >= 2) {
    const rows = cycles.map((c) => {
      let inc = 0, sp = 0;
      for (const t of state.transactions) { if (t.date < c.start || t.date > c.end) continue; const k = F.KINDS[t.kind]; if (!k) continue; if (k.income) inc += t.amount; }
      sp = Object.values(F.spendingByCategory(state, c.key)).reduce((a, b) => a + b, 0);
      return { c, inc, sp };
    }).filter((r) => r.inc > 0);
    const def = rows.filter((r) => r.sp > r.inc);
    if (rows.length >= 2 && def.length >= Math.ceil(rows.length * 0.66)) {
      const avgGap = def.reduce((a, r) => a + (r.sp - r.inc), 0) / def.length;
      out.push({ key: 'deficit', domain: 'כספים', title: 'ההוצאות גבוהות מההכנסה',
        finding: `ב־${def.length} מתוך ${rows.length} מחזורים ההוצאות התקציביות עברו את ההכנסה, בממוצע ב־${F.fmtMoney(avgGap)}.`,
        evidence: rows.map((r) => `${label(r.c)}: הכנסה ${F.fmtMoney(r.inc)}, הוצאות ${F.fmtMoney(r.sp)}`).join(' · '), period,
        why: 'זה הפער שמחזיק את המינוס. סגירה שלו היא תנאי לשלושה חודשים רצופים עם עודף.',
        action: { type: 'goal', label: 'להגדיר יעד: שלושה מחזורים רצופים עם עודף', name: 'שלושה מחזורים רצופים עם עודף', category: 'כספים' },
        impact: avgGap, confidence: conf(rows.length, 2), limits: 'הכנסה = רק תנועות שסווגו כהכנסה (משכורת). מתנות והחזרים לא נספרים.' });
    }
  }

  // 8. Savings habit: planned surplus but no deposits
  const ps = F.plannedSurplus(state, today);
  const deposits = state.transactions.filter((t) => t.kind === 'savings_deposit' && t.date >= addDays(today, -62));
  if (ps.surplus > 100 && !deposits.length && state.transactions.length >= 30 && (Number(state.settings.emergencyFundTarget) || 0) > 0) {
    const amt = Math.floor((ps.surplus * 0.6) / 50) * 50;
    out.push({ key: 'autosave', domain: 'כספים', title: 'העודף המתוכנן לא מגיע לחיסכון',
      finding: `התקציב משאיר עודף מתוכנן של ${F.fmtMoney(ps.surplus)} בחודש, אבל לא נרשמו הפקדות לחיסכון בחודשיים האחרונים.`,
      evidence: `קרן ביטחון: ${F.fmtMoney(F.savingsBalance(state))} מתוך ${F.fmtMoney(state.settings.emergencyFundTarget)}`, period: '62 הימים האחרונים',
      why: 'עודף שלא מועבר מיד לחיסכון נוטה להיעלם בהוצאות השוטפות.',
      action: { type: 'task', label: `הוראת קבע של ${F.fmtMoney(amt)} לחיסכון יום אחרי המשכורת`, title: `לקבוע הוראת קבע של ${amt} ₪ לחיסכון ב־6 לחודש` },
      impact: amt, confidence: 'בינונית', limits: 'כדאי להתחיל רק כשהחשבון לא במינוס, או בסכום קטן יותר.' });
  }

  // 9. Goals & tasks hygiene
  for (const g of state.goals.filter((x) => x.status === 'active')) {
    const ms = g.milestones || [];
    const late = ms.filter((m) => !m.done && m.date && m.date < addDays(today, -7));
    if (late.length >= 2) out.push({ key: `late:${g.id}`, domain: 'מטרות', title: `${g.name}: אבני דרך שעבר מועדן`,
      finding: `${late.length} אבני דרך פתוחות שהמועד שלהן עבר לפני יותר משבוע.`, evidence: late.map((m) => `${m.title} (${F.fmtDate(m.date)})`).join(' · '), period: 'עד היום',
      why: 'תאריכים שלא מתעדכנים הופכים את רשימת המשימות לרעש. עדיף לקבוע מועד חדש ריאלי, או לוותר במודע.',
      action: { type: 'open', label: 'לעבור על אבני הדרך ולקבוע מועדים חדשים', href: '#/tasks?view=overdue' }, impact: 0, confidence: 'גבוהה', limits: '' });
    if (!ms.length && g.metricSource === 'none' && (Date.now() - (g.createdAt || 0)) > 7 * 86400000) out.push({ key: `nostep:${g.id}`, domain: 'מטרות', title: `${g.name}: אין צעד ראשון`,
      finding: 'למטרה אין אבני דרך ואין מדד מספרי.', evidence: '', period: '', why: 'מטרה בלי צעד מוגדר קשה לקדם. מספיקה אבן דרך אחת קטנה עם תאריך.',
      action: { type: 'task', label: 'להגדיר צעד ראשון לשבועיים הקרובים', title: `צעד ראשון: ${g.name}`, goalId: g.id }, impact: 0, confidence: 'גבוהה', limits: '' });
  }
  const postponed = (state.tasks || []).filter((t) => t.status === 'open' && (t.postponements || []).length >= 3);
  for (const t of postponed.slice(0, 2)) out.push({ key: `postponed:${t.id}`, domain: 'מטרות', title: `"${t.title}" נדחתה ${t.postponements.length} פעמים`,
    finding: `סיבות שנרשמו: ${[...new Set(t.postponements.map((p) => p.reason).filter(Boolean))].join(', ') || 'לא נרשמו'}.`, evidence: '', period: '',
    why: 'משימה שנדחית שוב ושוב בדרך כלל גדולה מדי או לא מוגדרת. פירוק לצעד של 15 דקות עוזר.',
    action: { type: 'open', label: 'לפרק לתתי־משימות', href: '#/tasks?view=all' }, impact: 0, confidence: 'בינונית', limits: '' });

  // 10. Career: salary talk approaching with thin preparation
  const career = state.career || [];
  const logN = career.filter((c) => ['achievement', 'initiative', 'feedback'].includes(c.type)).length;
  const talk = state.goals.flatMap((g) => (g.milestones || []).filter((m) => !m.done && m.date && /שכר/.test(m.title) && m.date >= today && m.date <= addDays(today, 21)));
  if (talk.length && logN < 3) out.push({ key: 'careerprep', domain: 'קריירה', title: 'שיחת השכר מתקרבת',
    finding: `"${talk[0].title}" ב־${F.fmtDate(talk[0].date)}, וביומן ההישגים יש ${logN} רשומות.`, evidence: '', period: '',
    why: 'שיחת שכר נשענת על הישגים מתועדים עם תוצאות. בלי רשימה כזו קל לשכוח את הדברים החזקים.',
    action: { type: 'open', label: 'לרשום 5 הישגים ויוזמות מהשנה', href: '#/career?tab=log' }, impact: 0, confidence: 'גבוהה', limits: '' });

  // 11. Recurring service price increase (same merchant, fixed categories)
  const fixedIds = new Set(state.categories.filter((c) => c.group === 'fixed').map((c) => c.id));
  const byFixed = {};
  for (const t of state.transactions) if (fixedIds.has(t.categoryId) && F.KINDS[t.kind]?.budget === 1) (byFixed[F.normMerchant(t.merchant)] ||= []).push(t);
  for (const arr of Object.values(byFixed)) {
    if (arr.length < 3) continue;
    arr.sort((a, b) => (a.date < b.date ? -1 : 1));
    const last = arr[arr.length - 1], prev = arr[arr.length - 2];
    if (last.amount > prev.amount * 1.05 && last.amount - prev.amount >= 3 && last.amount < prev.amount * 2) out.push({ key: `price:${F.normMerchant(last.merchant)}:${last.amount}`, domain: 'כספים', title: `${last.merchant}: המחיר עלה`,
      finding: `החיוב האחרון ${F.fmtMoney(last.amount, { decimals: true })} לעומת ${F.fmtMoney(prev.amount, { decimals: true })} בפעם הקודמת.`, evidence: arr.slice(-4).map((t) => `${F.fmtDate(t.date)}: ${F.fmtMoney(t.amount, { decimals: true })}`).join(' · '), period: '',
      why: 'עליית מחיר במנוי היא הזדמנות טובה לבדוק אם הוא עדיין שווה, או לבקש הנחה.',
      action: { type: 'task', label: 'לבדוק את השינוי מול הספק', title: `לבדוק עליית מחיר — ${last.merchant}` }, impact: last.amount - prev.amount, confidence: 'בינונית', limits: 'ייתכן שזה חיוב חד־פעמי או הפרש שער.' });
  }

  return out.sort((a, b) => (b.impact || 0) - (a.impact || 0));
}

export function visibleInsights(state, today, decisions) {
  const dec = new Map((decisions || []).map((d) => [d.key, d]));
  return computeInsights(state, today).filter((i) => {
    const d = dec.get(i.key);
    if (!d) return true;
    if (d.decision === 'snooze') return d.until && d.until <= today;
    return false;
  });
}
