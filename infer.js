// Which rule is this student following? Bayes over every known rule, plus "correct" and "something else".
import { compile, parseNumber, Q } from './dsl.js';

export const MODEL = {
  match: 0.9,        // chance a student who follows a rule gives that rule's answer
  stray: 0.01,       // chance they give one particular other answer (a slip)
  otherAny: 0.05,    // chance someone on an unknown rule gives any particular answer
  priorCorrect: 0.3,
  priorOther: 0.1,
  lock: 0.9,         // how sure we must be before sealing a prediction
};

export function hypotheses(skill, extra = []) {
  const bugs = [...skill.bugs, ...extra];
  const each = (1 - MODEL.priorCorrect - MODEL.priorOther) / bugs.length;
  return [
    { id: 'correct', kind: 'correct', prior: MODEL.priorCorrect, predict: skill.solve },
    ...bugs.map((b) => ({ ...b, kind: 'bug', prior: each })),
    { id: 'other', kind: 'other', prior: MODEL.priorOther, predict: () => null },
  ];
}

const like = (h, p, ans) => (h.kind === 'other' ? MODEL.otherAny : h.predict(p) === ans ? MODEL.match : MODEL.stray);

export function posterior(hyps, obs) {
  const w = hyps.map((h) => obs.reduce((acc, o) => acc * like(h, o.p, o.ans), h.prior));
  const z = w.reduce((a, b) => a + b, 0);
  return hyps.map((h, i) => ({ h, pr: w[i] / z })).sort((a, b) => b.pr - a.pr);
}

const H = (ps) => ps.reduce((s, x) => (x > 0 ? s - x * Math.log2(x) : s), 0);

// Expected bits learned about the student by asking problem p.
export function infoGain(post, p) {
  const preds = post.map(({ h }) => (h.kind === 'other' ? null : h.predict(p)));
  const outcomes = [...new Set(preds.filter((x) => x !== null))];
  let after = 0;
  const seen = post.map(() => 0);
  const score = (ls) => { const z = ls.reduce((a, b) => a + b, 0); if (z > 0) after += z * H(ls.map((x) => x / z)); };
  for (const o of outcomes) {
    score(post.map(({ h, pr }, i) => {
      const l = h.kind === 'other' ? MODEL.otherAny : preds[i] === o ? MODEL.match : MODEL.stray;
      seen[i] += l; return pr * l;
    }));
  }
  score(post.map(({ pr }, i) => pr * Math.max(0, 1 - seen[i])));
  return H(post.map((x) => x.pr)) - after;
}

export function nextQuestion(post, problems, used) {
  let best = null, bits = -1;
  for (const p of problems) {
    if (used.has(JSON.stringify(p))) continue;
    const b = infoGain(post, p);
    if (b > bits + 1e-9) { bits = b; best = p; }
  }
  return { p: best, bits };
}

// 'ask' | 'locked' (a wrong rule fits) | 'fine' (answers are right) | 'unknown' (wrong, but no known rule fits)
export function verdict(skill, post, obs) {
  const top = post[0];
  const wrong = obs.filter((o) => o.ans !== skill.solve(o.p));
  if (top.h.kind === 'bug' && top.pr >= MODEL.lock && wrong.filter((o) => top.h.predict(o.p) === o.ans).length >= 2) return 'locked';
  if (top.h.kind === 'correct' && top.pr >= MODEL.lock && obs.length >= 3) return 'fine';
  if (top.h.kind === 'other' && top.pr >= 0.6 && wrong.length >= 3) return 'unknown';
  return obs.length >= 7 ? (wrong.length >= 3 ? 'unknown' : 'fine') : 'ask';
}

// A question where this rule's answer is wrong, and no rival rule would give it.
export function predictionQuestion(skill, rule, hyps, problems, used) {
  let best = null, most = -1;
  for (const p of problems) {
    if (used.has(JSON.stringify(p))) continue;
    const guess = rule.predict(p);
    if (guess === null || guess === skill.solve(p)) continue;
    const rivals = hyps.filter((h) => h.id !== rule.id && h.kind !== 'other' && h.predict(p) !== guess).length;
    if (rivals > most) { most = rivals; best = p; }
  }
  return best;
}

// The gate for AI-proposed rules. A rule survives only if it reproduces every wrong answer the student gave.
export function checkProposals(skill, proposals, obs, problems) {
  const wrong = obs.filter((o) => o.ans !== skill.solve(o.p));
  const seen = new Set();
  return proposals.map((r) => {
    const out = { name: String(r?.name ?? '').slice(0, 60), say: String(r?.say ?? '').slice(0, 240), fix: String(r?.fix ?? '').slice(0, 280), rule: r?.rule, ok: false };
    if (!Array.isArray(r?.rule) || r.rule.length !== skill.correct.length) return { ...out, rule: [], why: `needs ${skill.correct.length} expression(s)` };
    let predict;
    try { predict = compile(r.rule, skill.vars); } catch (e) { return { ...out, why: `not a valid rule: ${e.message}` }; }
    const miss = wrong.find((o) => predict(o.p) !== o.ans);
    if (wrong.length < 2) return { ...out, why: 'needs at least two wrong answers to check against' };
    if (miss) return { ...out, why: `gives ${predict(miss.p) ?? "no answer"} for ${skill.show(miss.p)}, but you wrote ${miss.ans}` };
    const key = problems.map(predict).join();
    if (seen.has(key)) return { ...out, why: 'same as another suggestion' };
    seen.add(key);
    return { ...out, ok: true, why: `reproduces all ${wrong.length} wrong answers` };
  });
}

// What the student typed, as an exact answer string, or null if a box can't be read.
// A rounded decimal (2.33) is matched to the closest exact value a rule gives (7/3), within 0.5%.
export function readAnswer(skill, hyps, p, typed) {
  const vals = typed.map(parseNumber);
  if (vals.some((v) => v === null)) return null;
  const exact = vals.join('|');
  if (!skill.custom && !typed.some((t) => /\./.test(t))) return exact;
  const num = (x) => { const [n, d = 1] = x.split('/'); return n / d; };
  let best = exact, off = Infinity;
  for (const h of hyps) {
    const guess = h.predict(p);
    if (!guess) continue;
    const errs = guess.split('|').map((g, i) => Math.abs(num(g) - num(String(vals[i]))) / (Math.abs(num(g)) || 1));
    const worst = Math.max(...errs);
    if (worst <= 0.005 + 1e-9 && worst < off) { best = guess; off = worst; }
  }
  return best;
}
export const toParts = (ans) => ans.split('|').map((s) => new Q(...s.split('/')));
