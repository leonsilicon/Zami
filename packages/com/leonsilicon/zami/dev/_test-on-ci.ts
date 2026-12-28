#!/usr/bin/env node
// Run this checkout's tests on GitHub's Linux runners when the Mac is overloaded, with
// Leon's approval for every run. It needs only Node, git and gh, so it also runs where
// nothing is installed: node packages/com/leonsilicon/zami/dev/_test-on-ci.ts …
import { runTestOnCi } from "#test-on-ci";

process.exitCode = await runTestOnCi(process.argv.slice(2));
