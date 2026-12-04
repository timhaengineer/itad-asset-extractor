# AI usage

The brief welcomes AI tools and asks where and how they were used. This is the full account.

## In the app

None. The app uses rules only, with no LLM, so every result can be explained and repeated, and no data leaves the browser ([PLAN.md §2](PLAN.md#2-open-questions-and-my-assumptions), assumption 9). An LLM fallback is listed under "With more time" in the README.

## In building it

I used **Claude Code** (Anthropic's coding assistant, Claude Opus model) in VS Code, for planning, code, tests and documents.

How the work was split:

| Step | Me | AI |
|---|---|---|
| Brief and assumptions | Read the brief, decided the open questions (Australian dates, keep non-computers, no LLM in the app), chose the one idea | Listed the open questions, drafted PLAN.md for me to correct |
| Design | Asked for a full design before more code, reviewed SPEC.md | Drafted SPEC.md: the contract, the rules with example tables, the UI states |
| Each task | Agreed the plan for the task, read the diff, tested in the browser, decided when to commit and push | Wrote the tests first, then the code; ran `npm run check`; listed what to test in the browser |
| Decisions | Made the calls when a rule had to change | Wrote them up in DECISIONS.md with the reason |

The rules I set for it are in [WORKFLOW.md](WORKFLOW.md) and [CLAUDE.md](CLAUDE.md): one task at a time, tests first, never change an expected value to make a test pass, nothing committed before I review it, and every mistake logged here.

## What it got wrong, and how it was caught

| What went wrong | How it was caught | Fix |
|---|---|---|
| Committed tasks 3 and 4 before I had reviewed them | Me, reading the git log | Undone, reviewed, committed again. "No commit before my review" became a standing rule. |
| Added a push to a commit when I had only asked for the commit | The push was refused | Commit and push are now separate, each only when asked |
| A regex `[ -,]` meant to match space, `-` or `,` was a character range | Its own tests | `[\s,-]` |
| A typo `(?\.` in a number pattern | Its own tests | `(?:\.` |
| `ROM` matched the header `Room` as a near name (one letter apart) | A test | Near-name matching needs 4+ letters in both |
| Some expected values in the first tests were wrong (e.g. 2 of 3 is below the 70% bar) | Reading the tests against SPEC before writing the code | The tests were fixed, not the code bent to them |
| `MacBook Pro` was read as type Laptop and lost from the model | A test from SPEC's example table | `MacBook`, `iPad`, `iPhone` are model names in descriptions |
| `i3-10105 8 GB 1 TB HDD` took the `8` into the CPU | Running describe on the sample files' descriptions | A CPU stops before a size |
| A RAM column it couldn't read (`lots`), with sizes in the description, gave RAM at 0.7, unflagged | Me, testing in the browser | A description's value for a field whose column couldn't be read is capped at 0.6 |
| It told me a row would show RAM and storage empty when the app filled them; and predicted 7 rows to review when the app correctly showed 6 | Me, comparing its test notes with the screen | The app was right; it corrected its notes |
| "Not a computer" tags didn't line up; the dark theme was too dark | Me, in the browser | Tag moved next to the type; light theme only |
| Parsing a 9 MB file had slowed from 1.7 s to 10.4 s over three tasks, as describe and classify rebuilt ~100 patterns per row | Timing export on a large file | Patterns made once: 3.6 s |
| It formatted two files at 80 columns with a tool the project doesn't use | Its own review of the diff | Re-formatted to the project's style |
| README numbers taken from an earlier task (a column change in 0.17 s) were out of date | Re-measuring before writing them | Measured again: 2.1 s |
| A Next.js "1 Issue" badge in a screenshot looked like an app error | Checking the browser console | It came from the screenshot tool itself (it hides the text cursor) |

## What I'd take from it

- **Tests first caught most of its mistakes** before I saw them; the browser caught the rest. The ones only a person found were about how the page looks and reads.
- **It can be confidently wrong about what the app will do.** Its own predictions of the screen were wrong twice; checking the real thing settled it.
- **Writing the spec before the code paid off**: it gave the AI rules to test against, and gave me something to review that was shorter than the code.
