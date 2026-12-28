import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isUuidLike, getAnonymousOwnerId, buildGoalsHeaders, ANON_STORAGE_KEY,
} from '../src/goalsApi.js';
import { parseAuthError, supabaseConfig } from '../src/auth.js';
import {
  validateGoalText, expiresText, goalCard, phaseCard, roadmapView,
  questionsForm, buildAnswersPayload, leaderboardList,
} from '../src/goalsRender.js';

function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

test('anonymous owner id: creates, persists, reuses valid uuid', () => {
  const s = fakeStorage();
  const a = getAnonymousOwnerId(s);
  assert.ok(isUuidLike(a));
  assert.equal(getAnonymousOwnerId(s), a);
  assert.equal(s.getItem(ANON_STORAGE_KEY), a);
  const existing = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(getAnonymousOwnerId(fakeStorage({ [ANON_STORAGE_KEY]: existing })), existing);
  const junk = fakeStorage({ [ANON_STORAGE_KEY]: 'not-a-uuid' });
  const c = getAnonymousOwnerId(junk);
  assert.ok(isUuidLike(c));
  assert.notEqual(c, 'not-a-uuid');
});

test('buildGoalsHeaders: anon vs JWT vs claim', () => {
  assert.deepEqual(buildGoalsHeaders({ anonId: 'u1' }), { 'X-Anonymous-Owner': 'u1' });
  assert.deepEqual(buildGoalsHeaders({ accessToken: 'tok', anonId: 'u1' }), { Authorization: 'Bearer tok' });
  assert.deepEqual(
    buildGoalsHeaders({ accessToken: 'tok', anonId: 'u1', includeAnon: true }),
    { Authorization: 'Bearer tok', 'X-Anonymous-Owner': 'u1' },
  );
  assert.deepEqual(buildGoalsHeaders({}), {});
});

test('supabaseConfig + parseAuthError', () => {
  assert.equal(supabaseConfig({}).configured, false);
  assert.equal(supabaseConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }).configured, true);
  assert.equal(parseAuthError('?error=access_denied&error_description=Nope', ''), 'Nope');
  assert.match(parseAuthError('', '#error=provider_disabled&error_description=Google%20disabled'), /Google disabled/);
  assert.equal(parseAuthError('', ''), '');
});

test('validateGoalText mirrors server gates including Unicode letters', () => {
  assert.match(validateGoalText('ab'), /at least 3 characters/);
  assert.match(validateGoalText('12345'), /at least 3 letters/);
  assert.equal(validateGoalText('learn rust programming'), '');
  assert.equal(validateGoalText('रस्ट सीखें'), '');
});

test('expiresText formats anonymous expiry', () => {
  const now = new Date('2026-12-08T00:00:00Z');
  assert.match(expiresText('2026-12-08T03:00:00Z', now), /expires in 3h/);
  assert.match(expiresText('2026-12-11T00:00:00Z', now), /expires in 3 days/);
  assert.match(expiresText('2026-12-07T00:00:00Z', now), /expired/);
  assert.equal(expiresText(null, now), '');
});

test('goalCard escapes and shows progress + expiry', () => {
  const html = goalCard({
    goal_id: 'goal_1', goal: '<b>learn</b> rust', intent: 'technical', status: 'active',
    completed_phases: 1, total_phases: 4, score: 25, expires_at: '2026-12-08T03:00:00Z',
  }, new Date('2026-12-08T00:00:00Z'));
  assert.ok(!html.includes('<b>learn</b>'));
  assert.match(html, /1\/4 phases/);
  assert.match(html, /expires in 3h/);
  assert.match(html, /data-goal-id="goal_1"/);
});

test('questionsForm renders radios for single_choice, text otherwise', () => {
  const html = questionsForm([
    { id: 1, question: 'Timeline?', description: 'Pick one', type: 'single_choice', options: ['1 month', '<script>x</script>'] },
    { id: 2, question: 'Outcome?', type: 'open', options: [] },
  ]);
  assert.match(html, /name="q_1"[^>]*value="1 month"/);
  assert.ok(!html.includes('<script>x</script>'));
  assert.match(html, /name="q_2"/);
  assert.match(html, /Build my roadmap/);
});

test('buildAnswersPayload keeps question order, omits blanks', () => {
  const qs = [{ id: 2 }, { id: 1 }, { id: 3 }];
  assert.deepEqual(buildAnswersPayload(qs, { 1: '  a ', 2: '', 3: 'c' }), [
    { question_id: 1, answer: 'a' },
    { question_id: 3, answer: 'c' },
  ]);
  assert.deepEqual(buildAnswersPayload(qs, {}), []);
});

test('phaseCard + roadmapView render phases 1-indexed with toggle state', () => {
  const html = roadmapView({
    roadmap: {
      title: 'Plan <X>', overview: 'A journey', total_phases: 1, total_duration_weeks: 4,
      phases: [{
        id: 1, title: 'Foundations', description: 'Start', duration_weeks: 2, deadline: '2026-12-22',
        objectives: ['Set up'], deliverables: ['Repo'], completion_type: 'foundation', is_completed: true,
        resources: [{ title: 'Rust Book', url: 'https://doc.rust-lang.org/book/', resource_type: 'article' }],
      }],
    },
  });
  assert.ok(!html.includes('Plan <X>'));
  assert.match(html, /Phase 1: Foundations/);
  assert.match(html, /data-phase-id="1"[^>]*checked/);
  assert.match(html, /doc\.rust-lang\.org/);
  assert.match(phaseCard({ id: 2, title: 'Second', is_completed: false }), /Phase 2: Second/);
});

test('phaseCard rejects unsafe resource URLs', () => {
  const html = phaseCard({
    id: 1, title: 'Safe', is_completed: false,
    resources: [{ title: 'Bad', url: 'javascript:alert(1)', resource_type: 'doc' }],
  });
  assert.ok(!html.includes('javascript:alert'));
  assert.match(html, /<span>Bad<\/span>/);
});

test('roadmapView without roadmap shows guidance, leaderboard handles empty', () => {
  assert.match(roadmapView({ roadmap: null }), /No roadmap yet/);
  assert.match(leaderboardList([]), /No public goals yet/);
  assert.match(leaderboardList([{ goal: 'g', user_name: 'A', score: 5, completed_phases: 1, total_phases: 2 }]), /#1/);
});
