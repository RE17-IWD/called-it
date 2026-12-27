// Wrong answers no known rule explains. The model proposes rules; the engine keeps only those that reproduce every one.
import { ask, json, WRITER, RULE_SYSTEM } from '../lib/ai.js';
import { buildSkill } from '../public/engine/topic.js';
import { skillById, pool, rng } from '../public/engine/skills.js';
import { checkProposals } from '../public/engine/infer.js';

export async function findRule(call, skill, obs) {
  const problems = pool(skill, rng(5));
  const wrong = obs.filter((o) => o.ans !== skill.solve(o.p));
  const base = `Question type: ${skill.legend}\nValues: ${skill.vars.join(', ')}\nCorrect: ${JSON.stringify(skill.correct)}\nWrong answers:\n${wrong.map((o) => `${skill.vars.map((v) => `${v}=${o.p[v]}`).join(', ')} | asked: ${skill.show(o.p)} | correct ${skill.solve(o.p)} | student wrote ${o.ans}`).join('\n')}`;
  let all = [], note = '';
  for (let round = 0; round < 2; round++) {
    const d = await call(WRITER, RULE_SYSTEM, base + note);
    const got = checkProposals(skill, (Array.isArray(d.rules) ? d.rules : []).slice(0, 5), obs, problems);
    all = [...all, ...got];
    if (got.some((r) => r.ok)) break;
    note = `\n\nThese were tested and rejected:\n${got.map((r) => `${JSON.stringify(r.rule)}: ${r.why}`).join('\n')}\nFind different ones.`;
  }
  return all;
}

export default {
  async fetch(req) {
    if (req.method !== 'POST') return json({ error: 'Send a POST.' }, 405);
    try {
      const b = await req.json();
      const skill = typeof b.skill === 'string' ? skillById(b.skill) : buildSkill(b.skill);
      if (!skill) return json({ error: 'Unknown topic.' }, 400);
      const obs = (Array.isArray(b.obs) ? b.obs : []).slice(0, 12).filter((o) => o?.p && skill.vars.every((v) => Number.isSafeInteger(o.p[v])) && typeof o.ans === 'string' && /^-?\d{1,15}(\/\d{1,15})?(\|-?\d{1,15}(\/\d{1,15})?){0,2}$/.test(o.ans));
      if (obs.length < 2) return json({ error: 'I need at least two answers to work from.' }, 400);
      return json({ proposals: await findRule((m, s, u) => ask(req, m, s, u), skill, obs) });
    } catch (e) { console.error(e.message); return json({ error: 'The AI is not answering right now. Try again in a minute.' }, 503); }
  },
};
