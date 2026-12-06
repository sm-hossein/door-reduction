import { execFileSync } from "node:child_process";

export function getGitProvenance({ cwd = process.cwd(), trackedPaths }) {
  const status = execFileSync(
    "git", ["status", "--porcelain", "--", ...trackedPaths], { cwd, encoding: "utf8" }
  ).trim();
  if (status) {
    throw new Error(`Uncommitted baseline implementation changes:\n${status}`);
  }
  return {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim()
  };
}
