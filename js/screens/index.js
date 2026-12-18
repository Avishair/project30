import { renderHome } from './home.js';
import { renderFinOverview, renderBudget, renderTx, renderFlow, renderCommit, renderAfford } from './finance.js';
import { renderImport } from './import.js';
import { renderGoals } from './goals.js';
import { renderGoalDoc, renderDocEditor } from './goaldoc.js';
import * as M from './more.js';
import { renderDashboard } from './dashboard.js';
import { renderTasks } from './tasks.js';
import { renderCareer } from './career.js';
import { renderSuggestions } from './suggestions.js';
import { renderReview } from './review.js';

const r = (render) => ({ render });
export const routes = {
  '/home': r(renderHome),
  '/fin': r(renderFinOverview),
  '/fin/dash': r(renderDashboard),
  '/fin/budget': r(renderBudget),
  '/fin/tx': r(renderTx),
  '/fin/flow': r(renderFlow),
  '/fin/commit': r(renderCommit),
  '/fin/afford': r(renderAfford),
  '/fin/import': { render: renderImport, sticky: true },
  '/goals': r(renderGoals),
  '/goals/doc': r(renderGoalDoc),
  '/tasks': r(renderTasks),
  '/career': r(renderCareer),
  '/suggest': r(renderSuggestions),
  '/review': r(renderReview),
  '/goals/doc/edit': { render: renderDocEditor, sticky: true },
  '/more': r(M.renderMore),
  '/settings': r(M.renderSettings),
  '/settings/general': r(M.renderGeneral),
  '/settings/priorities': r(M.renderPriorities),
  '/settings/home': r(M.renderHomeSettings),
  '/settings/methods': r(M.renderMethods),
  '/settings/rules': r(M.renderRules),
  '/settings/alerts': r(M.renderAlerts),
  '/settings/data': r(M.renderData),
  '/settings/sync': r(M.renderSyncSettings),
  '/settings/security': r(M.renderSecurity),
  '/backup': r(M.renderBackup),
  '/trash': r(M.renderTrash),
  '/conflicts': r(M.renderConflicts),
  '/log': r(M.renderLog),
  '/feedback': r(M.renderFeedback),
};
