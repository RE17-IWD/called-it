// A tiny expression language with exact fractions.
// Student rules, hand-written or AI-proposed, are DATA in this language. Nothing is ever eval()'d.
const g = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const LIMIT = 10n ** 30n;

export class Q {
  constructor(n, d = 1n) {
    n = BigInt(n); d = BigInt(d);
    if (d === 0n) throw new Error('divide by zero');
    if (d < 0n) { n = -n; d = -d; }
    const k = g(n, d) || 1n;
    this.n = n / k; this.d = d / k;
    if (this.n > LIMIT || this.n < -LIMIT || this.d > LIMIT) throw new Error('number too large');
  }
  add(o) { return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { return new Q(this.n * o.n, this.d * o.d); }
  div(o) { return new Q(this.n * o.d, this.d * o.n); }
  floor() { let q = this.n / this.d; if (this.n % this.d !== 0n && this.n < 0n) q -= 1n; return new Q(q); }
  cmp(o) { const x = this.n * o.d - o.n * this.d; return x < 0n ? -1 : x > 0n ? 1 : 0; }
  neg() { return new Q(-this.n, this.d); }
  isInt() { return this.d === 1n; }
  toString() { return this.d === 1n ? `${this.n}` : `${this.n}/${this.d}`; }
}
export const q = (n, d) => new Q(n, d);

// Read what a person typed: 5, -3, 2/5, 1.25, "1 1/2", "x = 4", "$96"
export function parseNumber(s) {
  s = String(s).trim().replace(/[−–]/g, '-').replace(/^[a-z]\s*=\s*/i, '').replace(/[$,%]/g, '').trim();
  let m;
  if ((m = s.match(/^(-?)(\d{1,12})\s+(\d{1,12})\s*\/\s*(\d{1,12})$/)) && +m[4]) {
    const v = q(m[2]).add(q(m[3], m[4])); return m[1] ? v.neg() : v;
  }
  if ((m = s.match(/^([+-]?\d{1,12})\s*\/\s*(-?\d{1,12})$/)) && +m[2]) return q(m[1].replace('+', ''), m[2]);
  if ((m = s.match(/^([+-]?)(\d{0,12})\.(\d{1,9})$/))) {
    const v = q(BigInt((m[2] || '0') + m[3]), 10n ** BigInt(m[3].length)); return m[1] === '-' ? v.neg() : v;
  }
  if ((m = s.match(/^([+-]?)\s*(\d{1,12})$/))) { const v = q(m[2]); return m[1] === '-' ? v.neg() : v; }
  return null;
}

// Grammar: ternary > and/or > comparison > sum > product > unary > power > atom
const FUNCS = { abs: 1, floor: 1, min: 2, max: 2, mod: 2, gcd: 2, lcm: 2 };
export function parse(src, vars) {
  if (typeof src !== 'string' || src.length > 300) throw new Error('rule is too long');
  const tok = src.match(/\d+(?:\.\d+)?|[a-z]+|<=|>=|==|!=|&&|\|\||[-+*/^()?:<>,]|\S/gi) || [];
  let i = 0;
  const peek = () => tok[i];
  const eat = (t) => { if (tok[i] !== t) throw new Error(`expected "${t}" but found "${tok[i] ?? 'end'}"`); i++; };
  function tern() {
    const c = logic();
    if (peek() !== '?') return c;
    i++; const a = tern(); eat(':'); const b = tern();
    return ['if', c, a, b];
  }
  function logic() { let a = cmp(); while (peek() === '&&' || peek() === '||') a = [tok[i++], a, cmp()]; return a; }
  function cmp() {
    const a = sum();
    return ['<', '>', '<=', '>=', '==', '!='].includes(peek()) ? [tok[i++], a, sum()] : a;
  }
  function sum() { let a = prod(); while (peek() === '+' || peek() === '-') a = [tok[i++], a, prod()]; return a; }
  function prod() { let a = unary(); while (peek() === '*' || peek() === '/') a = [tok[i++], a, unary()]; return a; }
  function unary() { if (peek() === '-') { i++; return ['neg', unary()]; } return pow(); }
  function pow() { const a = atom(); if (peek() === '^') { i++; return ['^', a, unary()]; } return a; }
  function atom() {
    const t = tok[i++];
    if (t === undefined) throw new Error('rule ends too early');
    if (/^\d/.test(t)) { const [w, f = ''] = t.split('.'); return ['num', q(BigInt(w + f), 10n ** BigInt(f.length))]; }
    if (t === '(') { const a = tern(); eat(')'); return a; }
    if (Object.hasOwn(FUNCS, t)) {
      eat('('); const args = [tern()];
      while (peek() === ',') { i++; args.push(tern()); }
      eat(')');
      if (args.length !== FUNCS[t]) throw new Error(`${t} takes ${FUNCS[t]} value(s)`);
      return [t, ...args];
    }
    if (vars.includes(t)) return ['var', t];
    throw new Error(`unknown symbol "${t}"`);
  }
  const ast = tern();
  if (i < tok.length) throw new Error(`unexpected "${tok[i]}"`);
  return ast;
}

export function run(ast, env) {
  const [op, ...r] = ast;
  if (op === 'num') return r[0];
  if (op === 'var') return env[r[0]];
  if (op === 'if') return run(r[0], env) ? run(r[1], env) : run(r[2], env);
  if (op === '&&' || op === '||') { const l = run(r[0], env) === true; return op === '&&' ? l && run(r[1], env) === true : l || run(r[1], env) === true; }
  const v = r.map((x) => run(x, env));
  if (v.some((x) => !(x instanceof Q))) throw new Error('a comparison was used as a number');
  const [a, b] = v;
  switch (op) {
    case '+': return a.add(b);
    case '-': return a.sub(b);
    case '*': return a.mul(b);
    case '/': return a.div(b);
    case 'neg': return a.neg();
    case '^': {
      if (!b.isInt() || b.n > 12n || b.n < -12n) throw new Error('bad exponent');
      let out = q(1); for (let k = 0n; k < (b.n < 0n ? -b.n : b.n); k++) out = out.mul(a);
      return b.n < 0n ? q(1).div(out) : out;
    }
    case '<': return a.cmp(b) < 0;
    case '>': return a.cmp(b) > 0;
    case '<=': return a.cmp(b) <= 0;
    case '>=': return a.cmp(b) >= 0;
    case '==': return a.cmp(b) === 0;
    case '!=': return a.cmp(b) !== 0;
    case 'abs': return a.n < 0n ? a.neg() : a;
    case 'floor': return a.floor();
    case 'min': return a.cmp(b) <= 0 ? a : b;
    case 'max': return a.cmp(b) >= 0 ? a : b;
    case 'mod': return a.sub(b.mul(a.div(b).floor()));
    case 'gcd': case 'lcm': {
      if (!a.isInt() || !b.isInt()) throw new Error(`${op} needs whole numbers`);
      const k = g(a.n, b.n); if (op === 'gcd') return q(k);
      return k === 0n ? q(0) : q(a.n * b.n / k);
    }
  }
  throw new Error('unknown operation');
}

// True/false conditions such as "a > b", used to keep generated questions sensible.
export function compileTest(expr, vars) {
  const ast = parse(expr, vars);
  return (p) => { try { return run(ast, Object.fromEntries(vars.map((v) => [v, q(p[v])]))) === true; } catch { return false; } };
}

// A rule is a list of expressions (one per answer part). Returns "2/5", "1|6|9", or null if it can't be run.
export function compile(exprs, vars) {
  const asts = exprs.map((e) => parse(e, vars));
  return (p) => {
    const env = Object.fromEntries(vars.map((v) => [v, q(p[v])]));
    try {
      const out = asts.map((a) => run(a, env));
      return out.every((x) => x instanceof Q) ? out.join('|') : null;
    } catch { return null; }
  };
}
