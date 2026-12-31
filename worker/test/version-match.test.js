import { describe, expect, it } from "vitest";
import { BUILD_VERSION } from "../src/version.js";
import appJs from "../../docs/app.js?raw";

describe("frontend and backend release versions", () => {
  it("keeps docs/app.js FRONTEND_VERSION equal to worker BUILD_VERSION", () => {
    const match = String(appJs).match(/const FRONTEND_VERSION = "([^"]+)"/);
    expect(match, "docs/app.js should declare FRONTEND_VERSION").toBeTruthy();
    expect(match[1]).toBe(BUILD_VERSION);
  });
});
