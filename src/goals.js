import {
  getSession, signInWithGoogle, signOut, onAuthChange, authConfigured, parseAuthError,
} from './auth.js';
import { createGoalsApi } from './goalsApi.js';
import {
  goalCard, questionsForm, roadmapView, leaderboardList, validateGoalText, buildAnswersPayload,
} from './goalsRender.js';
import { escapeHtml } from './render.js';

function friendlyError(e) {
  if (e && e.message) return e.message;
  return 'Something went wrong — please try again.';
}

export function initGoals() {
  const els = {
    view: document.getElementById('goalsView'),
    searchView: document.getElementById('searchView'),
    navBtn: document.getElementById('goalsNavBtn'),
    backBtn: document.getElementById('backToSearchBtn'),
    authNote: document.getElementById('authNote'),
    signInBtn: document.getElementById('signInBtn'),
    signOutBtn: document.getElementById('signOutBtn'),
    userEmail: document.getElementById('userEmail'),
    claimBanner: document.getElementById('claimBanner'),
    claimText: document.getElementById('claimText'),
    claimBtn: document.getElementById('claimBtn'),
    form: document.getElementById('goalForm'),
    input: document.getElementById('goalInput'),
    quickBtn: document.getElementById('quickBtn'),
    status: document.getElementById('goalsStatus'),
    questionsBox: document.getElementById('questionsBox'),
    roadmapBox: document.getElementById('roadmapBox'),
    myGoals: document.getElementById('myGoalsList'),
    leaderboard: document.getElementById('leaderboardList'),
    leaderboardBtn: document.getElementById('leaderboardBtn'),
  };
  if (!els.view || !els.navBtn) return;

  const api = createGoalsApi({
    getAccessToken: async () => {
      const s = await getSession();
      return s ? s.access_token : null;
    },
  });

  let currentGoalId = null;
  let currentQuestions = [];
  let leaderboardLoaded = false;

  const setStatus = (msg) => { els.status.textContent = msg; };

  function showGoalsView(show, { updateHash = true } = {}) {
    els.view.hidden = !show;
    if (els.searchView) els.searchView.hidden = show;
    document.body.classList.toggle('is-goals', show);
    els.navBtn.setAttribute('aria-pressed', String(show));
    if (updateHash) {
      if (show && location.hash !== '#goals') {
        history.pushState(null, '', `${location.pathname}${location.search}#goals`);
      } else if (!show && location.hash === '#goals') {
        history.pushState(null, '', `${location.pathname}${location.search}`);
      }
    }
    window.dispatchEvent(new CustomEvent('intentforge:goals-changed', { detail: { open: show } }));
    if (show) {
      window.scrollTo({ top: 0 });
      refreshMyGoals();
      if (!leaderboardLoaded) refreshLeaderboard();
    }
  }

  async function maybeShowClaimBanner() {
    try {
      const anonGoals = await api.listAsAnonymous();
      if (Array.isArray(anonGoals) && anonGoals.length > 0) {
        els.claimText.textContent = `You have ${anonGoals.length} anonymous goal${anonGoals.length === 1 ? '' : 's'} on this device. Save ${anonGoals.length === 1 ? 'it' : 'them'} to your account so they never expire.`;
        els.claimBanner.hidden = false;
        return;
      }
    } catch {
      /* anonymous list unavailable — no banner */
    }
    els.claimBanner.hidden = true;
  }

  async function refreshAuthUI(session) {
    if (!authConfigured()) {
      els.authNote.textContent = 'Google sign-in is not configured in this build. Anonymous goals work without an account — they are kept on this device and expire after 6 hours.';
      els.signInBtn.hidden = false;
      els.signInBtn.disabled = true;
      els.signOutBtn.hidden = true;
      els.userEmail.hidden = true;
      els.claimBanner.hidden = true;
      return;
    }
    if (session) {
      els.userEmail.textContent = (session.user && session.user.email) || '';
      els.userEmail.hidden = false;
      els.signInBtn.hidden = true;
      els.signOutBtn.hidden = false;
      els.authNote.textContent = 'Signed in — your goals are saved to your account and never expire.';
      await maybeShowClaimBanner();
    } else {
      els.userEmail.hidden = true;
      els.signInBtn.hidden = false;
      els.signInBtn.disabled = false;
      els.signOutBtn.hidden = true;
      els.claimBanner.hidden = true;
      els.authNote.textContent = 'Sign in with Google to keep goals permanently and across devices — or continue anonymously on this device.';
    }
  }

  async function refreshMyGoals() {
    try {
      const goals = await api.list();
      const list = Array.isArray(goals) ? goals : [];
      els.myGoals.innerHTML = list.length
        ? list.map((g) => goalCard(g)).join('')
        : '<p class="muted-note">No goals yet. Create your first one above.</p>';
    } catch (e) {
      els.myGoals.innerHTML = `<p class="muted-note">${escapeHtml(friendlyError(e))}</p>`;
    }
  }

  async function refreshLeaderboard() {
    try {
      const entries = await api.leaderboard();
      els.leaderboard.innerHTML = leaderboardList(entries);
      leaderboardLoaded = true;
    } catch (e) {
      els.leaderboard.innerHTML = `<p class="muted-note">${escapeHtml(friendlyError(e))}</p>`;
    }
  }

  function renderRoadmap(data) {
    currentGoalId = data.goal_id || currentGoalId;
    els.roadmapBox.innerHTML = roadmapView(data);
    if (Array.isArray(data.questions) && data.questions.length) {
      currentQuestions = data.questions;
      els.questionsBox.innerHTML = questionsForm(data.questions);
    } else {
      els.questionsBox.innerHTML = '';
    }
    els.roadmapBox.scrollIntoView({ block: 'start' });
  }

  // ---- View toggle ----
  els.navBtn.addEventListener('click', () => showGoalsView(els.view.hidden));
  if (els.backBtn) els.backBtn.addEventListener('click', () => showGoalsView(false));
  window.addEventListener('intentforge:close-goals', () => {
    if (!els.view.hidden) showGoalsView(false, { updateHash: true });
  });
  window.addEventListener('hashchange', () => {
    const wantGoals = location.hash === '#goals';
    if (wantGoals === els.view.hidden) showGoalsView(wantGoals, { updateHash: false });
  });

  // ---- Auth ----
  els.signInBtn.addEventListener('click', async () => {
    try {
      setStatus('Redirecting to Google sign-in…');
      await signInWithGoogle();
    } catch (e) {
      setStatus(friendlyError(e));
    }
  });
  els.signOutBtn.addEventListener('click', async () => {
    await signOut();
    els.claimBanner.hidden = true;
    refreshMyGoals();
  });
  els.claimBtn.addEventListener('click', async () => {
    try {
      const session = await getSession();
      if (!session) throw new Error('Please sign in first.');
      setStatus('Saving your anonymous goals to your account…');
      await api.claim(session.access_token);
      api.clearAnonymous();
      els.claimBanner.hidden = true;
      setStatus('Your anonymous goals are now saved to your account.');
      refreshMyGoals();
    } catch (e) {
      setStatus(friendlyError(e));
    }
  });
  onAuthChange((session) => {
    refreshAuthUI(session);
    if (!els.view.hidden) refreshMyGoals();
  });

  // OAuth errors come back on the redirect URL (e.g. provider disabled).
  const authErr = parseAuthError(window.location.search, window.location.hash);
  if (authErr) {
    els.authNote.textContent = `Google sign-in failed: ${authErr} If Google sign-in is not enabled on the auth backend yet, anonymous goals still work.`;
    const u = new URL(window.location.href);
    u.searchParams.delete('error');
    u.searchParams.delete('error_description');
    u.searchParams.delete('code');
    history.replaceState(null, '', u.pathname + u.search);
  }

  // ---- Create flows ----
  function setCreateBusy(busy) {
    const submitBtn = els.form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = busy;
    els.quickBtn.disabled = busy;
  }

  els.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.input.value;
    const err = validateGoalText(text);
    if (err) { setStatus(err); els.input.focus(); return; }
    setCreateBusy(true);
    setStatus('Creating your goal and searching for resources — this can take a few seconds…');
    try {
      const res = await api.create(text.trim());
      currentGoalId = res.goal_id;
      currentQuestions = Array.isArray(res.questions) ? res.questions : [];
      els.questionsBox.innerHTML = questionsForm(currentQuestions);
      els.roadmapBox.innerHTML = '';
      setStatus('Answer a few questions to tailor your roadmap, then tap “Build my roadmap”.');
      els.questionsBox.scrollIntoView({ block: 'start' });
      refreshMyGoals();
    } catch (err2) {
      setStatus(friendlyError(err2));
    } finally {
      setCreateBusy(false);
    }
  });

  els.quickBtn.addEventListener('click', async () => {
    const text = els.input.value;
    const err = validateGoalText(text);
    if (err) { setStatus(err); els.input.focus(); return; }
    setCreateBusy(true);
    setStatus('Building your roadmap (3-month plan, 5–10 h/week defaults)…');
    try {
      const res = await api.quick(text.trim());
      els.questionsBox.innerHTML = '';
      renderRoadmap(res);
      setStatus('Roadmap ready — tick phases off as you complete them.');
      refreshMyGoals();
    } catch (e) {
      setStatus(friendlyError(e));
    } finally {
      setCreateBusy(false);
    }
  });

  els.questionsBox.addEventListener('submit', async (e) => {
    if (!e.target || e.target.id !== 'answersForm') return;
    e.preventDefault();
    const values = {};
    for (const q of currentQuestions) {
      const checked = document.querySelector(`input[name="q_${q.id}"]:checked`);
      const textInput = document.querySelector(`input[name="q_${q.id}"]:not([type="radio"])`);
      values[q.id] = checked ? checked.value : (textInput ? textInput.value : '');
    }
    const payload = buildAnswersPayload(currentQuestions, values);
    if (!payload.length || !currentGoalId) {
      setStatus('Please answer at least one question before building the roadmap.');
      return;
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    setStatus('Building your personalized roadmap…');
    try {
      const res = await api.answers(currentGoalId, payload);
      els.questionsBox.innerHTML = '';
      renderRoadmap(res);
      setStatus('Roadmap ready — tick phases off as you complete them.');
      refreshMyGoals();
    } catch (e2) {
      setStatus(friendlyError(e2));
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // ---- Roadmap interactions ----
  els.roadmapBox.addEventListener('change', async (e) => {
    const input = e.target;
    if (!input || !input.matches || !input.matches('input[data-phase-id]') || !currentGoalId) return;
    const phaseId = Number(input.dataset.phaseId);
    const card = input.closest('.phase-card');
    if (card) card.classList.toggle('is-done', input.checked);
    try {
      await api.setProgress(currentGoalId, phaseId, input.checked);
      setStatus('Progress saved.');
      refreshMyGoals();
    } catch (err) {
      input.checked = !input.checked;
      if (card) card.classList.toggle('is-done', input.checked);
      setStatus(friendlyError(err));
    }
  });

  els.myGoals.addEventListener('click', async (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button[data-goal-id]') : null;
    if (!btn) return;
    try {
      setStatus('Loading goal…');
      const res = await api.get(btn.dataset.goalId);
      renderRoadmap(res);
      setStatus(`Loaded “${res.goal || btn.dataset.goalId}”.`);
    } catch (err) {
      setStatus(friendlyError(err));
    }
  });

  els.leaderboardBtn.addEventListener('click', () => { leaderboardLoaded = false; refreshLeaderboard(); });

  // ---- Init ----
  if (location.hash === '#goals') showGoalsView(true, { updateHash: false });
  getSession().then((s) => refreshAuthUI(s)).catch(() => refreshAuthUI(null));
  refreshMyGoals();
  refreshLeaderboard();
}
