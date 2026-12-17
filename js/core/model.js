// Data model: collections, defaults, schema migrations, synthetic demo data.
// No personal data lives here. Personal opening data is imported from a separate local file.

import { addDays, todayISO } from './dates.js';

export const SCHEMA_VERSION = 1;

export const COLLECTIONS = ['settings', 'methods', 'categories', 'budgets', 'transactions', 'recurring', 'commitments', 'anchors', 'marks', 'goals', 'rules', 'log', 'docs', 'tasks', 'career', 'decisions'];

export const HOME_WIDGETS = {
  attention: 'דורש תשומת לב',
  balance: 'יתרת עו״ש',
  projected: 'יתרה צפויה עד המשכורת',
  budget: 'תקציב חודשי ושבועי',
  salary: 'משכורת והכנסה',
  priorities: 'שלוש העדיפויות',
  goals: 'התקדמות במטרות',
  fund: 'קרן ביטחון',
  salaryTarget: 'יעד השכר',
  milestones: 'אבני דרך קרובות',
  tasks: 'משימות קרובות',
  insight: 'המלצה / תובנה',
};

export const NAV_SECTIONS = {
  home: 'ראשי', fin: 'כספים', goals: 'מטרות', more: 'עוד',
};

export function uid(prefix = '') {
  const a = crypto.getRandomValues(new Uint8Array(10));
  return prefix + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}

export function defaultSettings() {
  return {
    id: 'main',
    schemaVersion: SCHEMA_VERSION,
    profileName: '',
    appName: 'PROJECT 30',
    targetYear: 2027,
    timezone: 'Asia/Jerusalem',
    cycleStartDay: 5,
    weekStart: 0,
    overdraftLimit: 0,
    creditChargeDay: null,
    savingsOpening: 0,
    emergencyFundTarget: 0,
    salary: { currentNet: null, currentGross: null, grossVerified: false, netTarget: null, netMin: null, grossTarget: null, grossMinSwitch: null },
    priorities: ['', '', ''],
    homeWidgets: Object.keys(HOME_WIDGETS).map((id) => ({ id, visible: true })),
    alerts: { coverage: true, upcoming: true, budget: true, milestones: true, backup: true, goals: true, sync: true },
    backupReminderDays: 14,
    lastBackupAt: null,
    favorites: { methodId: null, categoryIds: [] },
    lockOnClose: false,
    demoActive: false,
  };
}

export function genericStarter() {
  const m = (id, name, type) => ({ id, name, type });
  const c = (id, name, group, essential = false) => ({ id, name, group, essential, budget: 0, parentId: null, rollover: false });
  return {
    methods: [m('m-bank', 'עו״ש', 'bank'), m('m-debit', 'כרטיס דביט', 'debit'), m('m-credit', 'כרטיס אשראי', 'credit'), m('m-cash', 'מזומן', 'cash')],
    categories: [
      c('c-rent', 'שכירות', 'fixed', true), c('c-bills', 'חשבונות הבית', 'fixed', true), c('c-subs', 'מנויים', 'fixed'),
      c('c-transport', 'תחבורה', 'variable', true), c('c-groceries', 'סופר ומכולת', 'variable', true),
      c('c-eatout', 'אוכל בחוץ ומשלוחים', 'variable'), c('c-misc', 'שונות', 'variable'),
    ],
  };
}

// Migrations transform decrypted settings / records when SCHEMA_VERSION grows.
export const MIGRATIONS = {
  // 2: (ctx) => { ... }
};

// ---------- Synthetic test data (clearly marked, fully removable) ----------
export function demoData(today = todayISO()) {
  const D = (n) => addDays(today, n);
  const tag = (o) => ({ ...o, demo: true });
  const methods = [
    { id: 'demo-m-bank', name: 'עו״ש (ניסיון)', type: 'bank' },
    { id: 'demo-m-debit', name: 'דביט (ניסיון)', type: 'debit' },
    { id: 'demo-m-credit', name: 'אשראי (ניסיון)', type: 'credit' },
  ].map(tag);
  const cats = [
    ['demo-c-rent', 'שכירות (ניסיון)', 'fixed', 2500, true],
    ['demo-c-bills', 'חשבונות (ניסיון)', 'fixed', 400, true],
    ['demo-c-gym', 'חדר כושר (ניסיון)', 'fixed', 250, true],
    ['demo-c-food', 'סופר (ניסיון)', 'variable', 900, true],
    ['demo-c-out', 'בילויים (ניסיון)', 'variable', 500, false],
    ['demo-c-misc', 'שונות (ניסיון)', 'variable', 300, false],
  ].map(([id, name, group, budget, essential]) => tag({ id, name, group, budget, essential, parentId: null, rollover: false }));
  cats[0].linkedRecurringId = 'demo-r-rent';
  const recurring = [
    tag({ id: 'demo-r-salary', name: 'משכורת (ניסיון)', kind: 'income', amount: 7000, day: 5, everyMonths: 1, startDate: D(-60), methodId: 'demo-m-bank', active: true, isSalary: true }),
    tag({ id: 'demo-r-rent', name: 'שכירות (ניסיון)', kind: 'expense', amount: 2500, day: 15, everyMonths: 1, startDate: D(-60), methodId: 'demo-m-bank', categoryId: 'demo-c-rent', active: true }),
  ];
  const commitments = [tag({ id: 'demo-k-1', name: 'חשבון חשמל (ניסיון)', amount: 320, dueDate: D(4), kind: 'expense', status: 'open', methodId: 'demo-m-bank' })];
  const anchors = [tag({ id: 'demo-a-1', amount: 1200, at: Date.now() - 3600_000, note: 'יתרת ניסיון' })];
  const t = (id, d, amount, merchant, categoryId, methodId, extra = {}) => tag({ id, date: D(d), amount, merchant, categoryId, methodId, kind: 'expense', createdAt: Date.now() - 7200_000 + id.length, ...extra });
  const transactions = [
    t('demo-t-1', -3, 180, 'סופר לדוגמה', 'demo-c-food', 'demo-m-debit'),
    t('demo-t-2', -2, 64, 'בית קפה לדוגמה', 'demo-c-out', 'demo-m-credit'),
    t('demo-t-3', -1, 1200, 'מחשב נייד לדוגמה', 'demo-c-misc', 'demo-m-credit', { installments: 6 }),
    t('demo-t-4', 0, 42, 'מכולת לדוגמה', 'demo-c-food', 'demo-m-debit', { createdAt: Date.now() }),
  ];
  const goals = [
    tag({ id: 'demo-g-1', name: 'קרן ביטחון (ניסיון)', category: 'כספים', priority: 1, status: 'active', metricSource: 'emergency_fund', targetValue: 3000, baseline: 0, milestones: [{ id: 'dm1', title: 'אבן דרך לדוגמה', date: D(5), done: false }] }),
    tag({ id: 'demo-g-2', name: 'מטרה איכותית (ניסיון)', category: 'אישי', priority: 2, status: 'active', metricSource: 'none', milestones: [] }),
  ];
  return { methods, categories: cats, recurring, commitments, anchors, transactions, goals };
}
