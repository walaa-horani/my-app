#!/usr/bin/env node
// PreToolUse hook: block git commit/push/merge while on main, and pushes targeting main.
// Exit 2 + stderr = block. Exit 0 = no objection.
import { execFileSync } from "node:child_process";

const PROTECTED = new Set(["main", "master"]);
const GIT_WRITE = /\bgit\b(?:\s+(?:-C|-c)\s+\S+|\s+--?[\w-]+(?:=\S+)?)*\s+(commit|push|merge)\b/;

let raw = "";
for await (const chunk of process.stdin) raw += chunk;

let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}

const command = input?.tool_input?.command ?? "";
const segments = command.split(/&&|\|\||;|\||\n/);
const hits = segments.map((s) => s.match(GIT_WRITE)).filter(Boolean);
if (hits.length === 0) process.exit(0);

const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
let branch = "";
try {
  // symbolic-ref works before the first commit too
  branch = execFileSync("git", ["symbolic-ref", "--short", "HEAD"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch {
  // not a git repo or detached HEAD: only the push-target check applies
}

const block = (msg) => {
  process.stderr.write(
    `Blocked: ${msg}\nCreate a feature branch first: git switch -c feat/<short-name>\n` +
      "Never commit to, push to, or merge into main.\n",
  );
  process.exit(2);
};

if (PROTECTED.has(branch)) {
  block(`'git ${hits[0][1]}' on protected branch '${branch}'.`);
}

for (const seg of segments) {
  const m = seg.match(GIT_WRITE);
  if (m && m[1] === "push" && /(?:\s|:)(?:refs\/heads\/)?(main|master)(?=\s|$)/.test(seg.slice(m.index + m[0].length))) {
    block("push targeting main.");
  }
}

process.exit(0);
