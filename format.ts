// Weibo's dates (`"Tue Nov 19 10:00:00 +0800 2026"`) as a short relative time, and counts, in the
// language the app shows (`meta.lang` of `locales/`: the one `t` picked).
import { t } from "nsh/i18n";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const chinese = () => t("meta.lang") === "zh";

export function parseWeiboDate(s: string): number | null {
  const m = /^\w{3} (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2}) (\d{4})$/.exec(s);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]);
  if (month < 0) return null;
  const offset = (m[6] === "-" ? -1 : 1) * (Number(m[7]) * 60 + Number(m[8]));
  return Date.UTC(Number(m[9]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])) - offset * 60_000;
}

export function relativeTime(s: string, now = Date.now()): string {
  const time = parseWeiboDate(s);
  return time === null ? s : timeAgo(time, now);
}

// One `Intl.RelativeTimeFormat` per language, made on first use: lists format a time per row.
// Its narrow style is the compact one ("5m ago", "5分钟前", the same text Weibo's own app shows in
// Chinese).
const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();
function relativeFormat(lang: string): Intl.RelativeTimeFormat {
  let f = relativeFormats.get(lang);
  if (!f) relativeFormats.set(lang, (f = new Intl.RelativeTimeFormat(lang, { style: "narrow", numeric: "always" })));
  return f;
}

/** A moment (ms since the epoch) as a short relative time: "just now", "5m ago", "3h ago", then
 * the date, "Nov 19" ("刚刚", "5分钟前", "3小时前", "11月19日"). */
export function timeAgo(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  // Intl's word for this is "now" (现在); Weibo's is "just now" (刚刚), so it stays the app's own.
  if (minutes < 1) return t("time.just_now");
  // In the language `t` shows rather than `locale()`'s, which Intl would take by itself: a language
  // the app has no translations for would put its own words in an English or Chinese line.
  const lang = t("meta.lang");
  if (minutes < 60) return relativeFormat(lang).format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relativeFormat(lang).format(-hours, "hour");
  // The date on the device's calendar, as `fullTime` shows it: a post at 00:30 in Beijing is that
  // day's there, not the day before's, as it would be in UTC.
  const d = new Date(time);
  const year = d.getFullYear();
  const sameYear = year === new Date(now).getFullYear();
  if (chinese()) return `${sameYear ? "" : `${year}年`}${d.getMonth() + 1}月${d.getDate()}日`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${sameYear ? "" : `, ${year}`}`;
}

/** A Weibo date as a full local date and time to the minute: "2026-11-18 09:41". */
export function fullTime(s: string): string {
  const time = parseWeiboDate(s);
  if (time === null) return s;
  const d = new Date(time);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** A month (1 to 12) as a heading: "11月", "2025年11月"; "November", "November 2025" (the year
 * only when it is not this one). */
export function monthLabel(year: number, month: number, now = Date.now()): string {
  const sameYear = year === new Date(now).getFullYear();
  if (chinese()) return `${sameYear ? "" : `${year}年`}${month}月`;
  return `${MONTH_NAMES[month - 1]}${sameYear ? "" : ` ${year}`}`;
}

// One decimal, without a trailing ".0".
const short = (n: number) => n.toFixed(1).replace(/\.0$/, "");

/** A count as Weibo shows it: 万 / 亿 in Chinese, K / M / B in English (from ten thousand up, as Weibo). */
export function count(n: number): string {
  if (chinese()) {
    if (n >= 100_000_000) return `${short(n / 100_000_000)}亿`;
    if (n >= 10_000) return `${short(n / 10_000)}万`;
    return String(n);
  }
  if (n >= 1_000_000_000) return `${short(n / 1_000_000_000)}B`;
  if (n >= 1_000_000) return `${short(n / 1_000_000)}M`;
  if (n >= 10_000) return `${short(n / 1_000)}K`;
  return n.toLocaleString("en-US");
}
