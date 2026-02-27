#!/usr/bin/env node
/**
 * Delete all local branches that have been merged into any other branch.
 *
 * Usage:
 *   node delete-merged-local-branches.js [path] [--dry-run] [--recurse]
 *
 *   path       Optional. Default: current directory.
 *              - If it's a git repo, that repo only.
 *              - If it's a folder, all git repos inside it (direct children).
 *   --recurse  When path is a folder, also look in subfolders (not just direct children).
 *   --dry-run  List what would be deleted; don't delete.
 *
 * Never deletes: main, master, develop, staging (all other merged branches are deleted).
 */

import { execSync, execFileSync } from "child_process";
import fs from "fs";
import path from "path";

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes("--dry-run");
const RECURSE = argv.includes("--recurse");
const pathArg = argv.filter((a) => !a.startsWith("--"))[0];
const rootPath = path.resolve(pathArg || process.cwd());

function run(cmd, options = {}) {
  return execSync(cmd, { encoding: "utf-8", ...options }).trim();
}

function isGitRepo(dir) {
  const gitPath = path.join(dir, ".git");
  try {
    return fs.existsSync(gitPath);
  } catch {
    return false;
  }
}

function findRepos(inputPath, recurse, depth = 0) {
  const maxDepth = 20;
  const repos = [];
  const stat = fs.statSync(inputPath);
  if (!stat.isDirectory()) return repos;
  if (isGitRepo(inputPath)) return [inputPath];

  const entries = fs.readdirSync(inputPath, { withFileTypes: true });
  for (const ent of entries) {
    if (
      !ent.isDirectory() ||
      ent.name === ".git" ||
      ent.name === "node_modules"
    )
      continue;
    const childPath = path.join(inputPath, ent.name);
    if (isGitRepo(childPath)) {
      repos.push(childPath);
    } else if (recurse && depth < maxDepth) {
      repos.push(...findRepos(childPath, true, depth + 1));
    }
  }
  return repos;
}

function getAllBranches(cwd) {
  const out = run("git branch", { cwd });
  if (!out) return [];
  return out
    .split("\n")
    .map((line) => line.replace(/^\*?\s+/, "").trim())
    .filter(Boolean);
}

function getBranchesMergedInto(cwd, ref) {
  const out = execFileSync("git", ["branch", "--merged", ref], {
    cwd,
    encoding: "utf-8",
  }).trim();
  if (!out) return [];
  return out
    .split("\n")
    .map((line) => line.replace(/^\*?\s+/, "").trim())
    .filter(Boolean);
}

function processRepo(repoPath) {
  const cwd = repoPath;
  const repoName = path.basename(repoPath);

  try {
    run("git rev-parse --git-dir", { cwd, stdio: "pipe" });
  } catch {
    return { repoName, error: "Not a git repository", deleted: 0, failed: 0 };
  }

  const allBranches = getAllBranches(cwd);
  const keep = new Set(["main", "master", "develop", "staging"]);
  const toDelete = [];

  for (const branch of allBranches) {
    if (keep.has(branch)) continue;
    for (const ref of allBranches) {
      if (ref === branch) continue;
      const mergedIntoRef = getBranchesMergedInto(cwd, ref);
      if (mergedIntoRef.includes(branch)) {
        toDelete.push(branch);
        break;
      }
    }
  }

  if (toDelete.length === 0) {
    return { repoName, toDelete: [], deleted: 0, failed: 0 };
  }

  let deleted = 0;
  let failed = 0;

  if (!DRY_RUN) {
    for (const branch of toDelete) {
      try {
        execFileSync("git", ["branch", "-d", branch], {
          cwd,
          encoding: "utf-8",
          stdio: "pipe",
        });
        deleted++;
      } catch (err) {
        failed++;
      }
    }
  }

  return { repoName, toDelete, deleted, failed };
}

function main() {
  if (!fs.existsSync(rootPath)) {
    console.error(`Error: Path does not exist: ${rootPath}`);
    process.exit(1);
  }

  const repos = findRepos(rootPath, RECURSE);
  if (repos.length === 0) {
    console.error(
      isGitRepo(rootPath)
        ? `Error: Not a git repository: ${rootPath}`
        : `Error: No git repositories found under ${rootPath}`,
    );
    process.exit(1);
  }

  console.log(`Found ${repos.length} repo(s) under ${rootPath}`);
  if (DRY_RUN) console.log("[DRY RUN] No branches will be deleted.\n");

  let totalDeleted = 0;
  let totalFailed = 0;

  for (const repoPath of repos) {
    const result = processRepo(repoPath);
    const { repoName, toDelete, deleted, failed, error } = result;

    if (error) {
      console.log(`\n${repoName}: ${error}`);
      continue;
    }

    if (toDelete.length === 0) {
      console.log(`\n${repoName}: no merged branches to delete`);
      continue;
    }

    console.log(`\n${repoName}`);
    console.log(`  Merged branches to delete: ${toDelete.length}`);
    toDelete.forEach((b) => console.log(`    - ${b}`));

    if (DRY_RUN) {
      console.log(`  [DRY RUN] Would delete ${toDelete.length} branch(es)`);
    } else {
      console.log(`  Deleted: ${deleted}, Failed: ${failed}`);
      totalDeleted += deleted;
      totalFailed += failed;
    }
  }

  if (repos.length > 1 && !DRY_RUN) {
    console.log(
      `\n--- Total: ${totalDeleted} deleted, ${totalFailed} failed ---`,
    );
  }
}

main();
