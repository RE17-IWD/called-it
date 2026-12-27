// Simulated students. Prints and saves the numbers quoted in the README.
import { writeFileSync } from 'node:fs';
import { SKILLS, pool, rng } from '../public/engine/skills.js';
import { hypotheses, posterior, nextQuestion, verdict, predictionQuestion } from '../public/engine/infer.js';

const N = Number(process.argv[2] || 40);
function session(s, student, r, smart) {
  const ps = pool(s, r), hyps = hypotheses(s), used = new Set(), obs = []; let post = posterior(hyps, obs), v = 'ask';
  while (v === 'ask') {
    const free = ps.filter((p) => !used.has(JSON.stringify(p)));
    const p = smart ? nextQuestion(post, ps, used).p : free[Math.floor(r() * free.length)];
    used.add(JSON.stringify(p)); obs.push({ p, ans: student(p) }); post = posterior(hyps, obs); v = verdict(s, post, obs);
  }
  return { v, top: post[0].h, n: obs.length, ps, used, hyps, obs };
}
// The app only names a rule after a sealed prediction comes true.
function sealed(s, o, student) {
  const p = predictionQuestion(s, o.top, o.hyps, o.ps, o.used);
  return !!p && o.top.predict(p) === student(p);
}
// A slip nudges one part of the answer by 1 or 2.
const slip = (ans, r) => { const a = ans.split('|'), i = Math.floor(r() * a.length), [n, d] = a[i].split('/'); a[i] = String(Number(n) + (r() < .5 ? -1 : 1) * (1 + Math.floor(r() * 2))) + (d ? '/' + d : ''); return a.join('|'); };
const out = { sessionsPerRule: N, rules: SKILLS.reduce((n, s) => n + s.bugs.length, 0), skills: SKILLS.length, rows: [] };
for (const rate of [0, 0.1, 0.2]) for (const smart of [true, false]) {
  let t = 0, right = 0, wrongRule = 0, qs = 0, hit = 0, seed = 1;
  for (const s of SKILLS) for (const b of s.bugs) for (let i = 0; i < N; i++) {
    const r = rng(seed++ * 7919), st = (p) => (r() < rate ? slip(b.predict(p), r) : b.predict(p));
    const o = session(s, st, r, smart); t++; qs += o.n;
    if (o.v !== 'locked') continue;
    if (o.top.id === b.id) right++; else wrongRule++;
    if (sealed(s, o, st)) hit++;
  }
  out.rows.push({ slipRate: rate, questions: smart ? 'chosen' : 'random', students: t, rightRule: right / t, wrongRule: wrongRule / t, avgQuestions: qs / t, nextAnswerCalled: hit / (right + wrongRule) });
}
const control = (name, make) => { let t = 0, blamed = 0, named = 0, seed = 1; for (const s of SKILLS) for (let i = 0; i < N * 5; i++) { const r = rng(seed++ * 104729); const st = make(s, r), o = session(s, st, r, true); t++; if (o.v === 'locked') { blamed++; if (sealed(s, o, st)) named++; } } return { name, students: t, suspected: blamed / t, namedAfterSeal: named / t }; };
out.controls = [
  control('knows it, slips 10% of the time', (s, r) => (p) => (r() < .1 ? slip(s.solve(p), r) : s.solve(p))),
  control('no rule: picks a different wrong rule every question', (s, r) => (p) => s.bugs[Math.floor(r() * s.bugs.length)].predict(p)),
  control('no rule: random slips every time', (s, r) => (p) => slip(s.solve(p), r)),
];
writeFileSync(new URL('../docs/experiment.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(`${out.rules} rules, ${out.skills} skills`); console.table(out.rows); console.table(out.controls);
