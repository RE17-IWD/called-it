import { hypotheses, posterior, nextQuestion, verdict, predictionQuestion, readAnswer, toParts } from './engine/infer.js';
import { SKILLS, pool, rng } from './engine/skills.js';
import { buildSkill, nice } from './engine/topic.js';
import { compile, parseNumber } from './engine/dsl.js';

const main = document.getElementById('main');
const where = document.getElementById('where');
const live = document.getElementById('live');
const restart = document.getElementById('restart');
const TASKS = { fractions: 'Add', negatives: 'Work out', subtraction: 'Work out', brackets: 'Simplify', equations: 'Solve for x', squares: 'Expand', exponents: 'Write as a whole number or a fraction', percents: 'What is the final price?' };
const HINT = 'Type a number, like 3, 2/5 or -4';
const AI_DOWN = 'The AI is not answering right now. Try again, or pick a topic from the list.';

let S = null;     // the current run on one topic
let screen = 0;   // bumps on every screen change, so late replies are ignored
const draft = { topic: '', mistakes: '' };

// ---------- DOM helpers. Text only ever goes in as text nodes. ----------
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return node;
}
// "1/2" becomes a stacked fraction and "3^−2" a superscript.
function math(str) {
  const out = document.createDocumentFragment();
  const s = String(str);
  let last = 0;
  for (const m of s.matchAll(/(?<![\d./])(\d+)\/(\d+)(?![\d/]|\.\d)|\^([−-]?\d+)/g)) {
    out.append(s.slice(last, m.index));
    if (m[3] !== undefined) out.append(el('sup', {}, el('span', { class: 'sr' }, '^'), m[3].replace('-', '−')));
    else out.append(el('span', { class: 'frac' }, el('span', {}, m[1]), el('span', { class: 'sr' }, '/'), el('span', {}, m[2])));
    last = m.index + m[0].length;
  }
  out.append(s.slice(last));
  return out;
}
const say = (msg) => { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); };
function show(node, focus) {
  screen++;
  window.__q = null;
  main.replaceChildren(node);
  where.textContent = S ? S.skill.name : '';
  restart.hidden = node.classList.contains('home');
  window.scrollTo(0, 0);
  const target = focus && node.querySelector(focus);
  if (target) { if (/^H\d$/.test(target.tagName)) target.tabIndex = -1; target.focus({ preventScroll: true }); }
}
const btn = (label, onclick, extra = '') => el('button', { type: 'button', class: `btn ${extra}`.trim(), onclick }, label);
const page = (cls, ...kids) => el('section', { class: `wrap page ${cls}` }, ...kids);

// ---------- answers ----------
function answerText(skill, ans) {
  const parts = String(ans).split('|').map((x) => (skill.custom ? nice(x) : x.replace(/-/g, '−')));
  if (parts.length > 1) {
    const terms = parts.map((v, i) => [v, i]).filter(([v]) => v !== '0');
    if (!terms.length) return '0';
    return terms.map(([v, i], k) => {
      const unit = skill.parts[i] || '';
      const neg = v.startsWith('−');
      const size = neg ? v.slice(1) : v;
      const body = unit && size === '1' ? unit : `${size.includes('/') && unit ? `(${size})` : size}${unit}`;
      return k === 0 ? `${neg ? '−' : ''}${body}` : `${neg ? '−' : '+'} ${body}`;
    }).join(' ');
  }
  const unit = skill.unit ? ` ${skill.unit}` : '';
  if (skill.prefix === '$') return `$${parts[0]}${unit}`;
  return `${skill.prefix ? `${skill.prefix} ` : ''}${parts[0]}${unit}`;
}

// One answer box per part. onAnswer gets the exact answer string.
function answerForm(skill, p, onAnswer) {
  const hint = el('p', { class: 'hint', role: 'status', id: 'hint' });
  const multi = skill.parts.length > 1;
  const inputs = skill.parts.map((part, i) => el('input', { type: 'text', id: `a${i}`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': 'hint' }));
  const submit = el('button', { type: 'submit', class: 'btn' }, 'Answer');
  const form = el('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const typed = inputs.map((x) => x.value.trim());
      let ans = null;
      try { ans = readAnswer(skill, S.hyps(), p, typed); } catch { ans = null; }
      if (ans === null) {
        hint.textContent = HINT;
        (inputs.find((x) => parseNumber(x.value) === null) || inputs[0]).focus();
        return;
      }
      hint.textContent = '';
      submit.disabled = true;
      inputs.forEach((x) => { x.disabled = true; });
      onAnswer(ans);
    },
  },
  el('div', { class: `boxes${multi ? ' multi' : ''}` },
    skill.prefix ? el('span', { class: 'pre' }, skill.prefix) : null,
    inputs.map((input, i) => el('div', { class: 'box' },
      el('label', { for: `a${i}` }, multi ? (skill.parts[i] ? `${skill.parts[i]} term` : 'Number') : 'Your answer'),
      input)),
    skill.unit ? el('span', { class: 'unit' }, skill.unit) : null,
    submit),
  hint);
  return { form, submit };
}

function questionBlock(skill, p, lead) {
  window.__q = { skillId: skill.id, p };
  const text = skill.show(p);
  return [
    el('p', { class: 'task' }, [lead, TASKS[skill.id]].filter(Boolean).join('. ')),
    el('p', { class: `question${text.length > 22 ? ' long' : ''}`, id: 'question' }, math(text)),
  ];
}

// ---------- the run ----------
function newRun(skill, seeded = []) {
  const seed = 1 + Math.floor(Math.random() * 1e9);
  S = {
    skill, seed, extra: [], obs: seeded.slice(),
    used: new Set(seeded.map((o) => JSON.stringify(o.p))),
    problems: pool(skill, rng(seed)),
    hyps() { return hypotheses(this.skill, this.extra); },
    post() { return posterior(this.hyps(), this.obs); },
  };
}
function moreProblems() {
  S.seed += 1;
  const have = new Set(S.problems.map((p) => JSON.stringify(p)));
  S.problems = S.problems.concat(pool(S.skill, rng(S.seed)).filter((p) => !have.has(JSON.stringify(p))));
}
function freshQuestion() {
  let p = nextQuestion(S.post(), S.problems, S.used).p;
  if (!p) { moreProblems(); p = nextQuestion(S.post(), S.problems, S.used).p; }
  if (!p) { S.used.clear(); p = nextQuestion(S.post(), S.problems, S.used).p; }
  return p;
}
const isWrong = (o) => o.ans !== S.skill.solve(o.p);
function record(p, ans) { S.obs.push({ p, ans }); S.used.add(JSON.stringify(p)); }

function advance() {
  const post = S.post();
  const v = S.obs.length ? verdict(S.skill, post, S.obs) : 'ask';
  if (v === 'locked') return seal(post[0].h);
  if (v === 'fine') return fine();
  if (v === 'unknown') return unknown();
  return ask();
}

function rulesPanel() {
  const post = S.post();
  const rows = [...S.skill.bugs, ...S.extra].map((b) => {
    const out = (post.find((x) => x.h.id === b.id)?.pr ?? 0) < 0.02;
    return { out, node: el('li', { class: out ? 'out' : '' }, math(b.name), out ? el('span', { class: 'sr' }, ' (ruled out)') : null) };
  });
  return { left: rows.filter((r) => !r.out).length, node: el('aside', { class: 'rules', 'aria-labelledby': 'rules-h' }, el('h3', { id: 'rules-h' }, 'Rules that still fit'), el('ul', {}, rows.map((r) => r.node))) };
}

function ask() {
  const p = freshQuestion();
  if (!p) return fine();
  const { form } = answerForm(S.skill, p, (ans) => { record(p, ans); advance(); });
  const panel = rulesPanel();
  const work = el('div', { class: 'work' });
  show(page('ask', work, panel.node));
  work.append(el('h2', { class: 'sr' }, `Question ${S.obs.length + 1}`), ...questionBlock(S.skill, p, `Question ${S.obs.length + 1}`), form);
  form.querySelector('input').focus({ preventScroll: true });
  if (S.obs.length) say(`Question ${S.obs.length + 1}. ${panel.left} rules still fit.`);
}

// ---------- sealed prediction ----------
function seal(rule) {
  const hyps = S.hyps();
  let p = predictionQuestion(S.skill, rule, hyps, S.problems, S.used);
  if (!p) { moreProblems(); p = predictionQuestion(S.skill, rule, hyps, S.problems, S.used); }
  if (!p) return yourRule(rule, false);
  const guess = rule.predict(p);

  const peeked = el('p', { class: 'peeked', hidden: true });
  const peek = btn('Peek', () => {
    const open = peeked.hidden;
    peeked.hidden = !open;
    peeked.replaceChildren(...(open ? [math(answerText(S.skill, guess))] : []));
    peek.textContent = open ? 'Hide it' : 'Peek';
    peek.setAttribute('aria-expanded', String(open));
  });
  peek.setAttribute('aria-expanded', 'false');
  const front = el('div', { class: 'face front' },
    el('h2', {}, 'I’ve written down what you’ll answer.'),
    peeked,
    el('div', {}, el('p', {}, 'Show a friend first. Don’t look yourself.'), el('br'), peek));
  const back = el('div', { class: 'face back', 'aria-hidden': 'true' });
  const flip = el('div', { class: 'flip' }, front, back);
  const next = el('div', {});

  const { form, submit } = answerForm(S.skill, p, (ans) => {
    record(p, ans);
    const hit = ans === guess;
    const mine = answerText(S.skill, ans);
    const theirs = answerText(S.skill, guess);
    const span = (t) => t.replace(/(\d+)\/(\d+)/g, (_, a, b) => (a.length > b.length ? a : b)).length;
    const n = Math.max(span(mine), span(theirs), 2);
    const wide = n > 6;
    back.append(
      el('h2', { class: 'verdict' }, hit ? 'Called it.' : 'Missed that one.'),
      el('div', { class: `pair${wide ? ' wide' : ''}`, style: `--n: ${n}` },
        el('div', {}, 'You wrote', el('span', { class: 'value', id: 'you-wrote' }, math(mine))),
        el('div', {}, 'I wrote down', el('span', { class: 'value', id: 'i-wrote' }, math(theirs)))),
      el('p', {}, hit ? 'Sealed before you answered.' : 'I’ll ask more and try again.'));
    back.removeAttribute('aria-hidden');
    front.setAttribute('aria-hidden', 'true');
    front.inert = true;
    flip.classList.add('over');
    say(`${hit ? 'Called it.' : 'Missed that one.'} You wrote ${mine}. I wrote down ${theirs}.`);
    submit.hidden = true;
    const go = hit ? btn('See your rule', () => yourRule(rule, true)) : btn('Keep going', () => {
      // A miss always earns at least one more question before another card is sealed.
      const v = verdict(S.skill, S.post(), S.obs);
      if (v === 'fine') fine(); else if (v === 'unknown') unknown(); else ask();
    });
    go.id = 'next';
    next.append(go);
    go.focus({ preventScroll: true });
    if (matchMedia('(max-width: 860px)').matches) flip.parentElement.scrollIntoView({ block: 'start' });
  });

  const work = el('div', { class: 'work' });
  show(page('sealed', el('div', { class: 'stage' }, flip), work));
  work.append(...questionBlock(S.skill, p, 'Your turn'), form, next);
  form.querySelector('input').focus({ preventScroll: true });
  if (matchMedia('(max-width: 860px)').matches) window.scrollTo(0, 0);
  say('I’ve written down what you’ll answer. Answer the next question.');
}

// ---------- your rule and retest ----------
function yourRule(rule, confirmed) {
  const last = [...S.obs].reverse().find((o) => isWrong(o) && rule.predict(o.p) === o.ans) || [...S.obs].reverse().find(isWrong);
  let clash = '';
  try { clash = last ? S.skill.clash(last.p, toParts(last.ans)) : ''; } catch { clash = ''; }
  show(page('narrow your',
    el('p', {}, confirmed ? 'Your rule' : 'The rule that fits your answers'),
    el('h2', {}, math(rule.name)),
    el('p', { class: 'say' }, math(rule.say)),
    clash ? el('div', { class: 'block' },
      el('p', {}, 'You wrote ', el('strong', {}, math(answerText(S.skill, last.ans))), ' for ', el('strong', {}, math(S.skill.show(last.p))), '.'),
      el('p', {}, math(clash))) : null,
    el('h3', {}, 'What to do instead'),
    el('p', {}, math(rule.fix)),
    btn('Try again', () => retest(rule))), 'h2');
}

function retestQuestions(rule) {
  const differs = (p) => { const g = rule.predict(p); return g !== null && g !== S.skill.solve(p); };
  const pick = () => S.problems.filter((p) => differs(p) && !S.used.has(JSON.stringify(p)));
  for (let i = 0; i < 3 && pick().length < 3; i++) moreProblems();
  let list = pick();
  if (list.length < 3) list = list.concat(S.problems.filter((p) => differs(p) && !list.includes(p)));
  return list.slice(0, 3);
}

function retest(rule) {
  const qs = retestQuestions(rule);
  const before = { right: S.obs.filter((o) => !isWrong(o)).length, of: S.obs.length };
  let i = 0;
  let right = 0;
  const done = () => show(page('narrow',
    el('h2', {}, right === qs.length ? 'You’ve changed the rule.' : 'Not quite there yet.'),
    el('p', { class: 'score', id: 'score' },
      el('span', {}, `Before: ${before.right} of ${before.of}.`),
      el('span', {}, `After: ${right} of ${qs.length}.`)),
    el('div', { class: 'row' }, btn('Try another topic', home), right === qs.length ? null : btn('Practise three more', () => retest(rule), 'plain'))), 'h2');
  const one = () => {
    if (i >= qs.length) return done();
    const p = qs[i];
    const after = el('div', { 'aria-live': 'polite' });
    const { form, submit } = answerForm(S.skill, p, (ans) => {
      const good = ans === S.skill.solve(p);
      if (good) right++;
      let clash = '';
      try { clash = good ? '' : S.skill.clash(p, toParts(ans)); } catch { clash = ''; }
      i++;
      submit.hidden = true;
      const next = btn(i < qs.length ? 'Next question' : 'See your score', one);
      next.id = 'next';
      after.append(
        el('p', { class: `mark${good ? ' pass' : ''}` }, good ? 'Right.' : 'Not this time.'),
        good ? '' : el('p', {}, math(clash)),
        next);
      next.focus({ preventScroll: true });
    });
    const work = el('div', { class: 'work' });
    show(page('narrow', work));
    work.append(el('h2', { class: 'sr' }, 'Try again'), ...questionBlock(S.skill, p, `Try again, ${i + 1} of ${qs.length}`), form, after);
    form.querySelector('input').focus({ preventScroll: true });
  };
  if (!qs.length) return done();
  one();
}

// ---------- fine and unknown ----------
function fine() {
  const slips = S.obs.filter(isWrong).length;
  show(page('narrow',
    el('h2', {}, 'Your answers follow the correct method.'),
    el('p', {}, slips ? `${slips} of ${S.obs.length} went wrong, but no wrong rule sits behind ${slips === 1 ? 'it' : 'them'}.` : `All ${S.obs.length} were right. There is no wrong rule to find here.`),
    btn('Try another topic', home)), 'h2');
}

async function post(url, body) {
  let res, data = null;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(100000) });
    data = await res.json();
  } catch { throw new Error(AI_DOWN); }
  if (!res.ok || !data) throw new Error(typeof data?.error === 'string' ? data.error : AI_DOWN);
  return data;
}

async function unknown() {
  const skill = S.skill;
  const out = el('div', {}, el('p', {}, 'Asking an AI to suggest other rules. Each one is tested against your answers.'));
  show(page('narrow', el('h2', {}, 'None of my rules explain you.'), out), 'h2');
  const mine = screen;
  let proposals;
  try {
    const data = await post('/api/rule', { skill: skill.custom ? skill.data : skill.id, obs: S.obs.slice(-12) });
    proposals = Array.isArray(data.proposals) ? data.proposals : [];
  } catch (e) {
    if (mine !== screen) return;
    out.replaceChildren(el('p', { class: 'error', role: 'alert' }, e.message), el('br'),
      el('div', { class: 'row' }, btn('Try again', unknown), btn('Try another topic', home, 'plain')));
    return;
  }
  if (mine !== screen) return;
  let found = null;
  const rows = proposals.map((r) => {
    let ok = false;
    if (r?.ok === true && !found) {
      try {
        found = { id: `ai-${S.extra.length + 1}-${S.obs.length}`, name: String(r.name), say: String(r.say), fix: String(r.fix), rule: r.rule, source: 'ai', predict: compile(r.rule, skill.vars) };
        ok = true;
      } catch { found = null; }
    } else ok = r?.ok === true;
    return el('li', { class: ok ? 'pass' : 'fail' },
      el('strong', {}, math(r?.name || 'Unnamed rule')),
      el('p', {}, el('span', { class: 'pass-word' }, ok ? 'Passed. ' : 'Failed. '), math(r?.why || '')));
  });
  const actions = found
    ? [el('p', {}, 'A rule that passes still has to call your next answer.'), btn('Seal a prediction', () => {
      if (!S.extra.some((x) => x.id === found.id)) S.extra.push(found);
      seal(found);
    })]
    : [el('p', {}, 'No suggestion passed. I don’t know which rule you’re following.'), btn('Try another topic', home)];
  out.replaceChildren(el('p', {}, 'AI suggestions, tested against your answers:'), el('ul', { class: 'list', id: 'proposals' }, rows), ...actions);
  say(found ? 'One suggested rule passed.' : 'No suggestion passed.');
}

// ---------- home, building, receipt ----------
function home(message) {
  const error = typeof message === 'string' ? message : '';   // buttons pass a click event
  S = null;
  const hint = el('p', { class: 'error', role: 'alert', hidden: !error }, error);
  const topic = el('input', { type: 'text', id: 'topic', maxlength: '200', autocomplete: 'off', oninput: (e) => { draft.topic = e.target.value; } });
  topic.value = draft.topic;
  const mistakes = el('textarea', { id: 'mistakes', maxlength: '2000', oninput: (e) => { draft.mistakes = e.target.value; } });
  mistakes.value = draft.mistakes;
  const form = el('form', {
    novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!draft.topic.trim() && !draft.mistakes.trim()) { hint.textContent = 'Type a topic first.'; hint.hidden = false; topic.focus(); return; }
      building();
    },
  },
  el('label', { for: 'topic', class: 'big' }, 'What do you always get wrong?'),
  el('div', { class: 'row' }, topic, el('button', { type: 'submit', class: 'btn' }, 'Build')),
  el('details', { open: Boolean(draft.mistakes) },
    el('summary', {}, 'Paste problems you got wrong'),
    el('label', { for: 'mistakes' }, 'One per line, with the answer you wrote'),
    mistakes),
  hint);
  show(el('div', { class: 'home' },
    el('section', { class: 'grid' }, el('div', { class: 'wrap' }, el('h1', {}, 'It knows your next wrong answer.'), form)),
    el('section', { class: 'wrap starts' }, el('h2', {}, 'Or start with one of these'),
      el('ul', {}, SKILLS.map((s) => el('li', {}, el('button', { type: 'button', 'data-skill': s.id, onclick: () => { newRun(s); advance(); } },
        el('span', {}, s.name), el('span', {}, s.grade))))))));
}

async function building() {
  S = null;
  const clock = el('p', {}, '0 seconds so far.');
  show(page('narrow',
    el('h2', {}, 'Building your topic.'),
    el('p', {}, 'This is what happens before you see a question:'),
    el('ol', { class: 'steps' },
      el('li', {}, 'An AI writes the question type and the wrong rules.'),
      el('li', {}, 'Every rule is run. The ones that don’t work are thrown out.'),
      el('li', {}, 'A second AI solves sample questions to check the answers.')),
    clock,
    btn('Cancel', () => home(), 'plain')), 'h2');
  const mine = screen;
  const start = Date.now();
  const timer = setInterval(() => {
    if (mine !== screen) return clearInterval(timer);
    const n = Math.round((Date.now() - start) / 1000);
    clock.textContent = `${n} second${n === 1 ? '' : 's'} so far.`;
  }, 1000);
  try {
    const reply = await post('/api/topic', { topic: draft.topic.trim(), mistakes: draft.mistakes.trim() });
    if (mine !== screen) return;
    let skill;
    try { skill = buildSkill(reply.data); } catch { throw new Error('I couldn’t make a working question for that. Try wording the topic another way.'); }
    receipt(skill, reply);
  } catch (e) {
    if (mine === screen) home(e.message);
  } finally { clearInterval(timer); }
}

function receipt(skill, reply) {
  const dropped = Array.isArray(reply.data.dropped) ? reply.data.dropped : skill.dropped;
  const hyps = hypotheses(skill);
  const mine = skill.mine.map((m, i) => {
    let ans = null;
    try { ans = readAnswer(skill, hyps, m.p, [m.answer]); } catch { ans = null; }
    const box = el('input', { type: 'checkbox', id: `mine${i}`, checked: ans !== null, disabled: ans === null });
    return { p: m.p, ans, box, node: el('li', {}, el('label', { for: `mine${i}` }, box,
      el('span', {}, math(skill.show(m.p)), el('br'), ans === null ? `I couldn’t read your answer “${m.answer}”.` : el('strong', {}, 'You wrote ', math(answerText(skill, ans)))))) };
  });
  const n = skill.bugs.length;
  show(page('narrow',
    el('h2', {}, math(skill.name)),
    skill.grade ? el('p', {}, skill.grade) : null,
    el('p', {}, `${n} wrong rules survived testing. ${dropped.length ? `${dropped.length} thrown out.` : 'None thrown out.'}`),
    dropped.length ? el('details', {}, el('summary', {}, 'Why they were thrown out'),
      el('ul', { class: 'list' }, dropped.map((d) => el('li', { class: 'fail' }, el('strong', {}, math(d.name)), el('p', {}, math(d.why)))))) : null,
    reply.checked ? el('p', {}, String(reply.checked)) : null,
    mine.length ? [el('h3', {}, 'Your problems, as I read them'), el('p', {}, 'Untick any I got wrong.'), el('ul', { class: 'list' }, mine.map((m) => m.node))] : null,
    btn('Start', () => {
      newRun(skill, mine.filter((m) => m.box.checked && m.ans !== null).map((m) => ({ p: m.p, ans: m.ans })));
      advance();
    })), 'h2');
}

document.getElementById('brand').addEventListener('click', () => home());
restart.addEventListener('click', () => home());
home();
