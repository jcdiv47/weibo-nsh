// The short relative times of the meta lines (`format.ts`), in both languages, at each boundary:
// "just now" under a minute, minutes to 59, hours to 23, then the date.
import { setLocale } from "nsh/i18n";
import { expect, test } from "nsh/test";
import { relativeTime, timeAgo } from "../format";

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** `timeAgo` of a moment `ago` ms before NOW, in `lang`. */
function ago(lang: string, ms: number): string {
  setLocale(lang);
  try {
    return timeAgo(NOW - ms, NOW);
  } finally {
    setLocale(null);
  }
}

test("under a minute is just now, also for a time a little ahead of the clock", () => {
  for (const ms of [0, 59 * SECOND, -30 * SECOND]) {
    expect(ago("en", ms)).toBe("just now");
    expect(ago("zh", ms)).toBe("刚刚");
  }
});

test("minutes run from 1 to 59, then hours begin", () => {
  expect(ago("en", MINUTE)).toBe("1m ago");
  expect(ago("zh", MINUTE)).toBe("1分钟前");
  expect(ago("en", 59 * MINUTE + 59 * SECOND)).toBe("59m ago");
  expect(ago("zh", 59 * MINUTE + 59 * SECOND)).toBe("59分钟前");
  expect(ago("en", 60 * MINUTE)).toBe("1h ago");
  expect(ago("zh", 60 * MINUTE)).toBe("1小时前");
});

test("hours run to 23, then the date shows, with the year only when it is not this one", () => {
  expect(ago("en", 23 * HOUR + 59 * MINUTE)).toBe("23h ago");
  expect(ago("zh", 23 * HOUR + 59 * MINUTE)).toBe("23小时前");
  expect(ago("en", 24 * HOUR)).toBe("Nov 18");
  expect(ago("zh", 24 * HOUR)).toBe("11月18日");
  const lastYear = NOW - Date.UTC(2025, 11, 31, 12, 0, 0);
  expect(ago("en", lastYear)).toBe("Dec 31, 2025");
  expect(ago("zh", lastYear)).toBe("2025年12月31日");
});

test("a Weibo date reads the same way, and one it can't read stays as it came", () => {
  setLocale("zh");
  try {
    // 19:55 in Beijing is 11:55 UTC: five minutes before NOW.
    expect(relativeTime("Thu Nov 19 19:55:00 +0800 2026", NOW)).toBe("5分钟前");
    expect(relativeTime("yesterday", NOW)).toBe("yesterday");
  } finally {
    setLocale(null);
  }
});
