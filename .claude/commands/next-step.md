---
description: Pick the next step from the plan and propose how to do it, without changing files
argument-hint: "[step number, e.g. 6.3]"
---
1. Read the "Where we are" section of CLAUDE.md and `docs/plan.md`.
2. Pick the step: $ARGUMENTS if given, otherwise the first step of the current stage (A, B, C, D in that order) not marked ✅ in the plan.
3. If it touches the UI, read `docs/design/spec.md` and the matching image in `docs/design/screens/`.
4. Reply with: the step and its **Done when** line, the files you expect to change, how you'll test it, and the branch name you'll use.
5. Wait for an OK before changing anything. When the step is done, mark it ✅ in `docs/plan.md` in the final commit and run `/check`.
