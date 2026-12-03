#!/usr/bin/env node
// Build an iOS release from anywhere in the repo.
//
//   vpx _testflight                     upload "(S) Zami" to TestFlight
//   vpx _testflight --app-store         upload "Zami" for App Store submission
//   vpx _testflight --export-only       export a signed .ipa for "Zami"
//
// Needs an App Store Connect API key (ASC_KEY_ID, ASC_ISSUER_ID, and ASC_KEY_PATH or
// ASC_KEY_P8) and one of the team's distribution certificates in the keychain. On
// GitHub Actions it writes the build number to the job summary.
import { appendFileSync } from "node:fs";
import { ascKeyFromEnv, runIosRelease, variantFromArgs } from "#testflight";

const args = process.argv.slice(2);
const appStore = args.includes("--app-store");
const exportOnly = args.includes("--export-only");
if (appStore && exportOnly) throw new Error("Choose either --app-store or --export-only.");
const destination = appStore ? "app-store" : exportOnly ? "export" : "testflight";
const variant = variantFromArgs(args, destination === "testflight" ? "staging" : "production");
const version = await runIosRelease({ key: ascKeyFromEnv(), destination, variant });
if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = {
    testflight: `Uploaded (S) Zami build ${version} to TestFlight.`,
    "app-store": `Uploaded Zami build ${version} to App Store Connect for App Store submission.`,
    export: `Exported the ${variant} build ${version}.`,
  };
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary[destination]}\n`);
}
