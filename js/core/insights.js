// Recommendations = the local rules engine (core/rules.js, spec section 7). This file keeps the
// existing interface for the screens: one mechanism, not two.
import * as R from './rules.js';

const norm = (x) => ({ evidence: '', period: '', limits: '', ...x });
export function computeInsights(state, today) { return R.evaluate(state, today).map(norm); }
export function visibleInsights(state, today, decisions) { return R.visible(state, today, decisions).map(norm); }
export { factsHash, ruleCatalog } from './rules.js';
