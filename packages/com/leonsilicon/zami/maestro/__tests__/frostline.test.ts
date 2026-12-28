import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appDir } from "@-/com.leonsilicon.zami.paths";
import { expect, test } from "vite-plus/test";
import { flowForFrostline } from "#frostline";

const flow = (name: string): string =>
  readFileSync(join(appDir(import.meta.dirname), ".maestro", name), "utf8");

test("drops only the steps that never run on an iPhone", () => {
  const text = flow("advanced-options.yaml");
  const kept = flowForFrostline(text);
  expect(text).toContain("checked:");
  expect(kept).not.toContain("checked:");
  expect(kept).toContain("platform: iOS");
  expect(kept).toContain('assertVisible: "checkbox, checked"');
});

test("drops the tap option Frostline refuses, and keeps the taps", () => {
  for (const name of ["advanced-options.yaml", "register.yaml"]) {
    expect(flow(name)).toContain("retryTapIfNoChange");
    expect(flowForFrostline(flow(name))).not.toContain("retryTapIfNoChange");
  }
  expect(flowForFrostline(flow("register.yaml"))).toContain('- tapOn:\n    text: "Register"\n- ');
  expect(flowForFrostline(flow("advanced-options.yaml"))).toContain(
    '- tapOn: { text: "Use sliding sync.*" }',
  );
});

test("leaves other flows as they are", () => {
  for (const name of ["smoke.yaml", "subflows/launch-app.yaml"]) {
    expect(flowForFrostline(flow(name))).toBe(flow(name));
  }
});
