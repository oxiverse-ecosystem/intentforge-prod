import { escapeHtml, domainOf, safeUrl } from './render.js';

// Pure builders for the Goals UI (unit-tested). All server strings escaped.

export function validateGoalText(text) {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 3) return 'Goal must be at least 3 characters.';
  const alpha = (trimmed.match(/\p{L}/gu) || []).length;
  if (alpha < 3) return 'Goal needs at least 3 letters.';
  return '';
}

export function expiresText(expiresAt, now = new Date()) {
  if (!expiresAt) return '';
  const t = new Date(expiresAt).getTime();
  if (Number.isNaN(t)) return '';
  const diff = t - now.getTime();
  if (diff <= 0) return 'Anonymous goal expired';
  const hours = Math.ceil(diff / 3600000);
  if (hours >= 48) return `Anonymous goal expires in ${Math.floor(hours / 24)} days — sign in to keep it`;
  return `Anonymous goal expires in ${hours}h — sign in to keep it`;
}

export function goalCard(g, now = new Date()) {
  const completed = g.completed_phases ?? 0;
  const total = g.total_phases ?? (g.roadmap ? g.roadmap.total_phases : 0) ?? 0;
  const exp = expiresText(g.expires_at, now);
  return `<article class="goal-card">
    <button type="button" class="goal-card-btn" data-goal-id="${escapeHtml(g.goal_id)}">
      <span class="goal-card-title">${escapeHtml(g.goal || g.goal_id)}</span>
      <span class="goal-card-meta">${escapeHtml(g.intent || '')}${g.intent ? ' · ' : ''}${escapeHtml(g.status || 'active')} · ${completed}/${total} phases · score ${escapeHtml(g.score ?? 0)}</span>
      ${exp ? `<span class="goal-expires">${escapeHtml(exp)}</span>` : ''}
    </button>
  </article>`;
}

export function questionsForm(questions) {
  if (!Array.isArray(questions) || questions.length === 0) return '';
  const fields = questions.map((q) => {
    const id = q.id;
    const options = Array.isArray(q.options) ? q.options : [];
    let control;
    if ((q.type === 'single_choice' || q.question_type === 'single_choice') && options.length) {
      control = options.map((opt) => `
        <label class="choice-row"><input type="radio" name="q_${escapeHtml(id)}" value="${escapeHtml(opt)}" /> ${escapeHtml(opt)}</label>`).join('');
    } else {
      control = `<input type="text" name="q_${escapeHtml(id)}" class="question-text" autocomplete="off" placeholder="Your answer" />`;
    }
    return `<fieldset class="question-field">
      <legend>${escapeHtml(q.question || `Question ${id}`)}</legend>
      ${q.description ? `<p class="question-desc">${escapeHtml(q.description)}</p>` : ''}
      ${control}
    </fieldset>`;
  }).join('');
  return `<form id="answersForm">${fields}
    <button type="submit" class="btn-primary">Build my roadmap</button>
  </form>`;
}

/** Collect answers in question order; unanswered questions are omitted. */
export function buildAnswersPayload(questions, valuesById) {
  const out = [];
  for (const q of questions || []) {
    const v = valuesById ? valuesById[q.id] : undefined;
    if (typeof v === 'string' && v.trim()) out.push({ question_id: q.id, answer: v.trim() });
    else if (v !== undefined && v !== null && v !== '') out.push({ question_id: q.id, answer: v });
  }
  return out;
}

export function phaseCard(phase) {
  const resources = Array.isArray(phase.resources) ? phase.resources : [];
  const objectives = Array.isArray(phase.objectives) ? phase.objectives : [];
  const deliverables = Array.isArray(phase.deliverables) ? phase.deliverables : [];
  const when = [phase.duration_weeks ? `${phase.duration_weeks} weeks` : '', phase.deadline ? `deadline ${phase.deadline}` : '']
    .filter(Boolean).join(' · ');
  return `<article class="phase-card ${phase.is_completed ? 'is-done' : ''}">
    <label class="phase-head">
      <input type="checkbox" data-phase-id="${escapeHtml(phase.id)}" ${phase.is_completed ? 'checked' : ''} />
      <span><strong>Phase ${escapeHtml(phase.id)}: ${escapeHtml(String(phase.title || '').replace(/^Phase\s*\d+\s*:\s*/i, ''))}</strong>
      ${phase.completion_type ? `<span class="badge badge-source">${escapeHtml(phase.completion_type)}</span>` : ''}</span>
    </label>
    ${phase.description ? `<p class="phase-desc">${escapeHtml(phase.description)}</p>` : ''}
    ${when ? `<p class="phase-when">${escapeHtml(when)}</p>` : ''}
    ${objectives.length ? `<h4>Objectives</h4><ul>${objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>` : ''}
    ${deliverables.length ? `<h4>Deliverables</h4><ul>${deliverables.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}
    ${resources.length ? `<h4>Resources</h4><ul class="phase-resources">${resources.map((r) => {
      const href = safeUrl(r.url || '');
      const label = escapeHtml(r.title || domainOf(r.url) || 'Resource');
      const link = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `<span>${label}</span>`;
      return `<li>${link} <span class="resource-type">${escapeHtml(r.resource_type || '')}</span></li>`;
    }).join('')}</ul>` : ''}
  </article>`;
}

export function roadmapView(data) {
  const roadmap = data && data.roadmap;
  if (!roadmap) {
    return '<p class="muted-note">No roadmap yet for this goal. Answer the planning questions to generate one, or use Quick roadmap.</p>';
  }
  const phases = Array.isArray(roadmap.phases) ? roadmap.phases : [];
  return `<section class="roadmap">
    <h3>${escapeHtml(roadmap.title || 'Your roadmap')}</h3>
    ${roadmap.overview ? `<p class="roadmap-overview">${escapeHtml(roadmap.overview)}</p>` : ''}
    <p class="roadmap-meta">${escapeHtml(roadmap.total_phases ?? phases.length)} phases · ${escapeHtml(roadmap.total_duration_weeks ?? '')} weeks total</p>
    ${phases.map(phaseCard).join('')}
  </section>`;
}

export function leaderboardList(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return '<p class="muted-note">No public goals yet. Completed goals you choose to share will appear here.</p>';
  }
  const rows = entries.map((e, i) => `<li>
    <span class="lb-rank">#${i + 1}</span>
    <span class="lb-goal">${escapeHtml(e.goal || e.goal_id)}</span>
    <span class="lb-meta">${escapeHtml(e.user_name || 'Anonymous')} · ${escapeHtml(e.completed_phases ?? 0)}/${escapeHtml(e.total_phases ?? 0)} phases · score ${escapeHtml(e.score ?? 0)}</span>
  </li>`).join('');
  return `<ol class="leaderboard">${rows}</ol>`;
}
