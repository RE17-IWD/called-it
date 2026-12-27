import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, compile } from '../public/engine/dsl.js';
import { SKILLS, skillById, pool, rng } from '../public/engine/skills.js';
import { hypotheses, posterior, nextQuestion, verdict, checkProposals, predictionQuestion, infoGain } from '../public/engine/infer.js';
import { q } from '../public/engine/dsl.js';

test('reads typed numbers', () => {
  for (const [s, want] of [['2/5', '2/5'], ['4/10', '2/5'], ['-3', '-3'], ['−3', '-3'], ['1 1/2', '3/2'], ['-1 1/2', '-3/2'], ['0.4', '2/5'], ['.5', '1/2'], ['x = 4', '4'], ['$96', '96'], ['3/-4', '-3/4'], ['-0.5', '-1/2']])
    assert.equal(String(parseNumber(s)), want, s);
  for (const s of ['', 'abc', '1/0', '2//3', '1 2', 'alert(1)']) assert.equal(parseNumber(s), null, s);
});

test('rules are parsed, never executed as code', () => {
  for (const bad of ['process.exit()', 'a;b', 'constructor', 'a["x"]', '(a', 'a b', 'min(a)', '__proto__', 'tostring(a)']) assert.throws(() => compile([bad], ['a', 'b']), undefined, bad);
  assert.equal(compile(['a/(b-b)'], ['a', 'b'])({ a: 1, b: 2 }), null);
  assert.equal(compile(['-a^2'], ['a'])({ a: 3 }), '-9');
  assert.equal(compile(['a<b ? 1 : 2'], ['a', 'b'])({ a: 3, b: 4 }), '1');
  assert.equal(compile(['9^9^9'], ['a'])({ a: 1 }), null);
});

test('correct answers agree with plain arithmetic', () => {
  const f = { fractions: (p) => p.a / p.b + p.c / p.d, negatives: (p) => p.a - p.b, subtraction: (p) => p.a - p.b, equations: (p) => (p.d - p.b) / (p.a - p.c), exponents: (p) => p.a ** -p.n, percents: (p) => p.a * (1 + p.u / 100) * (1 - p.v / 100) };
  const num = (s) => { const [n, d = 1] = s.split('/'); return n / d; };
  for (const [id, fn] of Object.entries(f)) { const s = skillById(id); for (const p of pool(s, rng(1))) assert.ok(Math.abs(num(s.solve(p)) - fn(p)) < 1e-9, `${id} ${s.show(p)}`); }
  for (const id of ['brackets', 'squares']) { const s = skillById(id); for (const p of pool(s, rng(1))) for (const x of [-2, 0, 3]) {
    const v = s.solve(p).split('|').map(num); const got = v.reduce((acc, c) => acc * x + c, 0);
    assert.equal(got, id === 'brackets' ? p.a - p.b * (x - p.c) : (p.p * x + p.a) ** 2); } }
});

test('every wrong rule is wrong somewhere, and no two are the same', () => {
  for (const s of SKILLS) { const ps = pool(s, rng(2), 200); const keys = [s.solve, ...s.bugs.map((b) => b.predict)].map((f) => ps.map(f).join()); assert.equal(new Set(keys).size, keys.length, s.id); }
});

test('a perfectly consistent student is always identified', () => {
  for (const s of SKILLS) for (const bug of s.bugs) for (let seed = 0; seed < 5; seed++) {
    const ps = pool(s, rng(seed + 10)), hyps = hypotheses(s), obs = [], used = new Set(); let v = 'ask', post = posterior(hyps, obs);
    while (v === 'ask') { const { p } = nextQuestion(post, ps, used); used.add(JSON.stringify(p)); obs.push({ p, ans: bug.predict(p) }); post = posterior(hyps, obs); v = verdict(s, post, obs); }
    assert.equal(v, 'locked', `${s.id}/${bug.id}`); assert.equal(post[0].h.id, bug.id);
    const next = predictionQuestion(s, post[0].h, hyps, ps, used); assert.ok(next); assert.notEqual(bug.predict(next), s.solve(next));
  }
});

test('information gain is never negative', () => {
  for (const s of SKILLS) { const post = posterior(hypotheses(s), []); for (const p of pool(s, rng(3))) assert.ok(infoGain(post, p) > -1e-9); }
});

test('the self-check shown to students is computed from their own answer', () => {
  for (const s of SKILLS) for (const b of s.bugs) for (const p of pool(s, rng(4))) { const a = b.predict(p); if (a === null || a === s.solve(p)) continue;
    const text = s.clash(p, a.split('|').map((x) => q(...x.split('/')))); assert.ok(text.length > 20, `${s.id}/${b.id} ${s.show(p)}`); assert.ok(!/NaN|undefined|null/.test(text), text); }
});

test('AI proposals are rejected unless they reproduce the wrong answers', () => {
  const s = skillById('fractions'), ps = pool(s, rng(5)), t = compile(['(a+c)/(b+d)'], s.vars);
  const obs = ps.slice(0, 3).map((p) => ({ p, ans: t(p) }));
  const r = checkProposals(s, [{ rule: ['(a+c)/(b+d)'] }, { rule: ['(c+a)/(d+b)'] }, { rule: ['a*c'] }, { rule: ['import x'] }, { rule: 'a' }, null], obs, ps);
  assert.deepEqual(r.map((x) => x.ok), [true, false, false, false, false, false]);
});

import { buildSkill } from '../public/engine/topic.js';
import { readFileSync } from 'node:fs';
import { readAnswer } from '../public/engine/infer.js';
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/topic.json', import.meta.url))).data;

test('an AI-written topic: duplicates dropped, broken ones refused', () => {
  const s = buildSkill(fixture());
  assert.equal(s.bugs.length, 4); assert.match(s.dropped[0].why, /same answers/);
  assert.equal(s.solve({ u: 5, a: 4, t: 3 }), '33');
  assert.equal(buildSkill({ ...fixture(), correct: ['{u}*{t} + {a}*{t}^2/2'] }).solve({ u: 5, a: 4, t: 3 }), '33');
  for (const bad of [null, {}, { ...fixture(), correct: ['alert(1)'] }, { ...fixture(), template: 'no values' }, { ...fixture(), bugs: [] }, { ...fixture(), where: ['u > 999'] }]) assert.throws(() => buildSkill(bad));
});

test('two pasted mistakes are enough to name the rule', () => {
  const s = buildSkill(fixture()), hyps = hypotheses(s);
  const obs = [{ p: { u: 0, a: 10, t: 3 }, ans: '90' }, { p: { u: 4, a: 10, t: 2 }, ans: '48' }];
  const post = posterior(hyps, obs);
  assert.equal(verdict(s, post, obs), 'locked'); assert.equal(post[0].h.name, 'Forgets the half');
});

test('rounded decimals match the exact value', () => {
  const s = skillById('equations'), p = { a: 6, b: 2, c: 3, d: 11 };
  assert.equal(readAnswer(s, hypotheses(s), p, ['1.44']), '13/9'); // adds-both on this problem
  assert.equal(readAnswer(s, hypotheses(s), p, ['nope']), null);
});

test('names like v0 and T are turned into single letters', () => {
  const f = fixture(), swap = (x) => JSON.parse(JSON.stringify(x).replace(/\{u\}/g, '{v0}').replace(/\{t\}/g, '{T}').replace(/=u\*t/g, '=v0*T').replace(/=a\*t/g, '=a*T').replace(/"u\*t/g, '"v0*T').replace(/"\(u\+a\*t\)\*t/g, '"(v0+a*T)*T').replace(/a\*t/g, 'a*T').replace(/"u != a/g, '"v0 != a').replace(/"u":/g, '"v0":').replace(/"t":/g, '"T":'));
  const a = buildSkill(f), b = buildSkill(swap(f));
  assert.deepEqual(b.vars, ['v', 'a', 't']); assert.equal(b.bugs.length, a.bugs.length); assert.equal(b.solve({ v: 5, a: 4, t: 3 }), '33');
  assert.deepEqual(b.mine[0].p, { v: 5, a: 4, t: 3 }); assert.match(b.clash({ v: 5, a: 4, t: 3 }, ['9']), /5 × 3 = 15/);
});
