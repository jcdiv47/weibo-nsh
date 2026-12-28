// Posts with Markdown on screen (`fixtures/MarkdownHarness.tsx`): no marks left in the text, and
// mentions, topics and links still links.
import { expect, open, test } from "nsh/test";

test("Markdown shows formatted on the page and in a card, and Weibo's own links stay", async () => {
  const app = await open("./fixtures/MarkdownHarness.tsx");
  await app.waitFor("普通的一条 5*3*2 ^_^ @plain_one");
  const shown = app.texts().join("\n");
  expect(shown).toContain("本周小结");
  expect(shown).toContain("const a = 1;");
  for (const mark of ["**", "# 本周", "~~", "```", "](", "|---"]) expect(shown).not.toContain(mark);
  // Each stays in its line, among the words around it, on the page as in the card.
  expect(shown.match(/这周重点看了 @some_name 的文章，#读书# 的原文在这里/g)?.length).toBe(2);
});

test("a mention and a topic in a formatted post open their pages", async () => {
  const app = await open("./fixtures/MarkdownHarness.tsx");
  await app.waitFor("text:@some_name");
  await app.press("text:@some_name >> nth=0");
  await app.waitFor('{"name":"profile","screenName":"some_name"}');
  await app.press("text:#读书# >> nth=0");
  await app.waitFor('{"name":"topic","topic":"读书"}');
});
