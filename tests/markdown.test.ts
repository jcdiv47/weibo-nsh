// Markdown in post text: what reads as it, and what people type that must not.
import { expect, test } from "nsh/test";
import { flatten, parseMarkdown } from "../markdown";

const text = (s: string) => ({ type: "text", text: s });
const strong = (s: string) => ({ type: "strong", content: [text(s)] });
const inline = (s: string, cut = false) => {
  const block = parseMarkdown(s, cut)?.blocks[0];
  return block?.type === "paragraph" ? block.content : undefined;
};
const kinds = (s: string) => parseMarkdown(s)?.blocks.map((b) => b.type);

test("text without Markdown is left alone", () => {
  for (const s of [
    "今天天气不错\n\n\n出去走走 http://t.cn/A6abc",
    "#话题# @some_name_ 和 @_b_ 你好[允悲]",
    "5*3*2=30，傻*玩意和傻*东西",
    "f**k this s**t, f***ing",
    "(*^_^*) ^_^ 哈哈 ^_^ T_T",
    "哈哈~~~~来了~~~~ 好~~来了~~走",
    "~~~\n分割\n~~~",
    ">_< 好累",
    "标题\n====\n正文",
    "一\n-\n二",
    "    缩进的一段\n\t又一段",
    "[允悲](笑)",
    "[注]: http://t.cn/A6abc",
    "```\n没有结束",
    "# 话题 # 正文",
    "a_b@c.com www.foo_bar.com",
    "<b>a</b> $1 和 $2 | 3",
  ]) {
    expect([s, parseMarkdown(s)]).toEqual([s, null]);
  }
});

test("bold, also beside Chinese text and punctuation", () => {
  expect(inline("这是**重点**内容")).toEqual([text("这是"), strong("重点"), text("内容")]);
  expect(inline("**涨幅：**5%")).toEqual([strong("涨幅："), text("5%")]);
  expect(inline("**“引用”** 完")).toEqual([strong("“引用”"), text(" 完")]);
});

test("line breaks stay", () => {
  expect(inline("**一**\n二\n三")).toEqual([strong("一"), { type: "break" }, text("二"), { type: "break" }, text("三")]);
});

test("mentions, topics, emoticons and addresses come through whole", () => {
  expect(inline("**看** @_a_b_ #一*二*三# [允悲] http://t.cn/A6abc。")).toEqual([
    strong("看"),
    text(" @_a_b_ #一*二*三# [允悲] http://t.cn/A6abc。"),
  ]);
  expect(inline("**@some_name**")).toEqual([strong("@some_name")]);
  expect(inline("`@a *b*`")).toEqual([{ type: "code", code: "@a *b*" }]);
});

test("a named link keeps its short link", () => {
  expect(inline("[原文](http://t.cn/A6abc)")).toEqual([{ type: "link", url: "http://t.cn/A6abc", content: [text("原文")] }]);
});

test("blocks", () => {
  expect(kinds("# 标题\n正文\n\n- 一\n- 二\n\n> 引用\n\n```js\nlet a = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |")).toEqual([
    "heading",
    "paragraph",
    "list",
    "blockquote",
    "codeBlock",
    "table",
  ]);
  // Dashes under a line are a line, and do not make it a heading.
  expect(kinds("上\n---\n下")).toEqual(["paragraph", "rule", "paragraph"]);
  expect(kinds("## #话题# 标题 ##")).toEqual(["heading"]);
});

test("code is not touched", () => {
  const block = parseMarkdown("```\na*b*c @x #y#\n\n    d_e_\n```")?.blocks[0];
  expect(block?.type === "codeBlock" && block.code).toBe("a*b*c @x #y#\n\n    d_e_");
});

test("a cut post's open bold shows as bold", () => {
  expect(inline("这是**重点...", true)).toEqual([text("这是"), strong("重点...")]);
});

test("a card's one run of text keeps bold, markers and cells", () => {
  const run = (s: string) => flatten(parseMarkdown(s)!);
  const written = (s: string) =>
    run(s)
      .map((n) => (n.type === "text" ? n.text : n.type === "strong" ? "<b>" : n.type === "code" ? n.code : "\n"))
      .join("");
  expect(written("# 标题\n正文\n\n下段")).toBe("<b>\n正文\n\n下段");
  expect(written("3. 一\n4. 二\n   - 三")).toBe("3. 一\n4. 二\n\u2003• 三");
  expect(written("- [x] 一\n- [ ] 二")).toBe("☑ 一\n☐ 二");
  expect(written("| a | b |\n|---|---|\n| 1 | 2 |")).toBe("a | b\n1 | 2");
});
