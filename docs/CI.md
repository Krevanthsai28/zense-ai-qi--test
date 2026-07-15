# CI Gate — How Merges Are Protected

Every PR into `development` or `main` runs `.github/workflows/ci.yml` on
GitHub-hosted runners. Branch rulesets (created by
`scripts/setup-branch-protection.sh`) make the aggregate **"CI OK"** check
mandatory — the merge button stays disabled until it is green.

```
feature branch ──PR──▶ development ──PR──▶ main ──push──▶ deploy.yml (self-hosted VM runner)
                 ▲                   ▲
             CI OK + 1 review     CI OK (branch up to date)
```

## What runs on a PR

Jobs are selected by which paths changed (unrelated jobs are skipped and
count as passed):

| Job | Trigger paths | What it catches |
|-----|--------------|-----------------|
| Frontend build | `frontend/**` | `npm ci` lockfile desync + `next build` type/compile errors |
| Backend build | `backend/**` | lockfile desync + `prisma generate` + `tsc` errors |
| Other-agents build | `agents/other-agents/**` | lockfile desync + `next build` errors |
| Node agents lockfile check | `agents/auto-playpilot/autopilot-ui/**`, `agents/Accessibility/**` | lockfile desync that would break `deploy.sh`'s `npm ci` |
| Python agents syntax check | `agents/**` (Python agents) | syntax errors in any agent; agents registered in `ecosystem.config.js` without `requirements.txt` |
| **Prisma migration gate** | `backend/prisma/**` | (1) edits to already-merged migrations, (2) migrations that fail to apply to a fresh Postgres, (3) **schema.prisma changes with no committed migration** |
| CI OK | always | aggregates all of the above — this is the required check |

The migration gate is the check that would have caught the missing
`kb_connectors` migration (July 2026): it applies the full migration chain
to a disposable Postgres 16 service container, then runs
`prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`.
Any model/column in `schema.prisma` not covered by a migration fails the PR.

## When a check fails

| Failure | Fix |
|---------|-----|
| `npm ci` fails ("lock file out of sync") | Run `npm install` in that project, commit the updated `package-lock.json` |
| "schema.prisma contains changes with no corresponding migration" | `cd backend && npx prisma migrate dev --name <change>`, commit the new folder under `backend/prisma/migrations/` |
| "This PR edits or deletes migration files that already exist" | Revert the edit; write a **new** migration that alters the schema instead |
| `tsc` / `next build` errors | Same errors the VM deploy would hit — fix them in the PR |

## One-time setup (repo admin)

1. Merge `ci.yml` to `development` (done).
2. Open any PR into `development` so "CI OK" produces its first check run.
3. Install the [gh CLI](https://cli.github.com), `gh auth login`, then:
   `bash scripts/setup-branch-protection.sh`
4. From now on, promote to prod with a PR:
   `gh pr create --base main --head development --title "Release"`
   (or the GitHub UI). Direct pushes to `development`/`main` are rejected.

## Rules for maintaining ci.yml

- **Never** point CI jobs at the self-hosted runner — it lives on the
  production VM and must not execute unreviewed PR code. CI stays on
  `ubuntu-latest`.
- **Never** use workflow-level `paths:` filters — a skipped *workflow*
  leaves the required check stuck "Pending" and blocks every unrelated PR.
  Path selection must stay in the `changes` job (`dorny/paths-filter`) with
  job-level `if:` conditions (skipped *jobs* count as passed).
- Don't rename the `CI OK` job without updating both rulesets.
- Keep `predicate-quantifier: 'every'` on the paths-filter step — without it,
  negated patterns (`!agents/...`) match every file *outside* that path and
  the python job fires on unrelated PRs.
- New Node project → copy one of the build jobs + add a filter. New Python
  agent → nothing to do; it's picked up from `ecosystem.config.js`.

## Known limits / next steps

- Python agents get a syntax check only — no `pip install` of their
  requirements (heavy ML deps). A missing package still surfaces only when
  the agent boots on the VM.
- No tests are run because the repo has no test suites yet; add
  `npm test` / `pytest` steps to the same jobs when suites exist.
- `.env`-only changes on the VM (e.g. a new `*_URL` for the backend proxy)
  are not deployable via git — see the note in `docs/DEPLOYMENT.md` Step 4b.
- If the org restricts GitHub-hosted runners, register a **dedicated** CI
  runner (a separate VM or container host) — never reuse the deploy runner.
