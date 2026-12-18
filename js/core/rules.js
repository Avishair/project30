// PROJECT 30 - local recommendation rules (spec section 7). Deterministic, on the device, no AI service.
// Each rule: a stable id and version, the sources it rests on, what it needs, when it fires, when it is
// suppressed, how urgent it is, and an estimate that comes only from the calculation engine.
// Copy never invents an amount: every number in a message is a computed fact passed in.
// Rules that need an input the app does not have stay silent (see `blockedBy`), they do not guess.
import * as F from './finance.js';
import * as P from './plan.js';
import { addDays, diffDays, dayOfWeek } from './dates.js';

const fm = (n, o) => F.fmtMoney(n, o);
const fd = (d) => F.fmtDate(d);
const URG = { safety: 0, action: 1, info: 2, learn: 3 };
const CONF = { high: 'גבוהה', medium: 'בינונית', low: 'נמוכה' };

// ---------- Context: computed once per refresh ----------
export function context(state, today) {
  const plan = P.buildPlan(state, today);
  const cap = P.spendingCapacity(state, today, plan);
  const f = F.freeUntilSalary(state, today, { scenario: 'realistic' });
  const sd = state.settings.cycleStartDay;
  const cur = F.cycleOf(today, sd);
  const prev = F.cycleByKey(F.shiftCycleKey(cur.key, -1), sd);
  const hab = plan.hab || F.habits(state, today);
  const stale = cap.blockers?.some((b) => b.code === 'stale') || !F.estimatedBalance(state, today);
  const dupes = cap.blockers?.some((b) => b.code === 'dupes');
  return { state, today, plan, cap, f, sd, cur, prev, hab, stale, dupes, unreliable: stale || dupes };
}
// Only bank files prove that every movement of a day is known (manual entries do not).
function bankFileCover(state) {
  const ims = (state.settings.imports || []).filter((im) => im.source === 'bank' && im.from);
  if (!ims.length) return null;
  return { from: ims.reduce((m, x) => (x.from < m ? x.from : m), ims[0].from), to: ims.reduce((m, x) => (x.to > m ? x.to : m), ims[0].to) };
}
const catName = (state, id) => state.categories.find((c) => c.id === id)?.name || '';
const item = (rule, o) => ({ ruleId: rule.id, version: rule.version, sources: rule.sources, key: o.key || rule.id, domain: o.domain || 'כספים',
  urgency: URG[rule.urgency], confidence: o.confidence || 'בינונית', impact: o.impact || 0, pool: o.pool || null, topic: o.topic || rule.topic || null, successMetric: rule.successMetric, ...o });

// ---------- The rules ----------
export const RULES = [
  { id: 'R01', version: 1, sources: ['S4'], urgency: 'safety', needs: ['balance'], successMetric: 'היתרה עדכנית ואין כפילויות פתוחות',
    run(c) {
      if (!c.cap.blockers?.length) return null;
      const b = c.cap.blockers[0];
      return item(this, { title: 'צריך לאמת את היתרה לפני שאחשב כמה אפשר להוציא', finding: `${b.text}.`, why: 'מספר על יתרה לא עדכנית או עם כפילות פתוחה יכול להטעות. אימות אחד מרוכז מספיק.',
        action: { type: 'open', label: b.action, href: b.code === 'stale' ? '#/fin/import' : '#/fin/tx?filter=review' }, confidence: 'גבוהה' });
    } },
  { id: 'R02', version: 2, sources: ['S4'], urgency: 'safety', needs: ['balance', 'salary'], successMetric: 'הבסיס לא יורד מתחת לרצפה',
    run(c) {
      if (c.unreliable || !(c.cap.gap > 0)) return null;
      // Only the bank's limit: a target out of reach is not an uncovered charge.
      const low = (c.cap.series || []).reduce((m, p) => (((p.low ?? p.base) < (m.low ?? m.base)) ? p : m), (c.cap.series || [])[0]);
      if (!low || (low.low ?? low.base) >= c.cap.floor) return null;
      const floorGap = Math.round((c.cap.floor - (low.low ?? low.base)) * 100) / 100;
      const d = low.date;
      const due = c.cap.events.filter((e) => e.type === 'known' && e.date <= d && e.amount < 0).slice(-2);
      return item(this, { title: `חיובים לא מכוסים עד ${fd(d)}`, finding: `גם בלי הוצאות גמישות, חסרים ${fm(floorGap, { decimals: true })} כדי לא לחצות את מסגרת הבנק.${due.length ? ` חיובים קרובים: ${due.map((e) => `${e.label} ${fm(-e.amount)} (${fd(e.date)})`).join(', ')}.` : ''}`,
        why: 'עדיף לדעת עכשיו ולבחור: לדחות הוצאה לא דחופה, לבדוק מועד חיוב, או לברר עם הבנק. זה לא אומר שחיוב בוטל.',
        action: { type: 'open', label: 'לראות את הפירוט', href: '#/fin/flow' }, impact: c.cap.gap, confidence: 'גבוהה' });
    } },
  { id: 'R03', version: 1, sources: ['S3', 'S4', 'S9'], urgency: 'action', needs: ['balance', 'salary', 'budget'], successMetric: 'ההוצאה הגמישה נשארת בתוך כושר ההוצאה',
    run(c) {
      // also before a plan is approved: then the figure is the labelled estimate
      if (c.unreliable || !['ok', 'estimate'].includes(c.cap.status) || c.cap.gap > 0) return null;
      const amt = c.cap.status === 'ok' ? c.cap.amount : c.cap.estimate;
      const diff = c.cap.budgetLeft - amt;
      if (diff < 1) return null;
      return item(this, { title: `נותרו ${fm(c.cap.budgetLeft)} בתקציב, אבל ${c.cap.status === 'ok' ? '' : 'לפי אומדן '}${fm(amt)} תואמים לתזרים`, finding: c.cap.binding?.kind === 'target' ? `כדי לעמוד ביעד סוף המחזור, הפער הוא ${fm(diff)}.` : `ב-${fd(c.cap.binding?.date)} העו״ש מגיע למסגרת. הפער: ${fm(diff)}.`,
        why: 'מסגרת המינוס איננה כסף. תקציב קטגוריה הוא ארגון, לא אישור לחצות את התזרים.', action: { type: 'explain', label: 'איך זה חושב?' }, impact: diff, confidence: 'גבוהה' });
    } },
  { id: 'R04', version: 1, sources: [], urgency: 'info', automated: true, note: 'מתבצע אוטומטית בייבוא ובבדיקת התקינות; ספק נשאר ברשימת החריגים', run() { return null; } },
  { id: 'R05', version: 1, sources: ['S4', 'S5'], urgency: 'info', needs: ['recurring'], successMetric: 'ההוצאה התקופתית מכוסה במועדה',
    run(c) {
      const out = [];
      for (const r of c.state.recurring || []) {
        if (!r.active || r.kind === 'income' || (Number(r.everyMonths) || 1) <= 1) continue;
        const next = F.occurrences(r, c.today, addDays(c.today, 75))[0];
        if (!next) continue;
        const monthly = Number(r.amount) / Number(r.everyMonths);
        out.push(item(this, { key: `R05:${r.id}:${next}`, title: `${r.name}: ${fm(r.amount)} ב-${fd(next)}`, finding: `זו הוצאה של פעם ב-${r.everyMonths} חודשים. בתוכנית היא נספרת כ-${fm(monthly)} לכל מחזור, ובתזרים במועד האמיתי שלה, פעם אחת.`,
          why: 'הוצאה שלא חוזרת כל חודש מפתיעה רק כשלא מכינים לה מקום מראש.', action: { type: 'open', label: 'לתזרים', href: '#/fin/flow' }, confidence: 'גבוהה' }));
      }
      return out;
    } },
  { id: 'R06', version: 1, sources: ['S1', 'S8'], urgency: 'action', needs: ['history'], successMetric: 'תקציב מוגן לא נמוך מהבסיס',
    run(c) {
      if (c.plan.status !== 'ok') return null;
      return c.plan.rec.filter((r) => r.care === 'protected' && r.typical && r.current > 0 && r.current < r.typical - 1 && r.certainty !== 'range').map((r) => item(this, { key: `R06:${r.id}`, pool: r.id,
        title: `${r.name}: התקציב נמוך ממה שאתה באמת צריך`, finding: `התקציב ${fm(r.current)}, וההוצאה הטיפוסית שלך ${fm(r.typical)}.`, why: 'צרכים בסיסיים לא אמורים לממן את התוכנית. אם אין דרך לכסות אותם, עדיף לראות את הפער האמיתי.',
        action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, impact: r.typical - r.current, confidence: r.certainty === 'high' ? 'גבוהה' : 'נמוכה' }));
    } },
  { id: 'R07', version: 1, sources: ['S2', 'S8'], urgency: 'action', needs: ['history3'], successMetric: 'ההוצאה בקטגוריה חוזרת קרוב לבסיס האישי',
    run(c) {
      if (c.plan.status !== 'ok') return null;
      return c.plan.rec.filter((r) => r.spike && r.care !== 'protected' && !/עבודה/.test(r.name)).map((r) => {
        const fq = frequency(c, r.id);
        return item(this, { key: `R07:${r.id}:${c.prev.key}`, pool: r.id, title: `${r.name}: עלייה לעומת ההרגל שלך`,
          finding: `במחזור האחרון ${fm(r.spike.last)}, לעומת כ-${fm(r.spike.earlier)} לפני כן.${fq ? ` ${fq.lastN} עסקאות בממוצע ${fm(fq.lastAvg)}, לעומת ${fq.earlierN} בממוצע ${fm(fq.earlierAvg)}.` : ''}`,
          why: r.care === 'quality' ? 'זה חלק מאיכות החיים. ההצעה היא רק לחזור קרוב להרגל, לא לוותר.' : 'חזרה להרגל הקודם משחררת כסף בלי לשנות את אורח החיים.',
          action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, impact: r.spike.last - (r.amount || r.spike.earlier), confidence: 'בינונית' });
      });
    } },
  { id: 'R08', version: 1, sources: ['S1', 'S2'], urgency: 'action', needs: ['history3', 'work-meals category'], successMetric: 'תדירות הארוחות חוזרת לדפוס הקודם',
    run(c) {
      if (c.plan.status !== 'ok') return null;
      return c.plan.rec.filter((r) => r.spike && /עבודה|צהריים/.test(r.name)).map((r) => {
        const fq = frequency(c, r.id);
        if (!fq || fq.lastN <= fq.earlierN) return null;
        return item(this, { key: `R08:${r.id}:${c.prev.key}`, pool: r.id, title: `${r.name}: יותר פעמים מבעבר`,
          finding: `${fq.lastN} פעמים במחזור האחרון, לעומת כ-${fq.earlierN} לפני כן (בממוצע ${fm(fq.lastAvg)} לפעם).`,
          why: 'אם חזרה לדפוס הקודם מתאימה לך, החיסכון הוא העלות שנחסכת פחות עלות החלופה. בלי לדלג על ארוחות.',
          limits: 'עלות החלופה לא ידועה, ולכן אין כאן סכום חיסכון.', action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'בינונית' });
      }).filter(Boolean);
    } },
  { id: 'R09', version: 1, sources: ['S4'], urgency: 'info', needs: ['fixed history'], successMetric: 'השינוי נבדק',
    run(c) {
      const fixedIds = new Set(c.state.categories.filter((x) => x.group === 'fixed').map((x) => x.id));
      const by = {};
      for (const t of c.state.transactions) if (!t.trashedAt && fixedIds.has(t.categoryId) && F.KINDS[t.kind]?.budget === 1) (by[F.normMerchant(t.merchant)] ||= []).push(t);
      const out = [];
      for (const arr of Object.values(by)) {
        if (arr.length < 3) continue;
        arr.sort((a, b) => (a.date < b.date ? -1 : 1));
        const last = arr[arr.length - 1], prev = arr[arr.length - 2];
        if (last.date < addDays(c.today, -45)) continue;
        if (last.amount > prev.amount * 1.05 && last.amount - prev.amount >= 3 && last.amount < prev.amount * 2)
          out.push(item(this, { key: `R09:${F.normMerchant(last.merchant)}:${last.amount}`, title: `${last.merchant}: החיוב השתנה`,
            finding: `מ-${fm(prev.amount, { decimals: true })} ל-${fm(last.amount, { decimals: true })}. הפרש של ${fm(last.amount - prev.amount, { decimals: true })} במחזור.`, why: 'שינוי מחיר הוא הזדמנות לבדוק את המנוי. זה לא אומר שהשירות מיותר.',
            action: { type: 'task', label: 'לבדוק את השינוי מול הספק', title: `לבדוק שינוי חיוב - ${last.merchant}` }, impact: last.amount - prev.amount, confidence: 'בינונית' }));
      }
      return out;
    } },
  { id: 'R10', version: 1, sources: ['S3', 'S8'], urgency: 'info', needs: ['60 days'], successMetric: 'הסך התקופתי נשאר בגבול שבחרת',
    run(c) {
      const since = addDays(c.today, -60);
      const by = {};
      for (const t of c.state.transactions) {
        if (t.trashedAt || t.date < since || t.date > c.today || F.KINDS[t.kind]?.budget !== 1) continue;
        const k = F.normMerchant(String(t.merchant || '').replace(/\d+/g, '')); if (k.length < 3) continue;
        (by[k] ||= { name: t.merchant, n: 0, sum: 0, cat: t.categoryId }); by[k].n++; by[k].sum += F.personalAmount(t);
      }
      return Object.values(by).filter((m) => m.n >= 8 && m.sum / m.n <= 45).sort((a, b) => b.sum - a.sum).slice(0, 1).map((m) => item(this, { key: `R10:${F.normMerchant(m.name)}`, pool: m.cat, domain: 'הרגלים',
        title: `קניות קטנות ב${m.name}`, finding: `${m.n} עסקאות ב-60 הימים האחרונים, יחד ${fm(m.sum)}.`, why: 'כל קנייה לבד זניחה. אם הסך הזה גדול ממה שתרצה, אפשר לקבוע לו גבול אחד.',
        action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'בינונית' }));
    } },
  { id: 'R11', version: 1, sources: ['S4'], urgency: 'info', needs: ['history'], successMetric: 'ההוצאה מסווגת נכון',
    run(c) {
      const out = [];
      for (const [cid, hb] of Object.entries(c.hab.byCategory)) for (const u of hb.unusual || []) if (u.date >= c.prev.start) out.push(item(this, { key: `R11:${u.id}`, domain: 'הרגלים',
        title: `הוצאה חריגה: ${u.merchant || catName(c.state, cid)}`, finding: `${fm(u.amount)} ב-${fd(u.date)}, הרבה מעל הרגיל ב${catName(c.state, cid)}.`,
        why: 'היא נספרת. אם זו הוצאה חד-פעמית באמת, סמן אותה בעורך העסקה כדי שלא תשפיע על חישוב ההרגל.', action: { type: 'open', label: 'לעסקאות', href: '#/fin/tx' }, confidence: 'גבוהה' }));
      return out.slice(0, 1);
    } },
  { id: 'R12', version: 1, sources: ['S1', 'S2', 'S4'], urgency: 'action', needs: ['income', 'history'], suppressWhen: 'unreliable', successMetric: 'הפער קטן במחזורים שקולים',
    run(c) {
      if (c.unreliable || c.plan.status !== 'ok' || !(c.plan.gap > 0)) return null;
      return item(this, { title: 'ההכנסה לא מכסה תקציב ריאלי', finding: `גם בתקציב ששומר על הצרכים שלך, חסרים כ-${fm(c.plan.gap)} בכל מחזור.`, evidence: `הכנסה ${fm(c.plan.income.amount)} · קבועות ${fm(c.plan.fixed.total)} · תקציב ${fm(c.plan.spend)}`,
        why: 'צמצום לבד יסגור את זה רק על חשבון הצרכים. שינוי בהכנסה הוא כנראה הדרך העיקרית.', action: { type: 'open', label: 'לבחון תרחיש הכנסה', href: '#/career' }, impact: c.plan.gap * 2, confidence: 'בינונית', topic: 'net-gross' });
    } },
  { id: 'R13', version: 1, sources: ['S6'], urgency: 'action', needs: ['income history'], successMetric: 'ההפרש הוקצה לפי בחירתך',
    run(c) {
      const inc = (cy) => c.state.transactions.filter((t) => !t.trashedAt && F.KINDS[t.kind]?.income && t.date >= cy.start && t.date <= cy.end).reduce((a, t) => a + t.amount, 0);
      const last = inc(c.prev);
      if (c.plan.status !== 'ok' || c.plan.income.source !== 'actual' || last <= 0) return null;
      const diff = last - c.plan.income.amount;
      if (diff < 200 || diff < c.plan.income.amount * 0.05) return null;
      return item(this, { key: `R13:${c.prev.key}`, title: `במחזור האחרון נכנסו ${fm(diff)} יותר מהרגיל`, finding: `הכנסה ${fm(last)}, לעומת בסיס של ${fm(c.plan.income.amount)}.`,
        why: 'אפשר להחליט לאן ההפרש הולך: צמצום המינוס, כרית, או מטרה. שום דבר לא מוקצה לבד, והכנסה חד-פעמית לא נחשבת קבועה.', action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'גבוהה' });
    } },
  { id: 'R14', version: 1, sources: ['S4'], urgency: 'safety', needs: ['salary schedule'], successMetric: 'המשכורת נקלטה',
    run(c) {
      for (const r of c.state.recurring || []) {
        if (!r.active || !r.isSalary) continue;
        for (const d of F.occurrences(r, addDays(c.today, -6), addDays(c.today, -1))) {
          const got = c.state.transactions.some((t) => !t.trashedAt && F.KINDS[t.kind]?.income && Math.abs(diffDays(t.date, d)) <= 6);
          if (!got) return item(this, { key: `R14:${d}`, title: `המשכורת שצפויה ב-${fd(d)} עוד לא נקלטה`, finding: 'כל החישובים לא מניחים שהיא כבר נכנסה. אם היא נכנסה, ייבוא קובץ עדכני יעדכן את הכול.',
            why: 'הכנסה צפויה איננה כסף שכבר נמצא בחשבון.', action: { type: 'open', label: 'ייבוא קובץ מהבנק', href: '#/fin/import' }, confidence: 'גבוהה' });
        }
      }
      return null;
    } },
  { id: 'R15', version: 1, sources: ['S1', 'S7'], urgency: 'action', needs: ['plan'], suppressWhen: 'unreliable', successMetric: 'היעד של המחזור הושג',
    run(c) {
      const p = c.plan;
      if (c.unreliable || p.status !== 'ok' || p.surplus <= 0) return null;
      // Already approved for this cycle: nothing left to do here.
      if ((c.state.settings.plan?.keys || []).includes(c.cur.key)) return null;
      const k = `R15:${c.cur.key}`;
      if (p.inOverdraft && p.reduce > 0) return item(this, { key: k, pool: 'surplus', title: `המינוס יכול לקטון בכ-${fm(p.reduce)} בכל מחזור`, finding: `בתקציב המומלץ נשאר עודף של ${fm(p.surplus)}${p.buffer ? `: ${fm(p.buffer)} מרווח לאי-ודאות, והשאר מקטין את המינוס` : ', וכולו מקטין את המינוס'}.`,
        why: 'אין צורך להעביר כסף: מספיק לעמוד בתקציב. זה נבדל מכסף שכבר נחסך.', action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, impact: p.reduce, confidence: CONF[p.certainty === 'high' ? 'high' : 'low'] });
      if (p.save > 0) return item(this, { key: k, pool: 'surplus', title: `אפשר להקצות ${fm(p.save)} בכל מחזור`, finding: `אחרי ההוצאות, התקציב והמרווח נשאר עודף של ${fm(p.save)}. זה עוד לא חיסכון: הוא יהיה חיסכון כשהכסף יועבר.`,
        why: 'הקצאה קבועה מיד אחרי המשכורת עובדת טוב יותר מהקצאה ממה שנשאר בסוף.', action: { type: 'task', label: `להחליט לאן ${fm(p.save)} הולכים`, title: `הקצאת עודף של ${Math.round(p.save)} ₪` }, impact: p.save, confidence: 'בינונית' });
      return null;
    } },
  { id: 'R16', version: 1, sources: ['S9', 'S11'], urgency: 'info', needs: ['interest charges'], topic: 'overdraft-interest', successMetric: 'עלות הריבית יורדת במחזורים שקולים',
    run(c) {
      const list = c.state.transactions.filter((t) => !t.trashedAt && /ריבית חובה|ריבית על|עמלת/.test(t.merchant || '') && t.date >= addDays(c.today, -120));
      if (!list.length) return null;
      const sum = list.reduce((a, t) => a + t.amount, 0);
      return item(this, { title: 'המינוס עולה כסף', finding: `חויבו ${fm(sum, { decimals: true })} ריבית ועמלות ב-120 הימים האחרונים (${list.length} חיובים).`, why: 'זו העלות בפועל של השימוש במסגרת. כל שקל שיוצא מהמינוס מקטין אותה.',
        action: { type: 'knowledge', label: 'למה זה חשוב?', topic: 'overdraft-interest' }, impact: sum / 4, confidence: 'גבוהה', topic: 'overdraft-interest' });
    } },
  { id: 'R17', version: 1, sources: ['S1', 'S2'], urgency: 'info', needs: ['two full cycles', 'balance'], successMetric: 'שיפור בנקודות השוואה',
    run(c) {
      const before = (cy) => P.balanceOn(c.state, addDays(cy.end, 0));
      const p1 = c.prev, p2 = F.cycleByKey(F.shiftCycleKey(c.prev.key, -1), c.sd);
      const bank = bankFileCover(c.state);
      if (!bank || bank.from > p2.end || bank.to < p1.end) return null;
      const a = before(p1), b = before(p2);
      if (a == null || b == null || a <= b + 50 || a >= 0 && b >= 0) return null;
      return item(this, { key: `R17:${p1.key}`, title: `היתרה לפני המשכורת השתפרה ב-${fm(a - b)}`, finding: `ביום שלפני המשכורת: ${fm(b)} ב-${fd(p2.end)}, ${fm(a)} ב-${fd(p1.end)}.`, why: 'השוואה באותה נקודה במחזור מראה התקדמות אמיתית, לא קפיצה של יום משכורת.', action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'גבוהה' });
    } },
  { id: 'R18', version: 1, sources: ['S4', 'S9'], urgency: 'info', needs: ['plan'], successMetric: '-',
    run(c) {
      if (c.plan.status !== 'ok' || !c.plan.exit?.insufficient) return null;
      return item(this, { key: `R18:${c.cur.key}`, title: 'עוד לא ניתן לתת תאריך יציאה מהמינוס', finding: `חסר: ${c.plan.exit.reason}. אפשר כבר עכשיו לראות את הצמצום הצפוי בכל מחזור.`, why: 'תאריך בלי בסיס היה מטעה. הוא יופיע כשיהיו מספיק נתונים.', action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'גבוהה' });
    } },
  { id: 'R19', version: 1, sources: ['S3', 'S4'], urgency: 'info', automated: true, note: 'בתוך בדיקת הרכישה: עם וללא הרכישה, לפי מועדי החיוב בכל המחזורים', run() { return null; } },
  { id: 'R20', version: 1, sources: ['S5'], urgency: 'action', needs: ['goal with date and target'], successMetric: 'המטרה מתקדמת לפי הקצב הנדרש',
    run(c) {
      const out = [];
      for (const g of c.state.goals || []) {
        if (g.status !== 'active' || !g.targetDate || g.targetDate < c.today || diffDays(c.today, g.targetDate) > 45) continue;
        const m = F.goalMetric(g, c.state, c.today);
        if (m.pct == null || m.pct >= 0.9) continue;
        const start = g.startDate || addDays(g.targetDate, -180);
        const expected = Math.min(1, Math.max(0, diffDays(start, c.today) / Math.max(1, diffDays(start, g.targetDate))));
        if (m.pct >= expected - 0.1) continue;
        out.push(item(this, { key: `R20:${g.id}:${c.cur.key}`, domain: 'מטרות', title: `${g.name}: היעד ב-${fd(g.targetDate)}`, finding: `ההתקדמות ${Math.round(m.pct * 100)}%, והזמן שעבר ${Math.round(expected * 100)}% מהדרך.`,
          why: 'צעד אחד במחזור הזה עדיף על תזכורות רבות.', action: { type: 'open', label: 'למטרה', href: '#/goals' }, confidence: 'גבוהה' }));
      }
      return out.slice(0, 1);
    } },
  { id: 'R21', version: 1, sources: ['S2', 'S8'], urgency: 'action', needs: ['two approved full cycles'], successMetric: 'התוכנית ריאלית במחזור הבא',
    run(c) {
      const hist = c.state.settings.planHistory || [];
      const p1 = c.prev, p2 = F.cycleByKey(F.shiftCycleKey(c.prev.key, -1), c.sd);
      const miss = [p1, p2].map((cy) => {
        const pl = hist.find((x) => (x.keys || []).includes(cy.key));
        if (!pl) return null;
        const spent = F.spendingByCategory(c.state, cy.key);
        const planned = Object.values(pl.items || {}).reduce((a, b) => a + b, 0);
        const actual = Object.keys(pl.items || {}).reduce((a, k) => a + (spent[k] || 0), 0);
        return actual > planned * 1.1 ? actual - planned : 0;
      });
      if (miss.some((x) => x == null) || !miss.every((x) => x > 0)) return null;
      return item(this, { key: `R21:${p1.key}`, title: 'התוכנית לא תאמה את המציאות פעמיים ברצף', finding: `ההוצאה עברה את התוכנית ב-${fm(miss[1])} וב-${fm(miss[0])}.`,
        why: 'זה סימן שהתוכנית צריכה התאמה, לא שצריך להחמיר. התקציב המומלץ כבר מתבסס על מה שקרה בפועל.', action: { type: 'open', label: 'לתוכנית המעודכנת', href: '#/fin/budget' }, confidence: 'גבוהה' });
    } },
  { id: 'R22', version: 1, sources: ['S2'], urgency: 'info', automated: true, note: 'מנגנון: המלצה שנדחתה מושתקת עד שינוי מהותי בנתונים; המלצות בטיחות חוזרות אחרי יום', run() { return null; } },
  { id: 'R23', version: 1, sources: ['S1', 'S2'], urgency: 'action', needs: ['full cycle', 'balance'], successMetric: 'מטרה הבאה מוגדרת',
    run(c) {
      if (c.plan.status !== 'ok') return null;
      const cy = c.prev;
      const bank = bankFileCover(c.state);
      if (!bank || bank.from > cy.start || bank.to < cy.end) return null; // the bank file must cover the whole cycle
      let min = Infinity;
      for (let d = cy.start; d <= cy.end; d = addDays(d, 1)) { const b = P.balanceOn(c.state, d); if (b == null) return null; min = Math.min(min, b); }
      if (min < 0) return null;
      return item(this, { key: `R23:${cy.key}`, domain: 'מטרות', title: 'מחזור שלם בלי מינוס', finding: `בכל יום בין ${fd(cy.start)} ל-${fd(cy.end)} העו״ש היה חיובי. הנקודה הנמוכה: ${fm(min)}.`,
        why: 'זה הישג. מחזור אחד הוא סף התחלתי; כדאי להמשיך לעקוב, ואפשר להגדיר את המטרה הבאה: כרית נזילה.', action: { type: 'goal', label: 'להגדיר כרית נזילה', name: 'כרית נזילה', category: 'כספים' }, confidence: 'גבוהה', topic: 'emergency-fund' });
    } },
  { id: 'R24', version: 1, sources: ['S1', 'S4'], urgency: 'action', needs: ['goal with date and target'], successMetric: 'ההקצאה למחזור מכסה את הנדרש',
    run(c) { return futureGoals(this, c, (g) => !/חו"ל|חו״ל|רילוקיישן|מעבר/.test(g.name)); } },
  { id: 'R25', version: 1, sources: ['I1'], urgency: 'learn', needs: ['recurring interest'], topic: 'overdraft-interest', successMetric: 'נבדקו תנאים',
    run(c) {
      const months = new Set(c.state.transactions.filter((t) => !t.trashedAt && /ריבית חובה|ריבית על/.test(t.merchant || '') && t.date >= addDays(c.today, -120)).map((t) => t.date.slice(0, 7)));
      if (months.size < 2) return null;
      return item(this, { title: 'אפשר לבדוק את תנאי הריבית', finding: 'ריבית על המינוס חוזרת כמה חודשים. אפשר להשוות תנאים בכלי של בנק ישראל ולברר עם הבנק.', why: 'זו בדיקה, לא הבטחה לחיסכון.',
        action: { type: 'link', label: 'קו המשווה של בנק ישראל', href: 'https://www.boi.org.il/information/interestrates/compare' }, confidence: 'גבוהה', topic: 'overdraft-interest' });
    } },
  { id: 'R26', version: 1, sources: ['I2'], urgency: 'learn', needs: ['completed degree goal'], topic: 'degree-credit', successMetric: 'סומן כטופל',
    run(c) {
      const g = (c.state.goals || []).find((x) => /תואר/.test(x.name || '') && x.status === 'done');
      if (!g) return null;
      return item(this, { key: `R26:${g.id}`, domain: 'כספים', title: 'ייתכן שמגיעה לך הטבת מס על התואר', finding: 'סיום תואר עשוי להקנות נקודות זיכוי בתנאים מסוימים. בדוק את טופס 119 מול המעסיק או רשות המסים.',
        why: 'זו בדיקה בלבד: אין כאן סכום, זכאות או הכנסה צפויה.', action: { type: 'link', label: 'טופס 119 באתר רשות המסים', href: 'https://www.gov.il/en/service/itc119' }, confidence: 'נמוכה', once: true });
    } },
  { id: 'R27', version: 1, sources: ['I2', 'I3'], urgency: 'learn', needs: ['job change record'], topic: 'tax-refund', blockedBy: 'אין באפליקציה רישום של החלפת מעסיק; זמין ככרטיס ידע לפי בקשה', run() { return null; } },
  { id: 'R28', version: 1, sources: ['I4'], urgency: 'learn', needs: ['pension data'], topic: 'pension-fees', blockedBy: 'אין נתוני פנסיה באפליקציה; זמין ככרטיס ידע לפי בקשה', run() { return null; } },
  { id: 'R29', version: 1, sources: ['I5'], urgency: 'learn', needs: ['non-liquid savings data'], topic: 'liquidity', blockedBy: 'אין סימון נזילות לחסכונות; זמין ככרטיס ידע לפי בקשה', run() { return null; } },
  { id: 'R30', version: 1, sources: ['I6'], urgency: 'action', needs: ['3 full cycles'], topic: 'emergency-fund', successMetric: 'נבחר מרווח',
    run(c) {
      if (c.plan.status !== 'ok' || c.plan.certainty !== 'high' || c.plan.buffer > 0) return null;
      const n = Object.values(c.hab.byCategory).filter((x) => (x.unusual || []).length).length;
      if (n < 2) return null;
      return item(this, { key: `R30:${c.cur.key}`, title: 'אפשר לתכנן מרווח קטן להפתעות', finding: `ב-${n} קטגוריות היו הוצאות לא צפויות במחזורים האחרונים.`, why: 'מרווח מתוכנן מקטין את הסיכוי לחזור למינוס בגלל תקלה. הוא לא נספר כחיסכון שכבר קיים.',
        action: { type: 'open', label: 'לתוכנית', href: '#/fin/budget' }, confidence: 'בינונית', topic: 'emergency-fund' });
    } },
  { id: 'R31', version: 1, sources: ['S1', 'S4'], urgency: 'action', needs: ['relocation goal with date and target'], successMetric: 'ההקצאה למחזור מכסה את הנדרש',
    run(c) { return futureGoals(this, c, (g) => /חו"ל|חו״ל|רילוקיישן|מעבר/.test(g.name)); } },
  { id: 'R32', version: 1, sources: ['I7', 'S10', 'S11'], urgency: 'learn', needs: ['filled cushion'], topic: 'risk-return', successMetric: '-',
    run(c) {
      const fund = (c.state.goals || []).find((g) => g.metricSource === 'emergency_fund' && g.status !== 'archived');
      if (!fund || c.plan.status !== 'ok' || c.plan.inOverdraft) return null;
      const m = F.goalMetric(fund, c.state, c.today);
      if (!(m.pct >= 1)) return null;
      return item(this, { key: 'R32', domain: 'למידה', title: 'לפני השקעה: אופק, נזילות, פיזור ועלויות', finding: 'הכרית מלאה והתזרים יציב. אם תרצה ללמוד על השקעות, יש כרטיסי ידע קצרים.', why: 'רק לימוד. אין כאן המלצה על נייר ערך, אחוזים או תשואה.',
        action: { type: 'knowledge', label: 'ללמוד', topic: 'risk-return' }, confidence: 'גבוהה', topic: 'risk-return' });
    } },
];

// Future goal with a date and an amount: the allocation it needs per cycle, against what the plan allows.
function futureGoals(rule, c, pick) {
  const out = [];
  for (const g of c.state.goals || []) {
    if (g.status !== 'active' || !g.targetDate || !pick(g)) continue;
    const target = Number(g.targetValue);
    if (!Number.isFinite(target) || target <= 0 || g.metricSource === 'overdraft') continue;
    const m = F.goalMetric(g, c.state, c.today);
    const have = Number.isFinite(m.current) ? m.current : 0;
    const cycles = Math.max(1, Math.round(diffDays(c.today, g.targetDate) / 30.4));
    const need = Math.max(0, (target - have) / cycles);
    const can = c.plan.status === 'ok' ? (c.plan.inOverdraft ? 0 : c.plan.save) : null;
    out.push(item(rule, { key: `${rule.id}:${g.id}:${c.cur.key}`, domain: 'מטרות', title: `${g.name}: ${fm(need)} לכל מחזור`, finding: `כדי להגיע ל-${fm(target)} עד ${fd(g.targetDate)} (${cycles} מחזורים) דרושה הקצאה של ${fm(need)} למחזור.${can != null ? ` כרגע התוכנית מאפשרת ${fm(can)}${c.plan.inOverdraft ? ', כי העודף הולך קודם לצמצום המינוס' : ''}.` : ''}`,
      why: 'החישוב בלי תשואה ובלי שער חליפין: רק היעד, הזמן והקצאה.', action: { type: 'open', label: 'למטרה', href: '#/goals' }, confidence: 'גבוהה' }));
  }
  return out.slice(0, 1);
}

// Frequency and average purchase in a category: last full cycle against the ones before it.
function frequency(c, catId) {
  const sd = c.sd, cycles = c.hab.cycles || [];
  if (cycles.length < 3) return null;
  const inCy = (cy) => c.state.transactions.filter((t) => !t.trashedAt && t.categoryId === catId && F.KINDS[t.kind]?.budget === 1 && t.date >= cy.start && t.date <= cy.end);
  const last = inCy(cycles[0]), earlier = cycles.slice(1).map(inCy);
  const avg = (a) => (a.length ? a.reduce((s, t) => s + t.amount, 0) / a.length : 0);
  const eN = Math.round(earlier.reduce((s, a) => s + a.length, 0) / earlier.length);
  return { lastN: last.length, lastAvg: avg(last), earlierN: eN, earlierAvg: avg(earlier.flat()) };
}

// Extra rules that are not money rules (goals, tasks, career) keep their place, with lower priority.
function lifeRules(c) {
  const out = [], today = c.today, state = c.state;
  for (const g of (state.goals || []).filter((x) => x.status === 'active')) {
    const ms = g.milestones || [];
    const late = ms.filter((m) => !m.done && m.date && m.date < addDays(today, -7));
    if (late.length >= 2) out.push({ ruleId: 'L01', key: `late:${g.id}`, domain: 'מטרות', urgency: URG.info, title: `${g.name}: אבני דרך שעבר מועדן`, finding: `${late.length} אבני דרך פתוחות שהמועד שלהן עבר.`, why: 'תאריך חדש וריאלי עדיף על רשימה שמתיישנת.', action: { type: 'open', label: 'לעבור על אבני הדרך', href: '#/tasks?view=overdue' }, impact: 0, confidence: 'גבוהה' });
  }
  const postponed = (state.tasks || []).filter((t) => t.status === 'open' && (t.postponements || []).length >= 3);
  for (const t of postponed.slice(0, 1)) out.push({ ruleId: 'L02', key: `postponed:${t.id}`, domain: 'מטרות', urgency: URG.info, title: `"${t.title}" נדחתה ${t.postponements.length} פעמים`, finding: 'משימה שנדחית שוב ושוב בדרך כלל גדולה מדי.', why: 'פירוק לצעד של 15 דקות עוזר.', action: { type: 'open', label: 'לפרק לתתי-משימות', href: '#/tasks?view=all' }, impact: 0, confidence: 'בינונית' });
  const career = state.career || [];
  const logN = career.filter((x) => ['achievement', 'initiative', 'feedback'].includes(x.type)).length;
  const talk = (state.goals || []).flatMap((g) => (g.milestones || []).filter((m) => !m.done && m.date && /שכר/.test(m.title) && m.date >= today && m.date <= addDays(today, 21)));
  if (talk.length && logN < 3) out.push({ ruleId: 'L03', key: 'careerprep', domain: 'קריירה', urgency: URG.action, title: 'שיחת השכר מתקרבת', finding: `"${talk[0].title}" ב-${fd(talk[0].date)}, וביומן ההישגים יש ${logN} רשומות.`, why: 'שיחת שכר נשענת על הישגים מתועדים.', action: { type: 'open', label: 'לרשום הישגים', href: '#/career?tab=log' }, impact: 0, confidence: 'גבוהה' });
  return out;
}

// ---------- Run, prioritise, respect decisions ----------
export function evaluate(state, today) {
  const c = context(state, today);
  const out = [];
  for (const r of RULES) {
    try {
      const res = r.run(c);
      if (!res) continue;
      for (const x of [].concat(res)) if (x) out.push(x);
    } catch (e) { /* a rule that fails is skipped, never breaks the screen */ }
  }
  out.push(...lifeRules(c));
  // Order: reliability and near cash risk first, then measurable action, then information and learning.
  const confRank = { 'גבוהה': 0, 'בינונית': 1, 'נמוכה': 2 };
  out.sort((a, b) => a.urgency - b.urgency || (b.impact || 0) - (a.impact || 0) || (confRank[a.confidence] ?? 1) - (confRank[b.confidence] ?? 1));
  // Two recommendations about the same money are never both counted: keep the stronger one.
  const pools = new Set(), res = [];
  for (const x of out) { if (x.pool) { if (pools.has(x.pool)) continue; pools.add(x.pool); } res.push(x); }
  // When the data itself is not reliable, numeric advice waits (R01 stays first).
  return c.unreliable ? res.filter((x) => x.urgency === URG.safety || x.domain !== 'כספים') : res;
}

// Hash of what the recommendation says: a dismissed one comes back only when its facts change.
export const factsHash = (x) => { let h = 0; const s = `${x.key}|${x.title}|${x.finding}`; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };

export function visible(state, today, decisions) {
  const dec = new Map((decisions || []).map((d) => [d.key, d]));
  return evaluate(state, today).filter((x) => {
    const d = dec.get(x.key);
    if (!d) return true;
    if (d.decision === 'snooze') return d.until && d.until <= today;
    if (x.urgency === URG.safety) return d.at < Date.now() - 86400000; // safety: back after a day, not lost
    if (d.decision === 'rejected' || d.decision === 'irrelevant' || (d.decision === 'accepted' && x.urgency >= URG.info)) return d.hash && d.hash !== factsHash(x);
    return false;
  });
}

// For the delivery report: every rule and its state.
export const ruleCatalog = () => RULES.map((r) => ({ id: r.id, version: r.version, sources: r.sources, status: r.blockedBy ? 'blocked' : r.automated ? 'automated' : 'implemented', note: r.blockedBy || r.note || '' }));
