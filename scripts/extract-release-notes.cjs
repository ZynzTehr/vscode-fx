#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function parseArgs(argv) {
  const result = {
    version: "",
    tag: "",
    changelog: path.join(__dirname, "..", "CHANGELOG.md"),
    packageJson: path.join(__dirname, "..", "package.json"),
    out: "",
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--version" && argv[i + 1]) {
      result.version = argv[++i];
    } else if (arg === "--tag" && argv[i + 1]) {
      result.tag = argv[++i];
    } else if (arg === "--changelog" && argv[i + 1]) {
      result.changelog = argv[++i];
    } else if (arg === "--package-json" && argv[i + 1]) {
      result.packageJson = argv[++i];
    } else if (arg === "--out" && argv[i + 1]) {
      result.out = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return result;
}

function normalizeTag(tag) {
  const trimmed = String(tag || "").trim();
  return trimmed.startsWith("refs/tags/") ? trimmed.slice("refs/tags/".length) : trimmed;
}

function extractReleaseNotes(changelogText, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRe = new RegExp(`^##\\s+${escaped}(?:\\s+-\\s+.*)?\\s*$`, "m");
  const match = headingRe.exec(changelogText);
  if (!match) {
    throw new Error(`CHANGELOG.md does not contain a section heading for version ${version}`);
  }

  const start = match.index + match[0].length;
  const rest = changelogText.slice(start);
  const nextHeading = /^##\s+/m.exec(rest);
  const body = (nextHeading ? rest.slice(0, nextHeading.index) : rest).trim();

  if (!body) {
    throw new Error(`CHANGELOG.md section for version ${version} is empty`);
  }

  return body + "\n";
}

function resolveReleaseVersion(packageJsonPath, requestedVersion, requestedTag) {
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
  const pkgVersion = String(pkg.version || "").trim();
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkgVersion)) {
    throw new Error(`Invalid package.json version: ${pkgVersion}`);
  }

  const version = requestedVersion ? requestedVersion.trim() : pkgVersion;
  if (version !== pkgVersion) {
    throw new Error(`Requested version (${version}) does not match package.json (${pkgVersion})`);
  }

  if (requestedTag) {
    const tag = normalizeTag(requestedTag);
    const expectedTag = `v${pkgVersion}`;
    if (tag !== expectedTag) {
      throw new Error(`Git tag (${tag}) does not match package.json version (${expectedTag})`);
    }
  }

  return pkgVersion;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const version = resolveReleaseVersion(args.packageJson, args.version, args.tag);
  const changelogText = fs.readFileSync(args.changelog, "utf8");
  const notes = extractReleaseNotes(changelogText, version);

  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, notes, "utf8");
  } else {
    process.stdout.write(notes);
  }

  return { version, notes };
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

module.exports = {
  extractReleaseNotes,
  normalizeTag,
  parseArgs,
  resolveReleaseVersion,
};
