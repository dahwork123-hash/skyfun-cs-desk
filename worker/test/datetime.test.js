import { describe, expect, it } from "vitest";
import appJs from "../../docs/app.js?raw";

function loadFormatDeskDateTime() {
  const src = String(appJs);
  const start = src.indexOf("const DESK_TIME_ZONE");
  const end = src.indexOf("function clock(");
  if (start < 0 || end < 0 || end <= start) {
    throw new Error("docs/app.js should declare formatDeskDateTime before clock()");
  }
  return new Function(`${src.slice(start, end)}\nreturn formatDeskDateTime;`)();
}

const formatDeskDateTime = loadFormatDeskDateTime();

describe("formatDeskDateTime", () => {
  const now = Date.parse("2026-12-31T04:00:00.000Z"); // 12:00 Asia/Taipei

  it("shows month/day and time for the current Taipei year", () => {
    const at = Date.parse("2026-12-31T01:02:00.000Z"); // 09:02 Asia/Taipei
    expect(formatDeskDateTime(at, now)).toBe("12/31 09:02");
  });

  it("includes the year for timestamps outside the current Taipei year", () => {
    const at = Date.parse("2025-12-31T01:02:00.000Z"); // 09:02 Asia/Taipei
    expect(formatDeskDateTime(at, now)).toBe("2025/12/31 09:02");
  });

  it("uses Asia/Taipei rather than UTC for the calendar day", () => {
    const at = Date.parse("2026-12-30T16:30:00.000Z"); // 00:30 on 12/31 in Taipei
    expect(formatDeskDateTime(at, now)).toBe("12/31 00:30");
  });

  it("treats Taipei New Year as the current year even when UTC is still last year", () => {
    const taipeiNewYear = Date.parse("2025-12-31T16:15:00.000Z"); // 00:15 on 2026/01/01 Taipei
    expect(formatDeskDateTime(taipeiNewYear, now)).toBe("01/01 00:15");
  });

  it("returns an em dash for missing or invalid values", () => {
    expect(formatDeskDateTime(null, now)).toBe("—");
    expect(formatDeskDateTime("", now)).toBe("—");
    expect(formatDeskDateTime("not-a-date", now)).toBe("—");
  });
});
