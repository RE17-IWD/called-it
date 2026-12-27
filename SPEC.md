# Called It: spec

**Pitch:** It works out the wrong rule in your head, then predicts your next wrong answer before you write it.
Track: AI + Education. No dependencies: plain ES modules, static `public/`, two functions in `api/`.

## Screens (one page, `public/index.html` + `app.js` + `style.css`)
**Home.** Headline "It knows your next wrong answer." One big input: "What do you always get wrong?" with a Build button.
Under it a disclosure "Paste problems you got wrong" (textarea). Then "Or start with one of these": the 8 built-in skills as a plain list (name, grade).

**Building** (custom topic only). POST /api/topic. Show stages honestly; no fake percentages. On success show a short receipt: name, how many wrong rules
survived, how many were thrown out (expandable with reasons), and `checked` text. If `skill.mine` is non-empty, list "Your problems, as I read them" with a tick box each. Button: Start.

**Ask.** One question, one answer box per `skill.parts`, Enter submits. Beside it (below on phones) "Rules that still fit": every rule name, with rules struck out as their
probability drops under 2%. No percentages until locked. Never say right/wrong while diagnosing.

**Sealed.** Verdict `locked`: a big face-down card "I've written down what you'll answer." The next question under it. A small "Peek" button shows the prediction to a friend first.
Student answers, card flips: their answer beside the prediction. Match: "Called it." Miss: "Missed that one." and go back to Ask with the new evidence.

**Your rule.** After a hit: rule name, `say`, then `clash` for their own last answer, then `fix`. Button: Try again.
**Retest.** Three new questions where this rule and the correct method differ. Right/wrong shown after each, with `clash` when wrong. End: "Before: 0 of N. After: M of 3." plus restart.
**Fine.** Verdict `fine`: say answers follow the correct method, offer another topic.
**Unknown.** Verdict `unknown`: "None of my rules explain you." POST /api/rule, list every AI suggestion with pass or fail and its reason. A survivor becomes the locked rule and must still pass Sealed. None: say so plainly.

## API
`POST /api/topic {topic, mistakes}` -> `{data, checked}`; `buildSkill(data)` from `engine/topic.js` makes it runnable (`.dropped`, `.mine`). Server adds `data.dropped`.
`POST /api/rule {skill: builtInId | data, obs: [{p, ans}]}` -> `{proposals: [{name, say, fix, rule, ok, why}]}`
Errors: non-200 with `{error: "sentence for the student"}`.
