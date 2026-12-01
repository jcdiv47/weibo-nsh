// Unit tests for Weibo group chat parsers (`chatApi.ts`) against WebIM fixtures.
import { expect, test } from "nsh/test";
import {
  mergeGroups,
  parseGroupContacts,
  parseGroupMessages,
  parseJoinedGroups,
  parseSentGroupMessage,
  prevMid,
  splitQuotedMessage,
} from "../chatApi";
import { WeiboChanged } from "../drift";
import chatContacts from "./fixtures/chatContacts.json";
import chatJoinGroups from "./fixtures/chatJoinGroups.json";
import chatMessages from "./fixtures/chatMessages.json";
import chatSendMessage from "./fixtures/chatSendMessage.json";

test("parseGroupContacts filters to groups and normalizes URLs", () => {
  const groups = parseGroupContacts(chatContacts);
  expect(groups.length).toBe(2);
  expect(groups[0]).toEqual({
    id: "4891234567890123",
    name: "Design Fans",
    avatar: "https://tvax2.sinaimg.cn/crop.0.0.180.180/group1.jpg",
    unread: 3,
    lastText: "Check out the new layout [允悲]",
    lastSender: "Alice",
    lastAt: 1796100000000,
    pinned: true,
  });
  expect(groups[1].id).toBe("4891234567890456");
  expect(groups[1].avatar).toBe("https://tvax3.sinaimg.cn/crop.0.0.180.180/group2.jpg");
  expect(groups[1].pinned).toBe(false);
});

test("parseJoinedGroups and mergeGroups combine recent and remaining joined groups", () => {
  const contacts = parseGroupContacts(chatContacts);
  const joined = parseJoinedGroups(chatJoinGroups);
  expect(joined.length).toBe(2);

  const merged = mergeGroups(contacts, joined);
  expect(merged.map((g) => g.id)).toEqual([
    "4891234567890123",
    "4891234567890456",
    "4891234567890999",
  ]);
  expect(merged[0].unread).toBe(3);
  expect(merged[2].name).toBe("Quiet Reading Club");
  expect(merged[2].lastAt).toBeNull();
});

test("parseGroupMessages preserves 64-bit cursor, system flags, media fids, and post links", () => {
  const page = parseGroupMessages(chatMessages, "4891234567890123");
  expect(page.items.length).toBe(3);
  // 64-bit BigInt subtraction without precision loss.
  expect(page.nextMaxMid).toBe("512345678901234499");
  expect(prevMid("512345678901234500")).toBe("512345678901234499");

  const [sys, postMsg, imgMsg] = page.items;
  expect(sys.system).toBe(true);
  expect(sys.text).toBe("Alice joined the group");

  expect(postMsg.system).toBe(false);
  expect(postMsg.senderName).toBe("Alice");
  expect(postMsg.senderAvatar).toBe("https://tvax1.sinaimg.cn/alice.jpg");
  expect(postMsg.links["http://t.cn/A6TestPost"]).toEqual({
    title: "微博正文",
    url: "https://weibo.com/10001/P12345678",
    video: false,
    post: "P12345678",
  });

  expect(imgMsg.mediaType).toBe(1);
  expect(imgMsg.fids).toEqual(["5123456789012999"]);
  expect(imgMsg.senderAvatar).toBe("https://tvax2.sinaimg.cn/bob.jpg");
});

test("parseSentGroupMessage maps response into a GroupMessage", () => {
  const msg = parseSentGroupMessage(chatSendMessage, "4891234567890123", "Hello group!", {
    uid: "99999",
    name: "Me",
    avatar: "https://tvax1.sinaimg.cn/me.jpg",
  });
  expect(msg.id).toBe("512345678901234599");
  expect(msg.fromUid).toBe("99999");
  expect(msg.text).toBe("Hello group!");
  expect(msg.at).toBe(1796100123000);
  expect(msg.system).toBe(false);
});

test("chat parsers throw WeiboChanged when top-level array is missing", () => {
  expect(() => parseGroupContacts({})).toThrow(WeiboChanged);
  expect(() => parseJoinedGroups({})).toThrow(WeiboChanged);
  expect(() => parseGroupMessages({}, "4891234567890123")).toThrow(WeiboChanged);
});

test("splitQuotedMessage separates quoted text from reply body", () => {
  const res = splitQuotedMessage(
    "「昨天发现，豆包已经开始在回答里做广告了。\n第二行内容。」\n- - - - - - - - - - - - - - -\n@DirectionPointer 红果也要等广告了",
  );
  expect(res).toEqual({
    quote: "昨天发现，豆包已经开始在回答里做广告了。\n第二行内容。",
    body: "@DirectionPointer 红果也要等广告了",
  });
  expect(splitQuotedMessage("Regular message without quote")).toBeNull();
});
