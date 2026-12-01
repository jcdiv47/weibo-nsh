// Weibo's WebIM group chat endpoints (`https://api.weibo.com/webim/...`), mapped to the fields
// the group list and chat screens show. Every response goes through a `parse...` function checked
// with `drift.ts` so field renames surface cleanly instead of blanking a screen.
import { type Link, postIdOf } from "./api";
import { chatGet, chatPost } from "./bridge";
import { items, list, shapes } from "./drift";
import { parseWeiboDate } from "./format";

export interface GroupChat {
  id: string;
  name: string;
  avatar: string;
  unread: number;
  lastText: string;
  lastSender: string;
  /** Milliseconds since the epoch of the latest message, if known. */
  lastAt: number | null;
  pinned: boolean;
  memberCount?: number;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  fromUid: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  /** Milliseconds since the epoch. */
  at: number;
  /** Weibo WebIM media_type: 0 text, 1 image, 2 audio, 5 file, 10 video, etc. */
  mediaType: number;
  /** Event/message type & sub_type from Weibo WebIM. */
  type: number;
  subType: number;
  /** True for group notices (join, leave, rename, recall, bulletin). */
  system: boolean;
  /** Short links (`http://t.cn/...`) extracted from `url_objects`, for `RichText`. */
  links: Record<string, Link>;
  /** Attachment file IDs (`fids`) when the message carries private media (`msget`). */
  fids: string[];
}

export interface GroupMessagePage {
  items: GroupMessage[];
  /** Pass as `max_mid` to load older messages; `null` when no earlier page can be requested. */
  nextMaxMid: string | null;
}

const https = (url: unknown): string => {
  if (typeof url !== "string" || !url) return "";
  if (url.startsWith("//")) return `https:${url}`;
  return url.replace(/^http:\/\//i, "https://");
};

const strId = (v: unknown): string => (v === undefined || v === null ? "" : String(v));

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Parses a WebIM timestamp: unix seconds, unix milliseconds, or a Weibo RFC-style date string. */
function parseChatTime(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "string" && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) return asNum < 1e12 ? asNum * 1000 : asNum;
    const weibo = parseWeiboDate(raw);
    if (weibo !== null) return weibo;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Subtracts 1 from a numeric string ID without losing precision on 64-bit Weibo message IDs. */
export function prevMid(id: string): string | null {
  const trimmed = id.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    const prev = BigInt(trimmed) - 1n;
    return prev > 0n ? prev.toString() : null;
  } catch {
    return null;
  }
}

function isGroupContact(user: any): boolean {
  if (!user || typeof user !== "object") return false;
  if (num(user.type) === 2) return true;
  const id = strId(user.id);
  return /^\d{15,}$/.test(id);
}

function extractLinks(rawObjects: unknown): Record<string, Link> {
  const out: Record<string, Link> = {};
  if (!Array.isArray(rawObjects)) return out;
  for (const entry of rawObjects) {
    if (!entry || typeof entry !== "object") continue;
    const info = (entry as any).info ?? entry;
    const shortUrl = typeof info.url_short === "string" ? info.url_short : "";
    if (!shortUrl) continue;
    const longUrl = typeof info.url_long === "string" && info.url_long ? info.url_long : shortUrl;
    const obj = (entry as any).object?.object;
    const title =
      (typeof info.title === "string" && info.title) ||
      (typeof obj?.display_name === "string" && obj.display_name) ||
      (typeof obj?.summary === "string" && obj.summary.slice(0, 32)) ||
      "网页链接";
    const post = postIdOf(longUrl) ?? postIdOf(shortUrl);
    out[shortUrl] = { title, url: longUrl, video: false, ...(post ? { post } : {}) };
  }
  return out;
}

/**
 * Matches Weibo's `checktype` rule in `pcweibochat`:
 * - Regular group messages carry `type === 0` or `type === 321 && sub_type === 0` (and `dm_type !== 9`).
 * - System notices (join, leave, recall, bulletin, etc.) have `sub_type === 101`, `type !== 321`
 *   (when non-zero), `sub_type > 0`, `dm_type === 9`, or no sender UID (`0`).
 */
function isSystemMessage(fromUid: string, type: number, subType: number, dmType: number): boolean {
  if (!fromUid || fromUid === "0") return true;
  if (subType === 101) return true;
  if (type !== 0) {
    if (type !== 321) return true;
    if (subType > 0) return true;
    if (dmType === 9 && subType === 0) return true;
  }
  return false;
}

const QUOTE_RE = /^「([\s\S]+?)」[ \t]*\r?\n[ \t]*(?:-[ \t]*){5,}\r?\n([\s\S]+)$/;

/**
 * Splits a Weibo quoted group-chat reply (`「quoted」\n- - - - - - - - - - - - - - -\nreply`)
 * into its quoted text and reply body, or returns `null` for a regular message.
 */
export function splitQuotedMessage(text: string): { quote: string; body: string } | null {
  const m = QUOTE_RE.exec(text.trim());
  if (!m) return null;
  const quote = m[1].trim();
  const body = m[2].trim();
  if (!quote || !body) return null;
  return { quote, body };
}

/** Parses `/webim/2/direct_messages/contacts.json`, keeping only group chat conversations. */
export function parseGroupContacts(raw: unknown): GroupChat[] {
  const endpoint = "/webim/2/direct_messages/contacts.json";
  const all = list(endpoint, raw, "contacts");
  const rawGroups = all.filter((c: any) => isGroupContact(c?.user));
  const valid = items(endpoint, rawGroups, shapes.groupContact);
  return valid.map((c: any) => {
    const u = c.user ?? {};
    const m = c.message ?? {};
    const id = strId(u.id);
    const name = String(u.name || u.screen_name || id);
    const avatar = https(u.round_avatar_large || u.avatar_large || u.round_profile_image_url || u.profile_image_url);
    const lastAt = parseChatTime(m.created_at) ?? parseChatTime(m.time);
    return {
      id,
      name,
      avatar,
      unread: Math.max(0, num(c.unread_count)),
      lastText: typeof m.text === "string" ? m.text : typeof m.content === "string" ? m.content : "",
      lastSender: typeof m.sender_screen_name === "string" ? m.sender_screen_name : "",
      lastAt,
      pinned: Boolean(u.is_top_user),
    };
  });
}

/** Parses `/webim/groupchat/query_join_groups.json`. */
export function parseJoinedGroups(raw: unknown): GroupChat[] {
  const endpoint = "/webim/groupchat/query_join_groups.json";
  const rawGroups = list(endpoint, raw, "join_groups");
  const valid = items(endpoint, rawGroups, shapes.joinedGroup);
  return valid.map((g: any) => {
    const id = strId(g.id);
    return {
      id,
      name: String(g.name || g.system_name || id),
      avatar: https(g.round_avatar_s || g.round_avatar || g.avatar_s || g.avatar),
      unread: 0,
      lastText: "",
      lastSender: "",
      lastAt: null,
      pinned: false,
      ...(g.member_count != null ? { memberCount: num(g.member_count) } : {}),
    };
  });
}

/**
 * Merges recent group conversations (`contacts.json`) with all joined groups (`query_join_groups.json`):
 * recent conversations keep their unread counts and last message previews, while joined groups not
 * in the recent list are appended at the end.
 */
export function mergeGroups(contacts: GroupChat[], joined: GroupChat[]): GroupChat[] {
  const byId = new Map<string, GroupChat>();
  for (const g of contacts) byId.set(g.id, g);
  for (const g of joined) {
    const existing = byId.get(g.id);
    if (!existing) {
      byId.set(g.id, g);
    } else if (!existing.avatar && g.avatar) {
      byId.set(g.id, { ...existing, avatar: g.avatar });
    }
  }
  return [...byId.values()].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const at = a.lastAt ?? -1;
    const bt = b.lastAt ?? -1;
    if (at !== bt) return bt - at;
    return a.name.localeCompare(b.name);
  });
}

/** Parses `/webim/groupchat/query_messages.json` into chronological (oldest → newest) messages. */
export function parseGroupMessages(raw: unknown, groupId: string): GroupMessagePage {
  const endpoint = "/webim/groupchat/query_messages.json";
  const rawMessages = list(endpoint, raw, "messages");
  const valid = items(endpoint, rawMessages, shapes.groupMessage);
  const parsed: GroupMessage[] = valid.map((m: any) => {
    const id = strId(m.id ?? m.mid);
    const fromUid = strId(m.from_uid ?? m.from_user?.id);
    const fromUser = m.from_user ?? {};
    const senderName = String(fromUser.screen_name || fromUser.name || fromUid);
    const senderAvatar = https(fromUser.avatar_large || fromUser.profile_image_url);
    const text = typeof m.content === "string" ? m.content : typeof m.text === "string" ? m.text : "";
    const at = parseChatTime(m.time) ?? parseChatTime(m.created_at) ?? 0;
    const mediaType = num(m.media_type);
    const type = num(m.type);
    const subType = num(m.sub_type);
    const dmType = num(m.dm_type);
    const fids = Array.isArray(m.fids) ? m.fids.map(strId).filter(Boolean) : [];
    return {
      id,
      groupId,
      fromUid,
      senderName,
      senderAvatar,
      text,
      at,
      mediaType,
      type,
      subType,
      system: isSystemMessage(fromUid, type, subType, dmType),
      links: extractLinks(m.url_objects),
      fids,
    };
  });
  parsed.sort((a, b) => (a.at !== b.at ? a.at - b.at : a.id.localeCompare(b.id)));
  const oldest = parsed[0];
  return {
    items: parsed,
    nextMaxMid: oldest ? prevMid(oldest.id) : null,
  };
}

/** Parses the answer of `POST /webim/groupchat/send_message.json` into a `GroupMessage`. */
export function parseSentGroupMessage(
  raw: unknown,
  groupId: string,
  fallbackText: string,
  me: { uid: string; name: string; avatar: string },
): GroupMessage {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const id = strId(m.mid ?? m.id) || `local-${Date.now()}`;
  const text = typeof m.content === "string" ? m.content : fallbackText;
  const at = parseChatTime(m.time) ?? Date.now();
  return {
    id,
    groupId,
    fromUid: strId(m.from_uid) || me.uid,
    senderName: me.name,
    senderAvatar: me.avatar,
    text,
    at,
    mediaType: num(m.media_type),
    type: num(m.type),
    subType: num(m.sub_type),
    system: false,
    links: extractLinks(m.url_objects),
    fids: [],
  };
}

/** Lists the user's group chats, combining recent conversations (unread counts, previews) with all joined groups. */
export async function groupChats(): Promise<GroupChat[]> {
  const [contactsRes, joinedRes] = await Promise.allSettled([
    chatGet(
      "/webim/2/direct_messages/contacts.json?special_source=3&add_virtual_user=3,4&is_include_group=0&need_back=0,0&is_include_folder=0&count=50",
    ),
    chatGet("/webim/groupchat/query_join_groups.json"),
  ]);
  if (contactsRes.status === "rejected" && joinedRes.status === "rejected") {
    throw contactsRes.reason;
  }
  const contacts = contactsRes.status === "fulfilled" ? parseGroupContacts(contactsRes.value) : [];
  const joined = joinedRes.status === "fulfilled" ? parseJoinedGroups(joinedRes.value) : [];
  return mergeGroups(contacts, joined);
}

/** Fetches one page of messages for `groupId`, oldest to newest. Pass `maxMid` for earlier pages. */
export async function groupMessages(groupId: string, maxMid?: string | null, count = 20): Promise<GroupMessagePage> {
  const qs = new URLSearchParams({
    convert_emoji: "1",
    query_sender: "1",
    id: groupId,
    count: String(count),
    max_mid: maxMid || "0",
  });
  const raw = await chatGet(`/webim/groupchat/query_messages.json?${qs.toString()}`);
  return parseGroupMessages(raw, groupId);
}

/** Sends a plain-text message to `groupId`. */
export async function sendGroupMessage(
  groupId: string,
  content: string,
  me: { uid: string; name: string; avatar: string },
): Promise<GroupMessage> {
  const raw = await chatPost("/webim/groupchat/send_message.json", {
    id: groupId,
    content,
    media_type: "0",
    is_encoded: "0",
    annotations: JSON.stringify({ webchat: 1 }),
  });
  return parseSentGroupMessage(raw, groupId, content, me);
}

/** Clears the unread badge for `groupId`. */
export async function clearGroupUnread(groupId: string): Promise<void> {
  await chatPost("/webim/groupchat/clear_unread.json", { id: groupId }).catch(() => {});
}
