# Workflow

How this project is built. Every change follows these steps, whether written by hand or with AI.

## 1. Before coding (once)

1. **Understand the brief.** Read it end to end. Write down open questions and the assumptions made to answer them.
2. **Plan the design.** Pick the architecture, and write what every step does, with examples, before coding. The architecture and the decisions made up front, with reasons, are in `PLAN.md`; the behaviour is in `SPEC.md`. Decisions made later, while building, go in `DECISIONS.md`.
3. **Break the work into tasks.** Each task is small and has a clear "done when". The list lives in `PLAN.md`.

## 2. For each task (repeat)

1. **Implement.** Do only what the task needs. No work for later tasks.
2. **Test.**
   - Logic: write the tests first, starting with the brief's own examples, then the sample files. Make them pass.
   - UI: run the app and check it in the browser with the sample files.
   - Never change an expected value just to make a test pass. If a rule changes on purpose, write down why in `DECISIONS.md`.
3. **Review.**
   - Read the diff against the task's "done when" and the rules in `CLAUDE.md`.
   - `npm run check` (typecheck, lint, tests) must pass.
4. **Commit.** One commit per task, with a message that says what changed. Tick the task in `PLAN.md`.

Don't start the next task until the current one is committed.

## 3. At the end

1. **Integrate.** Run the whole flow on every sample file, `npm run build`, and deploy.
2. **Document.** Write the README: how to run it, the architecture, scope and time spent. Keep `DECISIONS.md` up to date.
3. **Retro.** In `AI_USAGE.md`, record where AI helped, where it got things wrong, and how that was caught. List what I'd do with more time.

## Working with AI

- AI writes code only for the current task, after the plan for that task is agreed.
- Every AI change is read and tested before it is committed. I must be able to explain any line.
- Mistakes AI makes are logged in `AI_USAGE.md`, not hidden.
