// Turns AI-written topic data into a working skill, and refuses anything that doesn't hold up.
import { compile, compileTest } from './dsl.js';
import { mathText, pool, rng, SKILLS } from './skills.js';

// Models sometimes write {a}*{b} inside a rule. Braces mean nothing there, so drop them.
const bare = (xs) => (Array.isArray(xs) ? xs : [xs]).map((x) => (typeof x === 'string' ? x.replace(/[{}]/g, '') : x));
// Conditions arrive in several dialects: "a = 2 or b ≥ 3", "a > b and b > 1".
const cond = (w) => String(w).replace(/[{}]/g, '').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠/g, '!=').replace(/\band\b/gi, '&&').replace(/\bor\b/gi, '||').replace(/%/g, ' mod ').replace(/([a-z\d)]+)\s+mod\s+([a-z\d(]+)/g, 'mod($1,$2)').replace(/(^|[^<>=!])=(?!=)/g, '$1==').replace(/===/g, '==');
const VAR = /^[a-z]$/;
const text = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const nice = (s) => {
  const [n, d = '1'] = String(s).split('/'), v = Number(n) / Number(d);
  if (d === '1') return mathText(n);
  const short = Number(v.toFixed(3));
  if (Math.abs(short - v) < 1e-12) return mathText(short);            // 3/8 -> 0.375
  return mathText(Math.abs(n) < 100 && d < 100 ? s : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(3));
};

// "{a}" becomes the number, "{=a*b}" becomes a computed value.
function filler(tpl, vars) {
  const parts = tpl.split(/(\{=?[^{}]*\})/).map((s) => {
    if (!/^\{.*\}$/.test(s)) { if (/[{}]/.test(s)) throw new Error('broken braces in text'); return () => s; }
    if (s[1] === '=' || !VAR.test(s.slice(1, -1).trim())) { const f = compile([s.slice(s[1] === '=' ? 2 : 1, -1)], vars); return (p) => { const v = f(p); return v === null ? '?' : nice(v); }; }
    const v = s.slice(1, -1).trim(); if (!vars.includes(v)) throw new Error(`text uses unknown value "${v}"`);
    return (p) => mathText(p[v]);
  });
  return (p) => parts.map((f) => f(p)).join('');
}

// Models like names such as v0, t1 or T. Give every such value its own small letter, everywhere it is used.
const FUNCS = new Set(['abs', 'floor', 'min', 'max', 'mod', 'gcd', 'lcm', 'and', 'or']);
function shortNames(d) {
  const names = Object.keys(d?.ranges ?? {});
  if (!names.length || names.length > 6 || names.every((n) => VAR.test(n)) || !names.every((n) => /^[A-Za-z][A-Za-z0-9_]*$/.test(n) && !FUNCS.has(n))) return d;
  const used = new Set(names.filter((n) => VAR.test(n))), map = {};
  for (const n of names) {
    if (VAR.test(n)) { map[n] = n; continue; }
    const pick = [n[0].toLowerCase(), ...'abcdefghijklmnopqrstuvwxyz'].find((c) => !used.has(c));
    used.add(pick); map[n] = pick;
  }
  const expr = (x) => (typeof x === 'string' ? x.replace(/[A-Za-z][A-Za-z0-9_]*/g, (w) => (Object.hasOwn(map, w) ? map[w] : w)) : x);
  const words = (x) => (typeof x === 'string' ? x.replace(/\{[^{}]*\}/g, expr) : x);
  const each = (x, f) => (Array.isArray(x) ? x.map(f) : f(x));
  const keys = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [Object.hasOwn(map, k) ? map[k] : k, v]));
  return { ...d, ranges: keys(d.ranges), template: words(d.template), how: each(d.how, words), where: each(d.where, expr), correct: each(d.correct, expr),
    bugs: Array.isArray(d.bugs) ? d.bugs.map((b) => ({ ...b, rule: each(b?.rule, expr) })) : d.bugs,
    mine: Array.isArray(d.mine) ? d.mine.map((m) => ({ ...m, p: keys(m?.p) })) : d.mine };
}

// Data in, runnable skill out. Throws if the question itself is broken; drops wrong rules that don't work.
export function buildSkill(raw0) {
  const input = shortNames(raw0);
  const d = { ...input, correct: bare(input?.correct ?? []), where: (Array.isArray(input?.where) ? input.where : []).map(cond) };
  const vars = Object.keys(d?.ranges ?? {});
  if (vars.length < 1 || vars.length > 6 || !vars.every((v) => VAR.test(v))) throw new Error('needs 1 to 6 single-letter values');
  const ranges = {};
  for (const v of vars) {
    const [lo, hi, step = 1] = (d.ranges[v] ?? []).map(Number);
    if (![lo, hi, step].every(Number.isSafeInteger) || step < 1 || hi < lo || Math.abs(lo) > 1e6 || Math.abs(hi) > 1e6) throw new Error(`bad range for ${v}`);
    ranges[v] = [lo, hi, step];
  }
  const template = text(d.template, 400);
  if (!vars.every((v) => template.includes(`{${v}}`))) throw new Error('the question must show every value');
  const show = filler(template, vars);
  if (!Array.isArray(d.correct) || d.correct.length !== 1) throw new Error('needs exactly one answer');
  const solve = compile(d.correct, vars);
  const where = (Array.isArray(d.where) ? d.where : []).slice(0, 6);
  const tests = where.map((w) => compileTest(w, vars));
  const how = (Array.isArray(d.how) ? d.how : []).slice(0, 4).map((h) => text(h, 240));
  const steps = how.flatMap((h) => { try { return [filler(h, vars)]; } catch { return []; } }); // a broken sentence is left out, never shown
  const skill = {
    id: 'topic', custom: true, name: text(d.name, 60) || 'Your topic', grade: text(d.grade, 40), vars, legend: template,
    correct: d.correct, parts: [''], unit: text(d.unit, 16), prefix: '', show, solve,
    make: (r) => Object.fromEntries(vars.map((v) => { const [lo, hi, st] = ranges[v]; return [v, lo + st * Math.floor(r() * (Math.floor((hi - lo) / st) + 1))]; })),
    ok: (p) => solve(p) !== null && tests.every((t) => t(p)),
    clash: (p, [v]) => `${steps.length ? steps.map((s) => s(p)).join(' ') + ' ' : ''}That gives ${nice(solve(p))}, not ${nice(String(v))}.`,
  };
  const ps = pool(skill, rng(7), 40);
  if (ps.length < 8) throw new Error('not enough different questions fit these ranges');
  const seen = new Map([[ps.map(solve).join(), 'the correct method']]);
  const dropped = [], bugs = [], raw = [];
  for (const b of (Array.isArray(d.bugs) ? d.bugs : []).slice(0, 10)) {
    const name = text(b?.name, 60) || 'Unnamed rule';
    let predict;
    let rule = [];
    try { rule = bare(b?.rule ?? []); if (rule.length !== 1) throw new Error('needs exactly one expression'); predict = compile(rule, vars); } catch (e) { dropped.push({ name, why: `not a valid rule: ${e.message}` }); continue; }
    const out = ps.map(predict);
    if (out.filter((x) => x === null).length > ps.length / 4) { dropped.push({ name, why: 'often gives no answer' }); continue; }
    const key = out.join();
    if (seen.has(key)) { dropped.push({ name, why: `gives the same answers as ${seen.get(key)}` }); continue; }
    if (out.filter((x, i) => x !== solve(ps[i])).length < ps.length / 2) { dropped.push({ name, why: 'usually gives the right answer' }); continue; }
    seen.set(key, `"${name}"`);
    const clean = { id: `t${bugs.length}`, name, say: text(b.say, 240), fix: text(b.fix, 280), rule };
    raw.push(clean); bugs.push({ ...clean, source: 'ai', predict });
  }
  if (bugs.length < 3) throw new Error(`only ${bugs.length} usable wrong rules`);
  // Mistakes the student pasted in, read by the AI into values. The UI shows them back for confirmation.
  const mine = (Array.isArray(d.mine) ? d.mine : []).slice(0, 6).filter((m) => m && m.p && vars.every((v) => Number.isSafeInteger(m.p[v]) && Math.abs(m.p[v]) <= 1e6) && ['string', 'number'].includes(typeof m.answer) && solve(m.p) !== null)
    .map((m) => ({ p: Object.fromEntries(vars.map((v) => [v, m.p[v]])), answer: String(m.answer).slice(0, 20) }));
  const data = { name: skill.name, grade: skill.grade, unit: skill.unit, template, ranges, where, correct: d.correct, how, bugs: raw, mine };
  return { ...skill, bugs, mine, dropped, data };
}
export { SKILLS };
