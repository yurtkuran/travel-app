# Codex Instructions

## Git Workflow and Commit Conventions

- Work only on non-protected branches. Never commit directly to `master`, or `develop`.
- Branch flow: `feature/*` from `master` → PR → `master`. A `develop` branch will be introduced after the initial DigitalOcean release; until then, PRs target `master`.
- GitHub branch protection is unavailable on the current plan; local hooks in `.githooks/` block direct commits and pushes to `develop` and `master`. Never bypass them with `--no-verify`.
- Verify the current branch before committing. If on a protected branch, ask the user how to proceed.
- Never commit changes without explicit user authorization.
- When changes are ready, provide a proposed commit title and description for review.
- Commit titles must begin with a type enclosed in square brackets, followed by a concise, imperative description.
- Keep commit titles concise and descriptive, preferably under 72 characters. Prioritize clarity over strict length limits.
- Supported commit types:
  - `[feature]` — New functionality.
  - `[update]` — Enhancements to existing functionality.
  - `[bugfix]` — Bug fixes.
  - `[quality]` — Refactoring, cleanup, or test improvements.
  - `[security]` — Security-related changes.
  - `[docs]` — Documentation changes.
  - `[chore]` — Maintenance, dependencies, or tooling.
- Commit descriptions must be concise bullet points (not prose paragraphs) that summarize the changes and explain their purpose, emphasizing why rather than merely what. Pull request descriptions use the same bullet style.
- Do not include unrelated changes in a commit.
- Never push changes to a remote repository without explicit authorization.
- Pull requests:
  - After the user approves a commit, push the feature branch and create the pull request into `master` with `gh pr create`; that approval covers pushing the feature branch.
  - The user reviews and merges all pull requests. Never merge, approve, or close a pull request.
  - After `develop` is introduced, create production release pull requests (`develop` → `master`) only when the user asks.
