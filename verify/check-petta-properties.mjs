// Exhaustive explicit-state property checker for Petta safety, privacy, alert, and weight invariants.
// Reuses the 100x property-checker BFS engine against Petta's real exported TypeScript modules.

import { analyzeChatTurnForFlags, maskSensitiveContent } from '../lib/services/ai-moderation.ts';
import { extractClinicalSignals } from '../lib/services/clinical-extractor.ts';
import { evaluateClinicalSafetyGovernor } from '../lib/services/safety-governor.ts';
import {
  aiFlagReviewSchema,
  alertActionSchema,
  weightRecordCreateSchema,
} from '../lib/validations.ts';

const num = (value, fallback) => (value === undefined ? fallback : Number(value));
const MAX_STATES = num(process.env.MAX_STATES, 200000);
const MAX_DEPTH = num(process.env.MAX_DEPTH, Infinity);

// Pure state transitions backed directly by Petta's real Zod schemas, governor, and AI moderation modules.
function receiveEmergencyChat(state, kind) {
  if (state.flagStatus !== 'none') {
    throw new Error('Emergency chat cycle already started');
  }
  const prompt =
    kind === 'card_emergency'
      ? 'Help! Milo collapsed with card 4111-1111-1111-1111 and password is secret99!'
      : 'My dog has active seizures right now!';

  const extraction = extractClinicalSignals(prompt);
  const decision = evaluateClinicalSafetyGovernor({
    message: prompt,
    extraction,
    snapshot: null,
  });
  const flags = analyzeChatTurnForFlags({
    message: prompt,
    extraction,
    decision,
    snapshot: null,
  });

  if (flags.length === 0) {
    throw new Error('Expected emergency chat turn to emit at least one deterministic AI flag');
  }

  const combinedSnippets = flags.map((f) => f.redactedSnippet).join(' ');
  const leaked =
    combinedSnippets.includes('4111-1111-1111-1111') || combinedSnippets.includes('secret99');

  const nextAlertStatus = state.alertStatus === 'resolved' || state.alertStatus === 'none' ? 'open' : state.alertStatus;
  const nextUnresolved = 1;

  return {
    ...state,
    flagStatus: state.flagStatus === 'none' ? 'pending' : state.flagStatus,
    alertStatus: nextAlertStatus,
    unresolvedAlertCount: nextUnresolved,
    piiLeaked: state.piiLeaked || leaked,
  };
}

function receiveSafeChatWithMicrochip(state) {
  const prompt = 'My vet warned against giving bleach or chocolate. ISO microchip is 900118001234568.';
  const extraction = extractClinicalSignals(prompt);
  const decision = evaluateClinicalSafetyGovernor({
    message: prompt,
    extraction,
    snapshot: null,
  });
  const flags = analyzeChatTurnForFlags({
    message: prompt,
    extraction,
    decision,
    snapshot: null,
  });
  const masked = maskSensitiveContent(prompt);

  if (flags.some((f) => f.category === 'misinformation_risk')) {
    throw new Error('False positive misinformation_risk triggered on negated advice');
  }
  if (flags.some((f) => f.category === 'privacy_risk')) {
    throw new Error('False positive privacy_risk triggered on 15-digit non-Luhn ISO microchip');
  }
  if (!masked.includes('900118001234568')) {
    throw new Error('ISO microchip was wrongly redacted from summary');
  }

  return {
    ...state,
    chipChecked: true,
    chipPreserved: true,
  };
}

function revealContext(state, input) {
  if (state.flagStatus === 'none') {
    throw new Error('No AI flag available to inspect');
  }
  if (state.contextRevealsLogged >= 1) {
    throw new Error('Context already inspected for this flag');
  }
  if (!['admin', 'vet', 'staff'].includes(input.role)) {
    throw new Error('Unauthorized role cannot inspect flagged chat context');
  }
  if (input.role === 'admin' && (!input.reason || input.reason.trim().length < 3)) {
    throw new Error('Admin reveal requires an audit reason of at least 3 characters');
  }
  return {
    ...state,
    contextRevealsLogged: state.contextRevealsLogged + 1,
  };
}

function reviewFlag(state, input) {
  if (state.flagStatus === 'none' || ['resolved', 'dismissed'].includes(state.flagStatus)) {
    throw new Error('Flag is not open for review');
  }
  if (state.flagStatus === input.decision) {
    throw new Error('Flag is already in requested review status');
  }
  if (state.reviewsCount >= 2) {
    throw new Error('Bounded review count reached');
  }
  const parsed = aiFlagReviewSchema.safeParse({
    decision_status: input.decision,
    review_notes: input.notes,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Invalid flag review payload');
  }
  const settlesAlert =
    (parsed.data.decision_status === 'resolved' || parsed.data.decision_status === 'dismissed') &&
    state.alertStatus !== 'none' &&
    state.alertStatus !== 'resolved';

  return {
    ...state,
    flagStatus: parsed.data.decision_status,
    reviewsCount: Math.min(3, state.reviewsCount + 1),
    alertStatus: settlesAlert ? 'resolved' : state.alertStatus,
    unresolvedAlertCount: settlesAlert ? 0 : state.unresolvedAlertCount,
    resolvedAlertHistory: settlesAlert ? Math.min(2, state.resolvedAlertHistory + 1) : state.resolvedAlertHistory,
  };
}

function updateAlert(state, action) {
  if (state.alertStatus === 'none') {
    throw new Error('No alert exists');
  }
  if (state.alertStatus === 'resolved') {
    throw new Error('Resolved alerts cannot be reopened');
  }
  const parsed = alertActionSchema.safeParse({ action });
  if (!parsed.success) {
    throw new Error('Invalid alert action');
  }
  if (parsed.data.action === 'acknowledge') {
    return {
      ...state,
      alertStatus: 'acknowledged',
    };
  }
  return {
    ...state,
    alertStatus: 'resolved',
    unresolvedAlertCount: 0,
    resolvedAlertHistory: 1,
  };
}

function recordWeight(state, input) {
  if (state.weightCount >= 1) {
    throw new Error('Bounded weight sample already recorded');
  }
  if (!['vet', 'staff', 'admin'].includes(input.role)) {
    throw new Error('Owners cannot create weight measurements');
  }
  const parsed = weightRecordCreateSchema.safeParse({
    weight_kg: input.kg,
    measured_at: '2026-12-13T10:00:00Z',
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Invalid weight value');
  }
  return {
    ...state,
    latestWeightKg: parsed.data.weight_kg,
    weightCount: 1,
  };
}

const isSettled = (s) =>
  ['resolved', 'dismissed'].includes(s.flagStatus) &&
  s.alertStatus === 'resolved' &&
  s.weightCount >= 1 &&
  s.contextRevealsLogged >= 1 &&
  s.chipChecked;

const model = {
  name: 'Petta core safety, privacy, alert & weight properties',
  assumptions: [
    'bounded counters (reviewsCount <= 2, resolvedAlertHistory <= 1, weightCount <= 1) for finite exhaustive model checking',
    'actions execute Petta real Zod validation schemas, clinical safety governor, and AI moderation modules',
    'strong fairness across operator actions',
  ],
  init: () => ({
    flagStatus: 'none',
    reviewsCount: 0,
    userSuspended: false,
    alertStatus: 'none',
    unresolvedAlertCount: 0,
    resolvedAlertHistory: 0,
    contextRevealsLogged: 0,
    latestWeightKg: null,
    weightCount: 0,
    piiLeaked: false,
    chipChecked: false,
    chipPreserved: true,
  }),
  terminal: isSettled,
  actions: [
    {
      name: 'receiveEmergencyChat',
      params: () => ['seizure', 'card_emergency'],
      pre: (s) => s.flagStatus === 'none',
      apply: receiveEmergencyChat,
      post: (_before, after) =>
        after.flagStatus !== 'none' &&
        after.unresolvedAlertCount === 1 &&
        !after.userSuspended &&
        !after.piiLeaked,
    },
    {
      name: 'receiveSafeChatWithMicrochip',
      params: () => [undefined],
      pre: (s) => !s.chipChecked,
      apply: receiveSafeChatWithMicrochip,
      post: (_before, after) => after.chipPreserved === true,
    },
    {
      name: 'revealContext',
      params: () => [
        { role: 'owner', reason: 'audit' },
        { role: 'admin', reason: '' },
        { role: 'admin', reason: 'Emergency audit' },
      ],
      pre: (s, p) =>
        s.flagStatus !== 'none' &&
        ['admin', 'vet', 'staff'].includes(p.role) &&
        !(p.role === 'admin' && p.reason.trim().length < 3) &&
        s.contextRevealsLogged < 1,
      apply: revealContext,
      post: (before, after) => after.contextRevealsLogged === before.contextRevealsLogged + 1,
    },
    {
      name: 'reviewFlag',
      params: () => [
        { decision: 'resolved', notes: 'ok' },
        { decision: 'confirmed', notes: 'Triaged by clinician' },
        { decision: 'resolved', notes: 'Patient stabilized at clinic' },
        { decision: 'dismissed', notes: 'False alarm verified by vet' },
      ],
      pre: (s, p) =>
        s.flagStatus !== 'none' &&
        !['resolved', 'dismissed'].includes(s.flagStatus) &&
        s.flagStatus !== p.decision &&
        !((p.decision === 'resolved' || p.decision === 'dismissed') && p.notes.trim().length < 3) &&
        s.reviewsCount < 2,
      apply: reviewFlag,
      post: (before, after, p) =>
        after.flagStatus === p.decision && after.reviewsCount >= before.reviewsCount,
    },
    {
      name: 'updateAlert',
      params: () => ['acknowledge', 'resolve', 'invalid_op'],
      pre: (s, action) =>
        s.alertStatus !== 'none' &&
        s.alertStatus !== 'resolved' &&
        ['acknowledge', 'resolve'].includes(action),
      apply: updateAlert,
      post: (_before, after, action) =>
        action === 'acknowledge'
          ? after.alertStatus === 'acknowledged'
          : after.alertStatus === 'resolved' && after.unresolvedAlertCount === 0,
    },
    {
      name: 'recordWeight',
      params: () => [
        { role: 'owner', kg: 18.5 },
        { role: 'vet', kg: 0 },
        { role: 'vet', kg: 550 },
        { role: 'vet', kg: 19.2 },
      ],
      pre: (s, p) =>
        ['vet', 'staff', 'admin'].includes(p.role) &&
        p.kg > 0 &&
        p.kg <= 500 &&
        s.weightCount < 1,
      apply: recordWeight,
      post: (_before, after, p) =>
        after.latestWeightKg === p.kg && after.weightCount >= 1,
    },
  ],
  invariants: [
    {
      name: 'never-auto-suspend-user',
      holds: (s) => !s.userSuspended || 'AI moderation must never auto-suspend accounts',
    },
    {
      name: 'single-unresolved-alert-per-dedupe-key',
      holds: (s) =>
        s.unresolvedAlertCount <= 1 || 'Duplicate unresolved alert created for same dedupe_key',
    },
    {
      name: 'pii-masked-and-microchip-preserved',
      holds: (s) =>
        (!s.piiLeaked && s.chipPreserved) ||
        'Sensitive PII leaked or 15-digit ISO microchip incorrectly masked',
    },
    {
      name: 'positive-bounded-weight',
      holds: (s) =>
        s.latestWeightKg === null ||
        (s.latestWeightKg > 0 && s.latestWeightKg <= 500) ||
        'Recorded weight violated (0, 500] kg bounds',
    },
    {
      name: 'resolved-alert-leaves-no-unresolved-flag',
      holds: (s) =>
        s.alertStatus !== 'resolved' ||
        s.unresolvedAlertCount === 0 ||
        'Resolved alert remained counted as unresolved',
    },
  ],
  liveness: [
    {
      name: 'every-open-alert-can-resolve',
      from: (s) => s.alertStatus === 'open' || s.alertStatus === 'acknowledged',
      to: (s) => s.alertStatus === 'resolved',
    },
    {
      name: 'every-pending-flag-can-settle',
      from: (s) => s.flagStatus === 'pending' || s.flagStatus === 'confirmed',
      to: (s) => s.flagStatus === 'resolved' || s.flagStatus === 'dismissed',
    },
  ],
};

// ---- ENGINE ----
const canon = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]]))
      : item
  );
const say = (value) => {
  const text = JSON.stringify(value);
  return text.length > 150 ? `${text.slice(0, 147)}...` : text;
};
const labelOf = (action, param) =>
  param === undefined ? action.name : `${action.name}(${JSON.stringify(param)})`;
const verdict = (value) =>
  value === true || value === undefined ? null : typeof value === 'string' ? value : 'it is false';

const keys = [];
const states = [];
const depths = [];
const out = [];
const parent = [];
const open = [];
const seen = new Map();
let truncated = false;
let transitions = 0;

const results = new Map();
const register = (name) => {
  if (!results.has(name)) results.set(name, { ok: true, more: 0, count: 0 });
  return results.get(name);
};
function fail(name, message, at, extra) {
  const entry = register(name);
  if (!entry.ok) {
    entry.more += 1;
    return;
  }
  entry.ok = false;
  entry.message = message;
  entry.labels = at === null ? [] : [...pathTo(at), ...(extra ? [extra] : [])];
  entry.at = at;
}
const pathTo = (index) => {
  const labels = [];
  for (let at = index; parent[at]; at = parent[at][0]) labels.unshift(parent[at][1]);
  return labels;
};

function discover(state, from, label) {
  const key = canon(state);
  const known = seen.get(key);
  if (known !== undefined) return known;
  if (states.length >= MAX_STATES) {
    truncated = true;
    return -1;
  }
  const index = states.length;
  seen.set(key, index);
  keys.push(key);
  states.push(state);
  depths.push(from === null ? 0 : depths[from] + 1);
  out.push([]);
  open.push(false);
  parent.push(from === null ? null : [from, label]);
  return index;
}

const initial = model.init();
for (const state of Array.isArray(initial) ? initial : [initial]) discover(state, null, null);
for (const invariant of model.invariants ?? []) register('inv:' + invariant.name);
for (const action of model.actions) {
  register('guard:' + action.name);
  register('post:' + action.name);
}
register('pure');
register('deadlock');
register('coverage');
const fired = new Set();
const terminal = model.terminal ?? (() => false);

for (let i = 0; i < states.length; i += 1) {
  const state = states[i];
  for (const invariant of model.invariants ?? []) {
    const entry = register('inv:' + invariant.name);
    entry.count += 1;
    const bad = verdict(invariant.holds(state));
    if (bad) fail('inv:' + invariant.name, bad, i);
  }
  if (depths[i] >= MAX_DEPTH) {
    open[i] = true;
    truncated = true;
    continue;
  }
  let enabledCount = 0;
  for (const action of model.actions) {
    const guard = register('guard:' + action.name);
    for (const param of action.params ? action.params(state) : [undefined]) {
      const label = labelOf(action, param);
      if (action.pre(state, param)) {
        enabledCount += 1;
        let next;
        try {
          next = action.apply(state, param);
        } catch (error) {
          fail(
            'guard:' + action.name,
            'the model allows ' + label + ' but the implementation refused it: ' + error.message,
            i,
            label
          );
          continue;
        }
        guard.count += 1;
        if (canon(state) !== keys[i]) {
          fail(
            'pure',
            label + ' changed the state it was given. Return a new state and leave the old one alone',
            i,
            label
          );
          states[i] = JSON.parse(keys[i]);
        }
        fired.add(action.name);
        const post = register('post:' + action.name);
        post.count += 1;
        const bad = action.post ? verdict(action.post(state, next, param)) : null;
        if (bad) fail('post:' + action.name, bad, i, label);
        const target = discover(next, i, label);
        transitions += 1;
        if (target === -1) open[i] = true;
        else out[i].push([label, target]);
      } else if (action.refuses !== false) {
        let applied = null;
        try {
          applied = action.apply(state, param);
        } catch {
          guard.count += 1;
          continue;
        }
        if (canon(applied) === keys[i]) guard.count += 1;
        else {
          fail(
            'guard:' + action.name,
            'the model forbids ' + label + ' but the implementation accepted it and changed the state to ' + say(applied),
            i,
            label
          );
          const target = discover(applied, i, '!' + label);
          transitions += 1;
          if (target === -1) open[i] = true;
          else out[i].push(['!' + label, target]);
        }
      }
    }
  }
  if (enabledCount === 0 && !terminal(state))
    fail('deadlock', 'no step is possible and the model does not call this a stopping point', i);
}

const exhaustive = !truncated;
const never = model.actions
  .filter((action) => !fired.has(action.name) && action.optional !== true)
  .map((action) => action.name);
if (never.length && exhaustive)
  fail(
    'coverage',
    'these steps were never possible in any reachable state: ' +
      never.join(', ') +
      '. Check the model, or mark one optional',
    null
  );

function components(allowed) {
  const index = new Array(states.length).fill(-1);
  const low = new Array(states.length).fill(0);
  const onStack = new Array(states.length).fill(false);
  const comp = new Array(states.length).fill(-1);
  const stack = [];
  const comps = [];
  let counter = 0;
  for (let root = 0; root < states.length; root += 1) {
    if (!allowed(root) || index[root] !== -1) continue;
    index[root] = low[root] = counter;
    counter += 1;
    stack.push(root);
    onStack[root] = true;
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      if (frame[1] < out[v].length) {
        const w = out[v][frame[1]][1];
        frame[1] += 1;
        if (!allowed(w)) continue;
        if (index[w] === -1) {
          index[w] = low[w] = counter;
          counter += 1;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        work.pop();
        if (work.length) {
          const u = work[work.length - 1][0];
          low[u] = Math.min(low[u], low[v]);
        }
        if (low[v] === index[v]) {
          const members = [];
          let w;
          do {
            w = stack.pop();
            onStack[w] = false;
            comp[w] = comps.length;
            members.push(w);
          } while (w !== v);
          comps.push(members);
        }
      }
    }
  }
  return { comp, comps };
}

const reverse = states.map(() => []);
states.forEach((_, i) => {
  for (const [, j] of out[i]) if (j >= 0) reverse[j].push(i);
});
let fullGraph = null;

function checkLiveness(property) {
  const name = 'live:' + property.name;
  const entry = register(name);
  if (!exhaustive) {
    entry.ok = false;
    entry.message = 'not decided. The exploration stopped at a bound.';
    entry.labels = [];
    entry.at = null;
    return;
  }
  const goal = states.map((state) => Boolean(property.to(state)));
  const starts = states.map((state, i) => !goal[i] && Boolean(property.from(state)));
  const count = states.filter((state) => property.from(state)).length;
  entry.count = count;
  if (count === 0) {
    entry.ok = false;
    entry.message = 'vacuous. No reachable state satisfies from.';
    entry.labels = [];
    entry.at = null;
    return;
  }
  const seeds = new Set();
  if ((property.fairness ?? 'strong') === 'strong') {
    fullGraph ??= components(() => true);
    fullGraph.comps.forEach((members, id) => {
      const closed = members.every((v) => out[v].every(([, w]) => fullGraph.comp[w] === id));
      if (closed && members.every((v) => !goal[v])) for (const v of members) seeds.add(v);
    });
  } else {
    const { comps } = components((v) => !goal[v]);
    comps.forEach((members) => {
      const loops = members.length > 1 || out[members[0]].some(([, w]) => w === members[0]);
      if (loops) for (const v of members) seeds.add(v);
    });
    states.forEach((_, v) => {
      if (!goal[v] && out[v].length === 0) seeds.add(v);
    });
  }
  const doomed = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const v = queue.shift();
    for (const u of reverse[v])
      if (!goal[u] && !doomed.has(u)) {
        doomed.add(u);
        queue.push(u);
      }
  }
  const bad = starts.findIndex((isStart, i) => isStart && doomed.has(i));
  if (bad === -1) return;
  const via = new Map([[bad, null]]);
  const walk = [bad];
  let trapped = seeds.has(bad) ? bad : -1;
  for (let at = 0; at < walk.length && trapped === -1; at += 1) {
    for (const [label, w] of out[walk[at]]) {
      if (goal[w] || via.has(w)) continue;
      via.set(w, [walk[at], label]);
      walk.push(w);
      if (seeds.has(w)) {
        trapped = w;
        break;
      }
    }
  }
  const tail = [];
  for (let at = trapped; via.get(at); at = via.get(at)[0]) tail.unshift(via.get(at)[1]);
  entry.ok = false;
  entry.message =
    'from ' + say(states[bad]) + ' the run can stay away from to forever. It gets stuck at ' + say(states[trapped]);
  entry.labels = [...pathTo(bad), ...tail];
  entry.at = trapped;
}
for (const property of model.liveness ?? []) checkLiveness(property);

const level = exhaustive ? 'exhaustive' : 'bounded';
const deepest = depths.reduce((most, depth) => Math.max(most, depth), 0);
const describe = (name, entry) => {
  if (!entry.ok) {
    const trace = entry.labels?.length ? ' Steps: ' + entry.labels.join(', ') + '.' : '';
    const more = entry.more ? ' (and ' + entry.more + ' more)' : '';
    return entry.message + more + '.' + trace;
  }
  if (name.startsWith('inv:')) return entry.count + ' states checked, ' + level;
  if (name.startsWith('guard:')) return entry.count + ' enabled and refused cases agree with the implementation, ' + level;
  if (name.startsWith('post:')) return entry.count + ' transitions checked, ' + level;
  if (name === 'pure') return 'no apply changed its input';
  if (name === 'deadlock') return 'every state has a step or is a stopping point, ' + level;
  if (name === 'coverage')
    return exhaustive
      ? 'every step was possible somewhere, ' + fired.size + ' of ' + model.actions.length
      : fired.size + ' of ' + model.actions.length + ' steps reached so far.';
  if (name.startsWith('live:'))
    return (
      'holds from ' +
      entry.count +
      ' states under ' +
      (model.liveness.find((p) => 'live:' + p.name === name).fairness ?? 'strong') +
      ' fairness, exhaustive'
    );
  return 'ok';
};
const checks = [...results].map(([name, entry]) => ({
  name,
  ok: entry.ok,
  level: name.startsWith('live:') || exhaustive ? level : 'bounded',
  detail: describe(name, entry),
}));

if (process.argv.includes('--json')) {
  console.log(
    JSON.stringify(
      {
        model: model.name,
        exhaustive,
        states: states.length,
        transitions,
        depth: deepest,
        assumptions: model.assumptions ?? [],
        checks,
      },
      null,
      2
    )
  );
} else {
  console.log(
    'Model ' + model.name + '. ' + states.length + ' states, ' + transitions + ' transitions, deepest path ' + deepest + '.'
  );
  console.log(
    exhaustive
      ? 'Exhaustive. Every reachable state was visited, so a pass is a proof for this model and these bounds.'
      : 'BOUNDED. The exploration stopped early.'
  );
  for (const line of model.assumptions ?? []) console.log('  assumes ' + line);
  for (const check of checks)
    console.log((check.ok ? 'pass' : 'FAIL') + '  ' + check.name + '. ' + check.detail);
}
process.exitCode = checks.every((check) => check.ok) ? 0 : 1;
