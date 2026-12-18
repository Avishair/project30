// Knowledge cards in a sheet: no new screen. Opened from "why does this matter?" or the library list.
import { KNOWLEDGE, byId, SIMS } from '../core/knowledge.js';
import { h, openSheet, num } from '../ui.js';

export function openKnowledge(id) {
  const k = byId(id);
  if (!k) return;
  openSheet(k.title, () => {
    const sim = k.sim ? SIMS[k.sim] : null;
    let simBox = null;
    if (sim) {
      const vals = {};
      const out = h('div', { class: 'notice blue small', 'aria-live': 'polite' });
      const run = () => { const r = sim.run(vals); out.replaceChildren(h('b', null, r.text), h('div', { class: 'tiny', style: { marginTop: '4px' } }, r.note)); };
      const fields = sim.fields.map(([key, label, def]) => {
        vals[key] = def;
        const i = h('input', { class: 'input', inputmode: 'decimal', value: String(def), 'aria-label': label });
        i.addEventListener('input', () => { const v = num(i.value); vals[key] = Number.isFinite(v) ? v : 0; run(); });
        return h('label', { class: 'field' }, h('span', null, label), i);
      });
      run();
      simBox = h('section', { class: 'mt' }, h('h3', { class: 'xsec-t' }, sim.label), ...fields, out);
    }
    return h('div', { class: 'knowledge' },
      h('p', null, k.body),
      simBox,
      h('p', { class: 'tiny muted mt' }, `נבדק ב-${k.reviewedAt.split('-').reverse().join('.')}. תנאים עשויים להשתנות, בדוק במקור: `,
        k.sources.map((s, i) => [i ? ' · ' : '', h('a', { class: 'link', href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.key)])),
      h('p', { class: 'tiny muted' }, 'מידע כללי ללמידה. לא ייעוץ השקעות, מס או פנסיה.'));
  });
}

export function knowledgeLibrary() {
  const groups = [...new Set(KNOWLEDGE.map((k) => k.group))];
  return h('details', { class: 'more card glass' }, h('summary', null, `ידע קצר (${KNOWLEDGE.length} נושאים)`),
    groups.map((g) => h('div', null, h('div', { class: 'fin-label mt' }, g === 'ישראל' ? 'בישראל' : 'מושגים'),
      h('div', { class: 'rows' }, KNOWLEDGE.filter((k) => k.group === g).map((k) => h('button', { class: 'erow', type: 'button', onclick: () => openKnowledge(k.id) },
        h('div', { class: 'grow' }, h('div', { class: 'erow-t' }, k.title), h('div', { class: 'fin-meta2' }, k.trigger || ''))))))));
}
