import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appDir } from "@-/com.leonsilicon.zami.paths";
import { expect, test } from "vite-plus/test";
import { withoutAndroidSteps } from "#frostline";

const flow = (name: string): string =>
  readFileSync(join(appDir(import.meta.dirname), ".maestro", name), "utf8");

test("drops only the steps that never run on an iPhone", () => {
  const text = flow("advanced-options.yaml");
  const kept = withoutAndroidSteps(text);
  expect(text).toContain("checked:");
  expect(kept).not.toContain("checked:");
  expect(kept).toContain("platform: iOS");
  expect(kept).toContain('assertVisible: "checkbox, checked"');
});

test("leaves other flows as they are", () => {
  for (const name of ["smoke.yaml", "register.yaml", "subflows/launch-app.yaml"]) {
    expect(withoutAndroidSteps(flow(name))).toBe(flow(name));
  }
});
