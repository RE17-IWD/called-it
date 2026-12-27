import { q, compile } from './dsl.js';

const pick = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const neg = (n) => (n < 0 ? `(−${-n})` : `${n}`);
const lead = (n) => (n < 0 ? `−${-n}` : `${n}`);
const pm = (n) => (n < 0 ? `− ${-n}` : `+ ${n}`);
const pretty = (s) => String(s).replace(/-/g, '−');
const D = (v, k) => (k === 100 ? `floor(${v}/100)` : k === 10 ? `mod(floor(${v}/10),10)` : `mod(${v},10)`);

// say: what the student is doing. fix: what to do instead.
// clash(p, parts): a check the student can do alone that shows the answer can't be right.
const RAW = [
  {
    id: 'fractions', name: 'Adding fractions', grade: 'Grade 5', vars: ['a', 'b', 'c', 'd'],
    legend: 'a/b + c/d', correct: ['a/b + c/d'], parts: [''],
    show: (p) => `${p.a}/${p.b} + ${p.c}/${p.d}`,
    make: (r) => { const b = pick(r, 2, 9), d = pick(r, 2, 9); return { a: pick(r, 1, b - 1), b, c: pick(r, 1, d - 1), d }; },
    ok: (p) => p.b !== p.d,
    bugs: [
      { id: 'tops-bottoms', name: 'Adds across', rule: ['(a+c)/(b+d)'], say: 'You add the top numbers, then add the bottom numbers.', fix: 'The bottom number says what size the pieces are. Cut both fractions into same-size pieces first, then add only the tops.' },
      { id: 'no-rescale', name: 'Changes the bottom only', rule: ['(a+c)/lcm(b,d)'], say: 'You find a common bottom number, but leave the tops as they were.', fix: 'When the bottom gets multiplied, the top has to be multiplied by the same number, or the fraction changes size.' },
      { id: 'multiply-bottoms', name: 'Multiplies the bottoms', rule: ['(a+c)/(b*d)'], say: 'You multiply the bottom numbers together and just add the tops.', fix: 'Multiplying the bottoms is a fine common denominator, but each top must be scaled to match it.' },
      { id: 'bigger-bottom', name: 'Keeps the bigger bottom', rule: ['(a+c)/max(b,d)'], say: 'You add the tops and keep whichever bottom number is bigger.', fix: 'Fractions with different bottoms count different-size pieces. Rewrite both with the same bottom before adding.' },
      { id: 'multiplies', name: 'Multiplies instead', rule: ['a*c/(b*d)'], say: 'You multiply the fractions instead of adding them.', fix: 'Top times top over bottom times bottom is the rule for ×. For +, find a common bottom first.' },
      { id: 'cross-then-add', name: 'Cross-multiplies, then adds bottoms', rule: ['(a*d+b*c)/(b+d)'], say: 'You cross-multiply correctly for the top, but add the bottoms.', fix: 'Cross-multiplying gives pieces of size 1 over (b × d). The bottom should be the product, not the sum.' },
    ],
    clash: (p, [v]) => { const big = q(p.a, p.b).cmp(q(p.c, p.d)) > 0 ? q(p.a, p.b) : q(p.c, p.d);
      return v.cmp(big) <= 0 ? `You started with ${big} and added something to it. The total can't be ${v}, which is not even bigger than ${big}.`
        : `Check with decimals: ${dec(q(p.a, p.b))} + ${dec(q(p.c, p.d))} is about ${dec(q(p.a, p.b).add(q(p.c, p.d)))}, but ${v} is about ${dec(v)}.`; },
  },
  {
    id: 'negatives', name: 'Subtracting negatives', grade: 'Grade 7', vars: ['a', 'b'],
    legend: 'a − b, where a or b may be negative', correct: ['a - b'], parts: [''],
    show: (p) => `${lead(p.a)} − ${neg(p.b)}`,
    make: (r) => ({ a: pick(r, -12, 12), b: pick(r, -12, 12) }),
    ok: (p) => p.a && p.b && (p.a < 0 || p.b < 0) && Math.abs(p.a) !== Math.abs(p.b),
    bugs: [
      { id: 'ignores-second-sign', name: 'Drops the second minus', rule: ['a - abs(b)'], say: 'You ignore the minus sign on the second number and just subtract it.', fix: 'Taking away a debt makes you richer. Subtracting a negative is the same as adding.' },
      { id: 'all-positive', name: 'Minuses always cancel', rule: ['abs(a) + abs(b)'], say: 'You treat any two minus signs as a plus, so everything turns positive.', fix: 'Only two minuses right next to each other, like − (−5), turn into a plus. The first number keeps its own sign.' },
      { id: 'all-negative', name: 'Adds, then sticks a minus on', rule: ['-(abs(a) + abs(b))'], say: 'You add the sizes and put a minus sign in front.', fix: 'Start at the first number on a number line and ask which way you move. The sign comes from where you land.' },
      { id: 'difference-of-sizes', name: 'Big minus small', rule: ['abs(abs(a) - abs(b))'], say: 'You drop all the signs and subtract the smaller number from the bigger one.', fix: 'Signs are part of the numbers. Start at the first number on a number line, then move.' },
      { id: 'flips-order', name: 'Subtracts backwards', rule: ['b - a'], say: 'You subtract the first number from the second.', fix: 'a − b starts at a. Swapping the order flips the sign of the answer.' },
    ],
    clash: (p, [v]) => `Work backwards: your answer plus ${neg(p.b)} should get back to ${lead(p.a)}. But ${pretty(v)} + ${neg(p.b)} = ${pretty(v.add(q(p.b)))}.`,
  },
  {
    id: 'subtraction', name: 'Three-digit subtraction', grade: 'Grade 3', vars: ['a', 'b'],
    legend: 'a − b, two three-digit whole numbers with a > b', correct: ['a - b'], parts: [''],
    show: (p) => `${p.a} − ${p.b}`,
    make: (r) => ({ a: pick(r, 300, 999), b: pick(r, 101, 899) }),
    ok: (p) => p.a - p.b > 40 && (p.a % 10 < p.b % 10 || Math.floor(p.a / 10) % 10 < Math.floor(p.b / 10) % 10),
    bugs: [
      { id: 'smaller-from-larger', name: 'Small from big, every column', rule: [`100*abs(${D('a', 100)}-${D('b', 100)}) + 10*abs(${D('a', 10)}-${D('b', 10)}) + abs(${D('a', 1)}-${D('b', 1)})`], say: 'In each column you take the smaller digit from the bigger one, even when the bigger one is on the bottom.', fix: 'The top number is what you have. If a top digit is too small, trade one from the next column for ten.' },
      { id: 'borrow-no-pay', name: 'Borrows without paying back', rule: [`100*(${D('a', 100)}-${D('b', 100)}) + 10*mod(${D('a', 10)}-${D('b', 10)},10) + mod(${D('a', 1)}-${D('b', 1)},10)`], say: 'You borrow ten when you need it, but never take one away from the next column.', fix: 'Borrowing is a trade. The ten came from the next column, so that column goes down by one.' },
      { id: 'zero-if-stuck', name: 'Writes 0 when stuck', rule: [`100*(${D('a', 100)}-${D('b', 100)}) + 10*max(0,${D('a', 10)}-${D('b', 10)}) + max(0,${D('a', 1)}-${D('b', 1)})`], say: 'When the top digit is too small, you write 0.', fix: 'You can still subtract there. Trade one from the next column for ten.' },
      { id: 'adds', name: 'Adds instead', rule: ['a + b'], say: 'You add the numbers instead of subtracting.', fix: 'The − sign means take away, so the answer has to be smaller than the first number.' },
    ],
    clash: (p, [v]) => `Check by adding back: ${pretty(v)} + ${p.b} = ${pretty(v.add(q(p.b)))}, but you started with ${p.a}.`,
  },
  {
    id: 'brackets', name: 'Subtracting a bracket', grade: 'Algebra 1', vars: ['a', 'b', 'c'],
    legend: 'a − b(x − c), simplified to [first]x + [second]', correct: ['-b', 'a + b*c'], parts: ['x', ''],
    show: (p) => `${p.a} − ${p.b}(x − ${p.c})`,
    make: (r) => ({ a: pick(r, 2, 12), b: pick(r, 2, 6), c: pick(r, 2, 7) }),
    ok: (p) => p.a !== p.b,
    bugs: [
      { id: 'sign-first-only', name: 'Minus reaches only the first term', rule: ['-b', 'a - b*c'], say: 'You multiply everything in the bracket, but the minus only changes the first term.', fix: 'You are taking away the whole bracket, including its − part. Taking away a negative adds.' },
      { id: 'multiply-first-only', name: 'Multiplies only the first term', rule: ['-b', 'a - c'], say: 'You multiply the x, but bring the second number down unchanged.', fix: 'The number outside multiplies everything inside the bracket.' },
      { id: 'multiply-first-only-flip', name: 'Flips the sign, skips the multiply', rule: ['-b', 'a + c'], say: 'You get the sign right on the second term, but forget to multiply it.', fix: 'The number outside multiplies everything inside the bracket.' },
      { id: 'left-to-right', name: 'Subtracts before multiplying', rule: ['a - b', '-(a-b)*c'], say: 'You subtract the two front numbers first, then multiply the bracket by that.', fix: 'Multiplication comes before subtraction, so the bracket belongs to the number touching it.' },
      { id: 'loses-minus', name: 'Loses the minus', rule: ['b', 'a - b*c'], say: 'You multiply the bracket out as if there were a plus in front.', fix: 'Treat the outside number as negative and multiply both terms by it.' },
    ],
    clash: (p, [m, k]) => { const x = m.mul(q(p.c)).add(k).cmp(q(p.a)) ? p.c : 0;
      const t = q(p.a).sub(q(p.b).mul(q(x - p.c))); return `Try x = ${x}. The question gives ${p.a} − ${p.b} × ${neg(x - p.c)} = ${pretty(t)}. Your answer gives ${pretty(m.mul(q(x)).add(k))}.`; },
  },
  {
    id: 'equations', name: 'Solving equations', grade: 'Algebra 1', vars: ['a', 'b', 'c', 'd'],
    legend: 'ax + b = cx + d, solve for x', correct: ['(d-b)/(a-c)'], parts: [''], prefix: 'x =',
    show: (p) => `${p.a}x ${pm(p.b)} = ${p.c}x ${pm(p.d)}`,
    make: (r) => ({ a: pick(r, 3, 9), b: pick(r, -9, 9), c: pick(r, 2, 8), d: pick(r, -12, 15) }),
    ok: (p) => p.a > p.c && p.b && p.d && p.b !== p.d && p.b !== -p.d && (p.d - p.b) % (p.a - p.c) === 0,
    bugs: [
      { id: 'adds-x', name: 'Moves x without flipping it', rule: ['(d-b)/(a+c)'], say: 'You move the x term across the equals sign without changing its sign.', fix: 'Moving a term really means subtracting it from both sides, so its sign flips.' },
      { id: 'adds-number', name: 'Moves the number without flipping it', rule: ['(d+b)/(a-c)'], say: 'You move the plain number across the equals sign without changing its sign.', fix: 'Moving a number really means subtracting it from both sides, so its sign flips.' },
      { id: 'adds-both', name: 'Never flips signs', rule: ['(d+b)/(a+c)'], say: 'You move both terms across the equals sign and keep their signs.', fix: 'Do the same thing to both sides. Subtract the term you want gone from each side.' },
      { id: 'subtracts-last', name: 'Subtracts instead of dividing', rule: ['(d-b)-(a-c)'], say: 'You collect terms correctly, then subtract the number in front of x instead of dividing.', fix: '3x means 3 times x. To undo times, divide.' },
      { id: 'upside-down', name: 'Divides upside down', rule: ['(a-c)/(d-b)'], say: 'You collect terms correctly, then divide the wrong way round.', fix: 'To undo 3x = 12, divide 12 by the number touching x.' },
    ],
    clash: (p, [x]) => `Put x = ${pretty(x)} back in. The left side is ${pretty(q(p.a).mul(x).add(q(p.b)))} and the right side is ${pretty(q(p.c).mul(x).add(q(p.d)))}. They should be equal.`,
  },
  {
    id: 'squares', name: 'Squaring a bracket', grade: 'Algebra 1–2', vars: ['p', 'a'],
    legend: '(px + a)², expanded to [first]x² + [second]x + [third]', correct: ['p^2', '2*p*a', 'a^2'], parts: ['x²', 'x', ''],
    show: (v) => `(${v.p === 1 ? '' : v.p}x ${pm(v.a)})²`,
    make: (r) => ({ p: pick(r, 1, 5), a: pick(r, -7, 7) }),
    ok: (v) => Math.abs(v.a) > 1 && v.p !== Math.abs(v.a),
    bugs: [
      { id: 'no-middle', name: 'Squares each piece', rule: ['p^2', '0', 'a^2'], say: 'You square the first term, square the last term, and stop.', fix: 'Squaring means the bracket times itself. Four products come out, and the two middle ones are easy to miss.' },
      { id: 'half-middle', name: 'Only one middle term', rule: ['p^2', 'p*a', 'a^2'], say: 'You include a middle term, but only count it once.', fix: 'First × last happens twice, once in each order, so the middle term is doubled.' },
      { id: 'forgets-front', name: 'Forgets to square the front number', rule: ['p', '2*p*a', 'a^2'], say: 'You square the x but not the number in front of it.', fix: '(3x)² means 3x times 3x, which is 9x².' },
      { id: 'doubles', name: 'Doubles instead of squaring', rule: ['2*p', '0', '2*a'], say: 'You multiply each piece by 2 instead of squaring.', fix: 'Squared means times itself, not times 2.' },
      { id: 'keeps-minus', name: 'Keeps the minus at the end', rule: ['p^2', '2*p*a', 'a < 0 ? -a^2 : a^2'], say: 'You expand well, but leave the last term negative when the bracket has a minus.', fix: 'A negative times a negative is positive, so the last term is always positive.' },
    ],
    clash: (v, [A, B, C]) => { for (const x of [1, 2, -1]) { const t = q(v.p * x + v.a).mul(q(v.p * x + v.a)), y = A.mul(q(x * x)).add(B.mul(q(x))).add(C);
      if (t.cmp(y)) return `Try x = ${x}. The bracket is ${pretty(v.p * x + v.a)}, and squared that's ${t}. Your answer gives ${pretty(y)}.`; } return ''; },
  },
  {
    id: 'exponents', name: 'Negative exponents', grade: 'Grade 8', vars: ['a', 'n'],
    legend: 'a to the power −n, where n is positive', correct: ['1/a^n'], parts: [''],
    show: (p) => `${p.a}^−${p.n}`,
    make: (r) => ({ a: pick(r, 2, 9), n: pick(r, 1, 4) }),
    ok: (p) => p.a ** p.n <= 1000 && !(p.a === 2 && p.n === 2),
    bugs: [
      { id: 'negative-power', name: 'Makes the answer negative', rule: ['-(a^n)'], say: 'You work out the power normally, then make it negative.', fix: 'A negative exponent says divide, not go below zero. Each step down divides by the base again.' },
      { id: 'times-exponent', name: 'Multiplies base and exponent', rule: ['-a*n'], say: 'You multiply the base by the exponent.', fix: 'An exponent counts how many times to multiply or divide by the base.' },
      { id: 'one-over-product', name: 'Flips, but multiplies', rule: ['1/(a*n)'], say: 'You flip it to 1 over something, but multiply base × exponent underneath.', fix: 'The flip is right. Underneath, use the base times itself, not base × exponent.' },
      { id: 'ignores-minus', name: 'Ignores the minus', rule: ['a^n'], say: 'You treat the negative exponent as if it were positive.', fix: 'The minus means 1 over that power.' },
      { id: 'negative-fraction', name: 'Flips and goes negative', rule: ['-1/a^n'], say: 'You flip it correctly, but also make it negative.', fix: 'The minus sign is used up by the flip. The answer stays positive.' },
    ],
    clash: (p) => { const c = [2, 1, 0].map((k) => `${p.a}^${k} = ${p.a ** k}`).join(', '); return `Follow the pattern: ${c}. Each step divides by ${p.a}, so ${p.a}^−1 = 1/${p.a}. Keep dividing until you reach ${p.a}^−${p.n}.`; },
  },
  {
    id: 'percents', name: 'Percent up, then down', grade: 'Grade 7', vars: ['a', 'u', 'v'],
    legend: 'A price of a dollars rises u%, then the new price falls v%. Final price?', correct: ['a*(100+u)/100*(100-v)/100'], parts: [''], prefix: '$',
    show: (p) => `$${p.a} goes up ${p.u}%, then down ${p.v}%`,
    make: (r) => ({ a: pick(r, 1, 6) * 100, u: pick(r, 1, 6) * 10, v: pick(r, 1, 6) * 10 }),
    ok: () => true,
    bugs: [
      { id: 'net-percent', name: 'Cancels the percents', rule: ['a*(100+u-v)/100'], say: 'You combine the two percents into one and apply it to the starting price.', fix: 'The second percent is taken from the new price, not the old one, so they never simply cancel.' },
      { id: 'percent-as-dollars', name: 'Treats percents as dollars', rule: ['a+u-v'], say: 'You add and subtract the percents as if they were dollars.', fix: '20% of $300 is $60, not $20. Turn each percent into dollars first.' },
      { id: 'adds-both-up', name: 'Raises it twice', rule: ['a*(100+u)/100*(100+v)/100'], say: 'You raise the price both times.', fix: 'Down 20% means you pay 80% of the price, so multiply by 0.80.' },
      { id: 'only-the-part', name: 'Gives the part, not what is left', rule: ['a*(100+u)/100*v/100'], say: 'You find the size of the last drop, but give that as the final price.', fix: 'That is how much comes off. Subtract it from the raised price.' },
      { id: 'skips-first', name: 'Skips the first change', rule: ['a*(100-v)/100'], say: 'You apply only the second percent, to the starting price.', fix: 'Do it in order. Find the raised price first, then take the second percent from that.' },
    ],
    clash: (p, [v]) => `Do it in two steps: $${p.a} up ${p.u}% is $${q(p.a * (100 + p.u), 100)}. Now take ${p.v}% off that new price. Your $${pretty(dec(v))} doesn't match.`,
  },
];

export function dec(v) { return String(Math.round(Number(v.n) / Number(v.d) * 100) / 100).replace('-', '−'); }
export const mathText = pretty;

export const SKILLS = RAW.map((s) => ({
  ...s,
  solve: compile(s.correct, s.vars),
  bugs: s.bugs.map((b) => ({ ...b, source: 'library', predict: compile(b.rule, s.vars) })),
}));
export const skillById = (id) => SKILLS.find((s) => s.id === id);

// Small seeded generator, so tests and the experiment repeat exactly.
export function rng(seed) {
  let t = seed >>> 0;
  return () => { t = (t + 0x6D2B79F5) | 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
export function pool(skill, r, size = 60) {
  const seen = new Map();
  for (let i = 0; i < 4000 && seen.size < size; i++) { const p = skill.make(r); if (skill.ok(p)) seen.set(JSON.stringify(p), p); }
  return [...seen.values()];
}
