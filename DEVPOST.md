# Called It: it knows your next wrong answer

**Track:** AI + Education

## Inspiration
I tutor math at school. The students who struggle most usually aren't guessing. They follow one wrong rule perfectly: add the tops, add the bottoms. Marking it wrong ten times doesn't help, because nobody has told them what rule they're using.

## What it does
You type what you always get wrong, or paste problems you missed. After about two questions, Called It seals a prediction of your next wrong answer. You answer, the card flips, and it already had it. Then it names your rule, shows why it breaks using your own numbers, and retests you.

It works on any topic where the answer is a number, from fractions to physics to chemistry.

## How we built it
Every wrong rule is a tiny program in a language we wrote, with exact fractions. Bayes' rule tracks which programs still fit the student's answers, and information gain picks the next question.

The AI proposes and code decides. One model writes a new topic with its wrong rules. Code drops the rules that don't run, repeat each other or usually give the right answer. A second model has to solve sample questions and agree with the answer key, or the topic is refused. When a student fits no known rule, the AI suggests new ones, and only a rule that reproduces every one of their wrong answers survives.

Plain JavaScript with no packages, on Vercel.

## Challenges we ran into
Our first version was too confident. We made fake students who switch wrong rules on every question, so there was nothing to find, and it still suspected a rule in 88% of them. Now it only names a rule after its sealed prediction comes true, which cuts that to 19%. That's better, not solved.

## Accomplishments we're proud of
On 1,600 simulated students who each follow one of 40 wrong rules, it found the right rule every time in 2 questions. With 20% random slips it still found it 97% of the time.

## What we learned
Checking an AI's idea is often much easier than having the idea. That is a good reason to let the AI suggest and make code say yes or no.

## What's next
Real students. Everything measured so far is simulated. After that: square roots and trig, and a view that groups a class by wrong rule.

**Built with:** JavaScript, Node.js, Vercel, Vercel AI Gateway, gpt-oss-120b, Gemini 2.5 Flash, Claude Code
**In the video:** I play the student. The AI topic and the predictions are live.
**Made before the event:** nothing. All code was written December 26 and 27.
**Prior work:** Brown & Burton's BUGGY (1978) and MalruleLib (2026).
