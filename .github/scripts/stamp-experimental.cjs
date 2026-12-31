#!/usr/bin/env node
// Turns the checked-out tree into an experimental build: `stamp-experimental.cjs <build-number>`.
//
// The version alone separates the channels in Rust (`EXPERIMENTAL` in maestro-protocol). What it
// cannot reach is Tauri's own config, set here too, so that the app installs beside the stable one
// and updates from its own manifest. Never commit the result to a branch: experimental.yml puts it
// on a commit that only the release tag points to.

const fs = require("fs");
const path = require("path");

const build = process.argv[2];
// 65535 is the most an MSI version field holds, and the MSI bundler refuses a prerelease that is
// not a plain number, which is why the version is `1.5.0-12` and not `1.5.0-experimental.12`.
if (!/^[1-9]\d*$/.test(build ?? "") || Number(build) > 65535) {
  throw new Error("usage: stamp-experimental.cjs <build-number, 1 to 65535>");
}

const root = path.join(__dirname, "../..");
const configPath = path.join(root, "src-tauri/tauri.conf.json");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

if (!/^\d+\.\d+\.\d+$/.test(config.version)) {
  throw new Error(`${config.version} is not a stable version; is it already stamped?`);
}
// The stable version this build contains, not the next one: when the experiment ships, and in which
// release, is not known. Semver orders 1.5.0-12 before 1.5.0, which nothing here compares.
const version = `${config.version}-${build}`;

config.version = version;
config.productName = "Maestro Experimental";
config.mainBinaryName = "maestro-experimental";
config.identifier = "com.maestro.experimental";
config.app.windows[0].title = config.productName;
config.plugins.updater.endpoints = [
  "https://github.com/emdgroup/maestro/releases/download/experimental-channel/latest.json",
];
fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

for (const crate of ["src-tauri", "maestro-server", "maestro-protocol"]) {
  const manifest = path.join(root, crate, "Cargo.toml");
  const before = fs.readFileSync(manifest, "utf8");
  // The first `version` at the start of a line is the package's own.
  const after = before.replace(/^version = ".*"/m, `version = "${version}"`);
  if (after === before) throw new Error(`No package version in ${manifest}`);
  fs.writeFileSync(manifest, after);
}

console.log(version);
