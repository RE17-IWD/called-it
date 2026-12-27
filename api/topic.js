// A topic in, a checked question type out.
// 1. One model writes it. 2. The engine drops wrong rules that don't work. 3. A different model solves samples and must agree.
import { ask, json, WRITER, SOLVER, TOPIC_SYSTEM, SOLVE_SYSTEM } from '../lib/ai.js';
import { buildSkill } from '../public/engine/topic.js';
import { pool, rng } from '../public/engine/skills.js';
import { parseNumber } from '../public/engine/dsl.js';

const close = (a, b) => { const v = parseNumber(b); if (!v) return false; const [n, d = 1] = a.split('/'); const x = n / d, y = Number(v.n) / Number(v.d); return Math.abs(x - y) <= Math.abs(x) * 0.005 + 1e-9; };

export async function makeTopic(call, topic, mistakes) {
  let note = '', last = '';
  const start = Date.now();
  for (let round = 0; round < 3 && Date.now() - start < 60000; round++) {
    let d;
    try { d = await call(WRITER, TOPIC_SYSTEM, `Topic: ${topic || '(use the pasted mistakes)'}\n${mistakes ? `Problems the student got wrong, with their answers:\n${mistakes}\n` : ''}${note}`); } catch (e) { if (round === 2 || !/JSON/.test(e.message)) throw e; last = e.message; continue; }
    if (d.unsupported) return { status: 422, body: { error: String(d.unsupported).slice(0, 240) } };
    let skill;
    try { skill = buildSkill(d); } catch (e) { last = e.message; note = `\nYour last attempt was rejected: ${e.message}. Fix that.`; console.warn('retry:', last); continue; }
    const ps = pool(skill, rng(99), 3);
    const got = await call(SOLVER, SOLVE_SYSTEM, ps.map((p, i) => `${i + 1}. ${skill.show(p)}${skill.unit ? ` (answer in ${skill.unit})` : ''}`).join('\n'));
    const bad = ps.findIndex((p, i) => !close(skill.solve(p), String(got.answers?.[i] ?? '')));
    if (bad < 0) return { status: 200, body: { data: { ...skill.data, dropped: skill.dropped }, checked: 'A second AI model solved 3 sample questions on its own and got the same answers.' } };
    last = 'two models disagreed';
    note = `\nYour last attempt was rejected. For "${skill.show(ps[bad])}" your formula ${skill.correct[0]} gives ${skill.solve(ps[bad])}, but an independent solver got ${String(got.answers?.[bad]).slice(0, 30)}. Make the question unambiguous and the formula right.`;
  }
  console.error('topic rejected:', last);
  return { status: 422, body: { error: "I couldn't make a version of that topic that passed my checks. Try something narrower, like one type of problem." } };
}

export default {
  async fetch(req) {
    if (req.method !== 'POST') return json({ error: 'Send a POST.' }, 405);
    try {
      const b = await req.json();
      const topic = String(b.topic ?? '').trim().slice(0, 120), mistakes = String(b.mistakes ?? '').trim().slice(0, 1500);
      if (!topic && !mistakes) return json({ error: 'Type a topic first.' }, 400);
      const { status, body } = await makeTopic((m, s, u) => ask(req, m, s, u), topic, mistakes);
      return json(body, status);
    } catch (e) { console.error(e.message); return json({ error: 'The AI is not answering right now. Try again, or pick a topic from the list.' }, 503); }
  },
};
