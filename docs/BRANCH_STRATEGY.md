# Branch Strategy

## Branches

- **`main`** — stable production branch. Always deployable. Never receives direct commits
  or feature PRs.
- **`staging`** — the active integration branch. All feature work merges here first.
  `staging` must always build.
- **feature branches** — short-lived, branched from the latest `origin/staging`, named
  e.g. `feature/<ticket>-<slug>`. They open PRs **into `staging`**.

Production changes pass through staging; intentional unreleased work can stay on staging.

## PR flow

1. Sync first — always start from the latest `staging`:
   ```bash
   git fetch origin
   git checkout staging
   git merge --ff-only origin/staging
   ```
2. Branch off `staging`:
   ```bash
   git checkout -b feature/<ticket>-<slug>
   ```
3. Implement, committing as you go.
4. Validate (see below) — fix all build/type/lint errors.
5. Push and open a PR **targeting `staging`** with summary, implementation details,
   validation commands run, visuals if relevant, and `Closes #<N>` when there’s a matching issue.
6. Review and merge into `staging`.

## Validation flow

Before opening a PR (and before promotion), all of these must pass:

```bash
npm install
npm run typecheck
npm run build
npm run lint
```

Plus the manual smoke checklist in [TESTING.md](TESTING.md) where relevant.

## Promoting staging to main

Every change, including a hotfix, must pass the normal checks on a staging deployment before reaching production. Record the staging deployment URL, tested commit and approved scope.

When staging contains unrelated work, branch from current main and cherry-pick only the tested change(s), including necessary dependencies. Review the exact release diff, run the normal checks, and promote only with approval. If conflict resolution or missing dependencies change the patch, validate that exact candidate in staging again. Never promote the whole staging branch merely to sync.

After release, verify the live deployment. If staging is missing released changes, back-sync only what is missing from main to staging through a reviewed PR, preserving intentional staging-only work. Branches need not share a SHA.

Keep staging as the single integration branch; do not revive dev.
