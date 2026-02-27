# Git branch deleter

Two scripts:

1. **Remote:** Delete stale (merged) branches on GitHub for `GravytyCo/gravyty-production`.
2. **Local:** Delete merged branches in your local git repo.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a [Personal Access Token](https://github.com/settings/tokens) with:
   - **Classic:** `repo` scope
   - **Fine-grained:** Repository access to `GravytyCo/gravyty-production` with **Contents** read+write and **Pull requests** read (needed to skip branches with open PRs)

3. Put the token in a `.env` file in the project root (this file is gitignored):

   ```
   GITHUB_TOKEN=ghp_your_token_here
   ```

   Copy `.env.example` to `.env` and edit, or create `.env` with the line above.
   You can instead set `GITHUB_TOKEN` in your environment; it overrides `.env`.

   **Optional:** To keep specific branches from ever being deleted (even when merged), add:

   ```
   GITHUB_BRANCH_EXCLUDE=release/1.0,hotfix/db,feature/keep-me
   ```

   Branches with an **open pull request** are always skipped, even if not in the exclusion list.

## Usage

**Preview only (no deletions):**

```bash
node delete-stale-branches.js --dry-run
```

**Actually delete merged branches:**

```bash
node delete-stale-branches.js
```

No need to set `GITHUB_TOKEN` in the shell if you have a `.env` file.

## Behavior

- **Stale** = branch that has **no open PR** and is **not in the exclusion list**. All stale branches are deleted (merge status is not checked).
- The default branch (e.g. `main`) is never deleted.
- **Exclusion list:** Branches in `GITHUB_BRANCH_EXCLUDE` are never deleted.
- **Open PRs:** Branches that have an open pull request are never deleted.
- Protected branches are skipped at delete time (reported as “Skipped (protected)”).

---

## Local: delete merged branches

Removes local branches that are merged into the **current** branch—in one repo or in **all repos** under a folder.

**One repo (current directory):**

```bash
cd C:\path\to\your\repo
node delete-merged-local-branches.js
node delete-merged-local-branches.js --dry-run
```

**All repos under a folder (e.g. all your clones):**

```bash
node delete-merged-local-branches.js C:\repos
node delete-merged-local-branches.js C:\repos --dry-run
```

**Recurse into subfolders** (find repos in nested dirs too):

```bash
node delete-merged-local-branches.js C:\repos --recurse
```

- **path** – Optional. File path: if it’s a git repo, that repo only; if it’s a directory, every direct child that is a git repo is processed. Default: current directory.
- **--recurse** – When path is a directory, look for repos in subfolders too (not just direct children).
- **--dry-run** – Only list what would be deleted.
- Deletes **every** local branch that has been merged into **any** other branch (not just the current one).
- Uses `git branch --merged <ref>` and `git branch -d` (only deletes if merged).
- Never deletes: `main`, `master`, `develop`, or `staging`. All other merged branches are removed.
- No token or config needed.
