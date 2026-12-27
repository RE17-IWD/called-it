# Called It

It works out the wrong rule in your head, then predicts your next wrong answer before you write it.

Built for ForgeHacks December 2026, AI + Education track.

## The problem

A student writes 1/2 + 1/3 = 2/5 and then 1/4 + 2/3 = 3/7. That isn't guessing. They add the tops and add the bottoms, every time. Most practice apps mark both answers wrong and show the correct method again, so the wrong rule survives.

A tutor who sits next to the student spots it. Called It is for students who don't have one.

## What it does

1. **Say what you always get wrong.** Type a topic, or paste problems you got wrong with your answers. There are also 8 built-in math skills.
2. **Answer about two questions.** Each is chosen to separate the wrong rules that still fit your answers.
3. **It seals a prediction.** It locks in the wrong answer it expects, you answer, and the card flips.
4. **It shows why your rule breaks**, using your own answer, then retests you on questions where your old rule fails.

It works for any topic whose answer is a number. It doesn't do essays, and it can't yet do square roots, trig or logs.

## How the AI is used

The AI proposes. Code decides.

| Job | Done by |
|---|---|
| Write a question type, its correct formula and common wrong rules for any topic | AI (`gpt-oss-120b`) |
| Throw out wrong rules that don't run, repeat each other, or usually give the right answer | Code |
| Solve sample questions without seeing the formula, and agree with it, or the topic is refused | A second AI (`gemini-2.5-flash`) |
| Read pasted homework into numbers | AI, shown back to the student to confirm |
| Decide which rule the student follows, and which question to ask next | Code (Bayes' rule and expected information gain) |
| Suggest new rules when none fit | AI |
| Accept a suggested rule only if it reproduces **every** wrong answer the student gave | Code |
| Say whether an answer is right | Code, with exact fractions |

Why not ask a chatbot what the student is thinking? The authors of [MalruleLib](https://arxiv.org/abs/2601.03217) tested nine language models on that. Accuracy was 66% on solving the problems and 40% on predicting a student's next mistake in a reworded problem.

Rules are written in a small expression language with its own parser ([`dsl.js`](public/engine/dsl.js)). AI output is never executed as code.

## Does it work?

These are **simulated students**, not real ones. `npm run experiment` reproduces every number (1,600 students per row, 40 built-in rules, 8 skills).

| Slips | Questions | Right rule found | Wrong rule found | Average questions | Next answer predicted exactly |
|---|---|---|---|---|---|
| 0% | chosen | 100% | 0% | 2.00 | 100% |
| 0% | random | 99.1% | 0% | 2.30 | 100% |
| 10% | chosen | 99.6% | 0% | 2.21 | 89.9% |
| 10% | random | 98.6% | 0% | 2.52 | 90.4% |
| 20% | chosen | 97.4% | 0.1% | 2.46 | 80.1% |
| 20% | random | 95.1% | 0.3% | 2.79 | 79.4% |

One control matters most. A student who switches to a different wrong rule on every question has no rule to find, but two answers can still match one by luck: the engine suspects a rule in 87.8% of them. So the app never names a rule until its sealed prediction comes true. That cuts it to 18.6%. It is not zero.

Not measured: whether real students learn more. That needs a classroom.

## Run it

No packages to install. Node 20 or newer.

```
npm run dev          # http://localhost:3000
npm test
npm run experiment
```

The 8 built-in skills work without a key. Typed topics and AI-suggested rules need `AI_GATEWAY_API_KEY` locally. On Vercel the function uses the project's own token.

## Layout

```
public/engine/dsl.js     exact fractions, the rule language
public/engine/skills.js  8 skills, 40 wrong rules
public/engine/infer.js   which rule, which question next, the check on AI rules
public/engine/topic.js   turns AI-written topics into working skills, or refuses them
api/topic.js, api/rule.js, lib/ai.js   the AI calls
scripts/experiment.js    the numbers above
```

## Prior work

The idea that student errors are small, consistent programs is from Brown and Burton's BUGGY (1978). MalruleLib (2026) encodes 101 such rules. The wrong rules here were written for this project. What we add: any topic on demand, AI-proposed rules that code has to verify, and a prediction the student can watch come true.

Built during the hackathon with Claude Code.
