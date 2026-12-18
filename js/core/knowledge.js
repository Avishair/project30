// PROJECT 30 - knowledge bank (spec section 8): 20 short, original cards, each with its source and the
// date it was checked. Shown next to an action ("why does this matter?") or in the review, never as a
// course or a feed. No live market data, no product names, no buy/sell, no promised returns.
// Simulators run only on numbers the user types; every assumption is stated, a loss scenario included.
export const REVIEWED = '2026-12-18';
const S = {
  S9: 'https://boi.org.il/q-a/%D7%9E%D7%99%D7%93%D7%A2-%D7%95%D7%A9%D7%A8%D7%95%D7%AA-%D7%9C%D7%A6%D7%99%D7%91%D7%95%D7%A8/%D7%97%D7%A9%D7%91%D7%95%D7%9F-%D7%A2%D7%95%D7%A9/',
  S10: 'https://www.investor.gov/introduction-investing',
  S11: 'https://www.investor.gov/introduction-investing/getting-started/understanding-fees',
  S13: 'https://www.new.isa.gov.il/images/Fittings/isa/asset_library_pic/al_lobby/al_lobby-64186b589b352/080217.pdf',
  I1: 'https://www.boi.org.il/information/interestrates/compare',
  I2: 'https://www.gov.il/en/service/itc119',
  I2b: 'https://www.gov.il/he/service/income-tax-calculator',
  I3: 'https://www.gov.il/he/service/simulator-employee',
  I4: 'https://www.gov.il/he/service/management_fee_calculator',
  I5: 'https://www.gov.il/he/service/pension_savings_search',
  I6: 'https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund/',
  I7: 'https://www.investor.gov/introduction-investing/investing-basics/save-and-invest/pay-credit-cards-or-other-high-interest',
};
const card = (id, group, title, body, sources, extra = {}) => ({ id, group, title, body, sources: sources.map((k) => ({ key: k, url: S[k] })), reviewedAt: REVIEWED, ...extra });

export const KNOWLEDGE = [
  // General (section 8)
  card('net-worth', 'כללי', 'הון נטו מול תזרים', 'תזרים מספר מה נכנס ויוצא בחודש. הון נטו מספר מה נשאר אחרי שמורידים את החובות מכל מה שיש לך. אפשר לשפר אחד ולא את השני: העברה לחיסכון מורידה את העו״ש ומגדילה את החיסכון, וההון לא משתנה.', ['S10'], { sim: 'networth', trigger: 'סיכום מצב' }),
  card('overdraft-interest', 'כללי', 'ריבית על מינוס', 'מינוס הוא הלוואה מהבנק. הריבית היא המחיר של השימוש בה, והיא נגבית על כל יום שהחשבון שלילי. המסגרת היא אפשרות, לא כסף שלך.', ['S9', 'I1'], { sim: 'overdraft', trigger: 'חיוב ריבית או עמלה' }),
  card('compound', 'כללי', 'צמיחה מצטברת', 'כשרווח מצטבר על רווח קודם, הסכום גדל מהר יותר עם הזמן. אותו מנגנון עובד גם לרעה: הפסדים וחובות מצטברים באותה צורה.', ['S10'], { sim: 'compound', trigger: 'יעד ארוך טווח' }),
  card('inflation', 'כללי', 'אינפלציה', 'כשהמחירים עולים, אותו סכום קונה פחות. ליעד רחוק כדאי לחשוב גם על מה הסכום יקנה אז, לא רק כמה הוא.', ['S10'], { sim: 'inflation', trigger: 'מטרה עתידית' }),
  card('liquidity', 'כללי', 'נזילות', 'ערך של נכס וכסף שאפשר להשתמש בו מחר הם לא אותו דבר. לפני שסופרים חיסכון כזמין, כדאי לבדוק מתי אפשר למשוך, באילו מגבלות ובאיזו עלות.', ['S10', 'I5'], { trigger: 'יעד או מעבר' }),
  card('risk-return', 'כללי', 'סיכון ותשואה', 'סיכוי לתשואה גבוהה יותר בא בדרך כלל עם סיכון גבוה יותר. ירידה של 10% ואחריה עלייה של 10% לא מחזירות לנקודת ההתחלה: נשארים עם 99%.', ['S10'], { sim: 'downup', trigger: 'לימוד שוק ההון' }),
  card('diversification', 'כללי', 'פיזור', 'פיזור בין כמה נכסים מקטין את התלות בנכס אחד. הוא לא מבטל את הסיכון.', ['S10'], { sim: 'diversify', trigger: 'מושגי השקעה' }),
  card('horizon', 'כללי', 'אופק השקעה', 'מתי תצטרך את הכסף הוא חלק מההחלטה כמה אי-ודאות אפשר לשאת. כסף שצריך בקרוב לא אמור להיות חשוף לירידה חדה.', ['S10'], { trigger: 'מטרה עם תאריך' }),
  card('instruments', 'כללי', 'מניה, אג״ח וקרן סל', 'אלה סוגים שונים של חשיפה, עם זכויות, סיכונים ועלויות שונים. השם של מוצר לבדו לא מסביר את הסיכון שלו.', ['S10'], { trigger: 'לפי בקשה' }),
  card('fees', 'כללי', 'עמלות', 'עלות שנתית קטנה יכולה להצטבר לסכום משמעותי לאורך שנים, כי היא נגבית גם מהצבירה.', ['S11'], { sim: 'fees', trigger: 'השוואת מוצרים' }),
  card('past-performance', 'כללי', 'תשואת עבר', 'מה שקרה בעבר לא מבטיח את מה שיקרה בעתיד. השוואה לפי שנה טובה אחת מטעה.', ['S13'], { sim: 'scenarios', trigger: 'בהקשר השקעות' }),
  card('fraud', 'כללי', 'סימני אזהרה להונאה', 'תשואה מובטחת בלי סיכון היא סימן אזהרה. כדאי לבדוק מי הגוף, אם הוא מפוקח, מה מקור המידע, ואם לוחצים עליך להחליט מהר.', ['S10'], { trigger: 'לפי בקשה' }),
  // Israel (section 8.1)
  card('net-gross', 'ישראל', 'שכר נטו וברוטו', 'ברוטו הוא לא הסכום שנכנס לחשבון. בתלוש רואים את ניכויי המס, הביטוח הלאומי וההפקדות. לתכנון משתמשים בנטו, או מחשבים אותו בכלי הרשמי.', ['I2b'], { trigger: 'סימולציית הכנסה' }),
  card('degree-credit', 'ישראל', 'זיכוי מס על תואר', 'סיום תואר עשוי להקנות נקודות זיכוי, בתנאים מסוימים. בודקים את התאריך והזכאות ומטפלים מול המעסיק בטופס 119.', ['I2'], { trigger: 'סיום תואר' }),
  card('tax-refund', 'ישראל', 'החזר מס', 'החזר תלוי בכמה מס נוכה בפועל ובזכאות. בדיקה ראשונית היא לא כסף שהתקבל, ולא נכנסת לתוכנית.', ['I3'], { trigger: 'החלפת מעסיק או כמה מקורות הכנסה' }),
  card('pension-fees', 'ישראל', 'פנסיה ודמי ניהול', 'בדוח השנתי יש שני סוגי דמי ניהול: מההפקדות ומהצבירה. לא משווים מסלול לפי תשואה של שנה אחת.', ['I4'], { trigger: 'מידע על פנסיה' }),
  card('savings-products', 'ישראל', 'קרן השתלמות, גמל ופנסיה', 'לכל מוצר מטרה, מגבלות משיכה, מיסוי וכיסויים שונים. בודקים את התנאים של המוצר שלך ולא מנחשים מתי אפשר למשוך.', ['I4', 'I5'], { trigger: 'חיסכון לא נזיל' }),
  card('lost-savings', 'ישראל', 'איתור חסכונות', 'אם אינך יודע אילו חשבונות לא פעילים רשומים על שמך, יש שירות רשמי לבדיקה. האפליקציה לא מבקשת פרטים ולא מחפשת בשמך.', ['I5'], { trigger: 'לפי בקשה' }),
  card('emergency-fund', 'ישראל', 'כרית חירום', 'כסף נגיש להוצאה לא צפויה מקטין את הצורך באשראי. הגודל תלוי בחיים שלך: בהוצאות החיוניות, ביציבות ההכנסה ובהתחייבויות.', ['I6'], { trigger: 'הוצאות לא צפויות' }),
  card('compare-products', 'ישראל', 'השוואת מוצרים', 'משווים עלויות, סיכון, נזילות ותנאים, לא רק את התשואה המוצגת. יש כלים רשמיים להשוואה.', ['I1', 'I4', 'I7'], { trigger: 'לפני בחירת מוצר' }),
];
export const byId = (id) => KNOWLEDGE.find((k) => k.id === id) || null;

// ---------- Simulators: only typed numbers, stated assumptions ----------
const r2 = (n) => Math.round(n * 100) / 100;
export const SIMS = {
  overdraft: { label: 'עלות ריבית על מינוס', fields: [['balance', 'יתרה שלילית (₪)', 3000], ['rate', 'ריבית שנתית (%) - כפי שמופיעה בתנאים שלך', 0], ['days', 'מספר ימים', 30]],
    run: ({ balance, rate, days }) => (rate > 0 ? { text: `כ-${r2(Math.abs(balance) * rate / 100 / 365 * days)} ₪ ל-${days} ימים`, note: 'חישוב פשוט ליום. אם לבנק יש מדרגות ריבית או עמלות, התוצאה תיאורטית.' } : { text: 'צריך להזין את שיעור הריבית מהתנאים שלך.', note: 'האפליקציה לא מנחשת ריבית.' }) },
  compound: { label: 'צמיחה מצטברת', fields: [['p', 'סכום התחלתי (₪)', 1000], ['r', 'תשואה שנתית משוערת (%) - גם אפס או שלילי', 0], ['n', 'שנים', 10]],
    run: ({ p, r, n }) => ({ text: `${r2(p * Math.pow(1 + r / 100, n))} ₪ אחרי ${n} שנים`, note: 'השיעור הוא הנחה שבחרת, לא תחזית. נסה גם שיעור שלילי.' }) },
  inflation: { label: 'כוח קנייה', fields: [['amount', 'סכום (₪)', 10000], ['infl', 'אינפלציה שנתית משוערת (%)', 3], ['n', 'שנים', 5]],
    run: ({ amount, infl, n }) => ({ text: `${amount} ₪ בעוד ${n} שנים יקנו בערך מה ש-${r2(amount / Math.pow(1 + infl / 100, n))} ₪ קונים היום`, note: 'הנחה שהזנת, לא מדד רשמי.' }) },
  fees: { label: 'השפעת עמלות', fields: [['p', 'סכום (₪)', 50000], ['r', 'תשואה שנתית משוערת (%)', 3], ['f1', 'דמי ניהול א (%)', 0.5], ['f2', 'דמי ניהול ב (%)', 1], ['n', 'שנים', 20]],
    run: ({ p, r, f1, f2, n }) => { const a = p * Math.pow(1 + (r - f1) / 100, n), b = p * Math.pow(1 + (r - f2) / 100, n); return { text: `הפרש של כ-${r2(Math.abs(a - b))} ₪ אחרי ${n} שנים`, note: 'אותה תשואה משוערת לשניהם; העמלה מנוכה מהצבירה. הנחות בלבד.' }; } },
  downup: { label: 'ירידה ואז עלייה', fields: [['pct', 'אחוז השינוי', 10]], run: ({ pct }) => ({ text: `${r2(100 * (1 - pct / 100) * (1 + pct / 100))}% מהסכום ההתחלתי`, note: 'דוגמה חשבונית, לא תחזית.' }) },
  diversify: { label: 'פיזור בין שני נכסים (נתונים סינתטיים)', fields: [['a', 'שינוי בנכס א (%)', -20], ['b', 'שינוי בנכס ב (%)', 5], ['w', 'החלק בנכס א (%)', 50]],
    run: ({ a, b, w }) => ({ text: `שינוי כולל: ${r2(a * w / 100 + b * (100 - w) / 100)}%`, note: 'מספרים שבחרת, לא נכסים אמיתיים. פיזור לא מבטל סיכון.' }) },
  scenarios: { label: 'שלושה תרחישים', fields: [['p', 'סכום (₪)', 10000], ['n', 'שנים', 5]],
    run: ({ p, n }) => ({ text: `ירידה 5% בשנה: ${r2(p * Math.pow(0.95, n))} ₪ · ללא שינוי: ${p} ₪ · עלייה 5% בשנה: ${r2(p * Math.pow(1.05, n))} ₪`, note: 'תרחישים סינתטיים להמחשה, כולל הפסד. אף אחד מהם אינו תחזית.' }) },
  networth: { label: 'הון נטו', fields: [['assets', 'נכסים שאתה יודע את ערכם (₪)', 0], ['debts', 'חובות, כולל מינוס (₪)', 0]],
    run: ({ assets, debts }) => ({ text: `${r2(assets - Math.abs(debts))} ₪`, note: 'רק מה שהזנת. נכס לא נזיל לא הופך לכסף זמין.' }) },
};
