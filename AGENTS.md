# OPG — one-prompt-game

Same prompt ([prompt.md](prompt.md)), different models. Each top-level folder is one model's attempt (e.g. `opus 5.5/`), built with the Phaser game engine.

## Rules for agents

- You are working on one attempt. Write only inside your own folder.
- **Hard rule: never touch another attempt in any way.** Each attempt must stand on its own. You must not:
  - read, open, list, search or grep another attempt's files
  - run, build, serve, preview, play or screenshot another attempt
  - review, critique, compare against or summarize another attempt
  - look at another attempt's git history, diffs or commits
  - copy from or modify another attempt
  - get a subagent, tool or script to do any of the above for you

  This also applies to repo-wide commands. Scope searches, globs and dev servers to your own folder, never to the repo root. There are no exceptions. If a task seems to need another attempt, stop and tell the user instead.
- Don't edit root files (`prompt.md`, `AGENTS.md`, `.gitignore`).
- Commit only changes in your own folder.
