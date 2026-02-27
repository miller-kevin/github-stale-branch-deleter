#!/usr/bin/env node
/**
 * Delete all stale branches from a GitHub repository.
 *
 * Stale = branch that has no open PR and is not in the exclusion list.
 * All stale branches are deleted (merge status is not checked).
 *
 * Usage:
 *   node delete-stale-branches.js
 *   node delete-stale-branches.js --dry-run
 *
 * Loads from .env (or environment):
 *   GITHUB_TOKEN       - Required. Personal access token.
 *   GITHUB_BRANCH_EXCLUDE - Optional. Comma-separated branch names to never delete.
 *
 * A branch is kept (not deleted) only if:
 *   - It is the default branch, or
 *   - Its name is in GITHUB_BRANCH_EXCLUDE, or
 *   - It has an open pull request.
 *
 * Requires: GITHUB_TOKEN (classic or fine-grained PAT with repo scope /
 * Contents read+write for branch deletion).
 */

import { config } from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { Octokit } from "octokit";

// Load .env from script directory, then cwd (env wins if set)
const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, ".env") });
config(); // also load from process.cwd()

const REPO = process.env.REPO_NAME;
const DRY_RUN =
  process.argv.includes("--dry-run") || process.env.DRY_RUN === "true";

/** Comma-separated branch names to never delete (from GITHUB_BRANCH_EXCLUDE). */
function getExclusionSet() {
  const raw = process.env.GITHUB_BRANCH_EXCLUDE || "";
  const names = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(names);
}

function getToken() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.error(
      "Error: GITHUB_TOKEN is required. Set it in a .env file or environment.\n" +
        "  Example .env: GITHUB_TOKEN=ghp_xxxx\n" +
        "  Create a token at https://github.com/settings/tokens\n" +
        "  (repo scope or Contents read+write for fine-grained).",
    );
    process.exit(1);
  }
  return token;
}

async function main() {
  const octokit = new Octokit({ auth: getToken() });
  const [owner, repo] = REPO.split("/");

  console.log(`Repository: ${REPO}`);
  console.log(
    `Mode: ${DRY_RUN ? "DRY RUN (no branches will be deleted)" : "LIVE"}\n`,
  );

  // Get default branch
  const { data: repoData } = await octokit.rest.repos.get({ owner, repo });
  const defaultBranch = repoData.default_branch;
  console.log(`Default branch: ${defaultBranch}\n`);

  const exclusionSet = getExclusionSet();
  if (exclusionSet.size > 0) {
    console.log(
      `Branch exclusion list (${exclusionSet.size}): ${[...exclusionSet].join(", ")}\n`,
    );
  }

  // List all branches (paginated)
  const branches = [];
  for await (const { data } of octokit.paginate.iterator(
    octokit.rest.repos.listBranches,
    { owner, repo, per_page: 100 },
  )) {
    branches.push(...data);
  }

  const nonDefault = branches.filter((b) => b.name !== defaultBranch);
  console.log(
    `Total branches: ${branches.length} (excluding default: ${nonDefault.length})\n`,
  );

  if (nonDefault.length === 0) {
    console.log("No non-default branches to check.");
    return;
  }

  // Stale = not in exclusion list and no open PR. All stale branches are deleted.
  const skippedExcluded = [];
  const skippedOpenPR = [];
  const toDelete = [];

  for (const branch of nonDefault) {
    const name = branch.name;
    if (exclusionSet.has(name)) {
      skippedExcluded.push(name);
      continue;
    }
    const { data: openPRs } = await octokit.rest.pulls.list({
      owner,
      repo,
      state: "open",
      head: `${owner}:${name}`,
      per_page: 1,
    });
    if (openPRs.length > 0) {
      skippedOpenPR.push(name);
    } else {
      toDelete.push(name);
    }
  }

  if (skippedExcluded.length > 0) {
    console.log("Kept (exclusion list):", skippedExcluded.length);
    skippedExcluded.forEach((n) => console.log(`  - ${n}`));
    console.log("");
  }
  if (skippedOpenPR.length > 0) {
    console.log("Kept (has open PR):", skippedOpenPR.length);
    skippedOpenPR.forEach((n) => console.log(`  - ${n}`));
    console.log("");
  }

  console.log(
    "Stale (no open PR, not excluded) — will delete:",
    toDelete.length,
  );
  toDelete.forEach((name) => console.log(`  - ${name}`));
  console.log("");

  // Summary: all branches being kept
  console.log("--- Branches kept (will not delete) ---");
  console.log(`  Default branch: ${defaultBranch}`);
  if (skippedExcluded.length > 0) {
    console.log(`  In exclusion list: ${skippedExcluded.length}`);
    skippedExcluded.forEach((name) => console.log(`    - ${name}`));
  }
  if (skippedOpenPR.length > 0) {
    console.log(`  Have open PR: ${skippedOpenPR.length}`);
    skippedOpenPR.forEach((name) => console.log(`    - ${name}`));
  }
  console.log("");

  if (toDelete.length === 0) {
    console.log("Nothing to delete.");
    return;
  }

  if (DRY_RUN) {
    console.log(
      `[DRY RUN] Would delete ${toDelete.length} branch(es). Run without --dry-run to delete.`,
    );
    return;
  }

  let deleted = 0;
  let failed = 0;
  for (const name of toDelete) {
    try {
      await octokit.rest.git.deleteRef({
        owner,
        repo,
        ref: `heads/${name}`,
      });
      console.log(`Deleted: ${name}`);
      deleted++;
    } catch (err) {
      if (err.status === 403 && /protected branch/i.test(err.message)) {
        console.log(`Skipped (protected): ${name}`);
      } else {
        console.error(`Failed to delete ${name}: ${err.message}`);
        failed++;
      }
    }
  }

  console.log(`\nDone. Deleted: ${deleted}, Failed: ${failed}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
