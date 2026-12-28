// Markdown in post text (headings, bold, lists, quotes, code, tables, links), read by NSH's own
// parser. Weibo's text is not written as Markdown, though: a line break is a line break, `#topic#`
// and `@some_name_` are Weibo's, and people type `5*3*2`, `f**k`, `^_^` and `~~` meaning none of
// it. So the text is made safe for the parser first, and text that holds no Markdown is left alone:
// it shows as it always has.
import { TextView } from "nsh/base";
import type { MarkdownOptions, TextViewBlock, TextViewDocument, TextViewInline } from "nsh/base";
import { segments } from "./segments";

const OPTIONS: MarkdownOptions = { math: false, html: false, images: false };

/** Whether the text could hold Markdown at all: most posts don't, and needn't be parsed. */
const HINT = /[*_`|]|~~|\]\(|^[ \t]*(?:>|#{1,6}[ \t]|[-+][ \t]|-{3,}[ \t]*$|\d{1,9}[.)][ \t])/m;

// Mentions and topics go through the parser as one private-use character each, so that nothing in
// them reads as Markdown.
const HELD_FIRST = 0xe000;
const HELD_COUNT = 0x1000;
const HELD = /[\ue000-\uefff]/g;

const LETTER = /[\p{L}\p{N}\ue000-\uefff]/u;
const ASCII_WORD = /[A-Za-z0-9]/;

const CODE_SPAN = /((?<!`)(`+)(?!`).*?(?<!`)\2(?!`))/;
/** Code spans, escapes, and the runs of characters that may be emphasis. */
const MARKS = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|\\.|\*+|_+|~{2,}/g;

const escapeAll = (run: string) => run.replace(/./g, "\\$&");

/** Escapes the `*`, `_` and `~` that people type for themselves. */
const escapeMarks = (line: string) =>
  line.replace(MARKS, (run, _ticks, at: number) => {
    if (run[0] === "`" || run[0] === "\\") return run;
    const before = line[at - 1] ?? "";
    const after = line[at + run.length] ?? "";
    const inWord = LETTER.test(before) && LETTER.test(after);
    // "哈哈~~~~", "好~~来了~~走": drawn-out sounds. Struck-through text would say the opposite.
    if (run[0] === "~") return run.length > 2 || inWord ? escapeAll(run) : run;
    // "5*3*2", "傻*" and "(*^_^*)".
    if (run.length === 1) return inWord || (!LETTER.test(before) && !LETTER.test(after)) ? escapeAll(run) : run;
    // "f**k". Beside Chinese, `**` is bold: Chinese has no spaces to set it apart with.
    if (run.length === 2) return ASCII_WORD.test(before) && ASCII_WORD.test(after) ? escapeAll(run) : run;
    return inWord ? escapeAll(run) : run;
  });

const FENCE = /^ {0,3}(`{3,})[^`]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const LIST_ITEM = /^[ \t]*(?:>[ \t]*)*(?:[-+*]|\d{1,9}[.)])[ \t]+/;
const HEADING = /^ {0,3}(?:>[ \t]*)*#{1,6}[ \t]+/;

/** The text as the parser should read it. `held`: what its private-use characters stand for. */
function prepare(text: string, cut: boolean): { source: string; held: string[] } {
  const held: string[] = [];
  const hold = (plain: string) =>
    segments(plain)
      .map((s) => {
        if (typeof s === "string") return s;
        if ("url" in s) return s.url;
        const token = "topic" in s ? s.topic : `@${s.mention}`;
        if (held.length === HELD_COUNT) return token;
        held.push(token);
        return String.fromCharCode(HELD_FIRST + held.length - 1);
      })
      .join("");
  // Splitting by a pattern with two groups gives the plain text, then the code span, then its ticks.
  const holdLine = (line: string) =>
    line
      .split(CODE_SPAN)
      .map((part, i) => (i % 3 === 0 ? hold(part) : i % 3 === 1 ? part : ""))
      .join("");

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let fence = "";
  let inList = false;
  const closes = (line: string, ticks: string) => {
    const end = line.trim();
    return end.length >= ticks.length && /^`+$/.test(end);
  };
  lines.forEach((raw, i) => {
    if (fence) {
      if (closes(raw, fence)) fence = "";
      out.push(raw);
      return;
    }
    const opening = FENCE.exec(raw)?.[1];
    if (opening) {
      // A fence nothing closes would make code of the rest of the post.
      if (cut || lines.slice(i + 1).some((l) => closes(l, opening))) {
        fence = opening;
        out.push(raw);
      } else out.push(`${raw.replace(/`/g, "\\`")}  `);
      return;
    }
    if (!raw.trim()) {
      out.push("");
      return;
    }
    if (RULE.test(raw)) {
      // Right under a line of text, dashes would make a heading of it: here they draw a line.
      out.push("", raw);
      return;
    }
    let line = raw;
    // "=====" under a line would make it a heading too; a lone "-" would be an empty list.
    if (/^ {0,3}(?:=+|-{1,2})[ \t]*$/.test(line)) line = line.replace(/[=-]/, "\\$&");
    // "[note]: text" would define a link and vanish.
    line = line.replace(/^([ \t]*)\[(?=[^\]]+\]:)/, "$1\\[");
    // ">_<" is a face, not a quote.
    line = line.replace(/^([ \t]*)>(?=[^\s>]{1,3}<)/, "$1\\>");
    const item = LIST_ITEM.exec(line)?.[0] ?? "";
    if (item) inList = true;
    // Indented text is indented, not code, unless it goes on under a list's item.
    else if (!inList) line = line.replace(/^[ \t]{4,}|^\t+/, (space) => space.replace(/\t/g, "    ").replace(/ /g, "\u00a0"));
    // "# topic #" is a topic written loosely.
    const heading = /^ {0,3}#[ \t][^#]+#/.test(line) ? "" : (HEADING.exec(line)?.[0] ?? "");
    const mark = heading || item;
    const rest = heading ? line.slice(mark.length).replace(/[ \t]+#+[ \t]*$/, "") : line.slice(mark.length);
    // Two spaces at a line's end keep its line break.
    out.push(`${mark}${escapeMarks(holdLine(rest))}${heading ? "" : "  "}`);
  });
  return { source: out.join("\n"), held };
}

const isWebUrl = (url: string) => /^https?:\/\//i.test(url);

/**
 * A post's text as a Markdown document, or null when it has no Markdown in it. `cut`: a long post's
 * beginning, whose end may leave a bold or a code block open.
 *
 * Its text nodes are still Weibo text: mentions, topics, bare addresses and emoticons are for the
 * view to find in them, as in any other text.
 */
export function parseMarkdown(text: string, cut = false): TextViewDocument | null {
  if (!HINT.test(text) || text.search(HELD) >= 0) return null;
  const { source, held } = prepare(text, cut);
  const restore = (s: string) => s.replace(HELD, (c) => held[c.charCodeAt(0) - HELD_FIRST] ?? c);
  let found = false;

  const inlines = (nodes: TextViewInline[]): TextViewInline[] => {
    const out: TextViewInline[] = [];
    const add = (node: TextViewInline) => {
      const last = out[out.length - 1];
      if (node.type === "text" && last?.type === "text") out[out.length - 1] = { type: "text", text: last.text + node.text };
      else out.push(node);
    };
    for (const node of nodes) {
      switch (node.type) {
        case "text":
          add({ type: "text", text: restore(node.text) });
          break;
        case "code":
          found = true;
          add({ type: "code", code: restore(node.code) });
          break;
        case "link": {
          const url = restore(node.url);
          const content = inlines(node.content);
          const only = content.length === 1 && content[0].type === "text" ? content[0].text : undefined;
          if (only !== undefined && url.endsWith(only)) add({ type: "text", text: only });
          else if (isWebUrl(url)) {
            found = true;
            add({ ...node, url, content });
          } else {
            // "[允悲](笑)": an emoticon and an aside, as written.
            add({ type: "text", text: "[" });
            content.forEach(add);
            add({ type: "text", text: `](${url})` });
          }
          break;
        }
        case "strong":
        case "emphasis":
        case "strikethrough":
          found = true;
          add({ ...node, content: inlines(node.content) });
          break;
        default:
          add(node);
      }
    }
    return out;
  };

  const cells = (row: { content: TextViewInline[] }[]) => row.map((c) => ({ ...c, content: inlines(c.content) }));
  const blocks = (list: TextViewBlock[]): TextViewBlock[] =>
    list.map((block): TextViewBlock => {
      if (block.type !== "paragraph") found = true;
      switch (block.type) {
        case "paragraph":
        case "heading":
          return { ...block, content: inlines(block.content) };
        case "blockquote":
          return { ...block, children: blocks(block.children) };
        case "list":
          return { ...block, items: block.items.map((item) => ({ ...item, children: blocks(item.children) })) };
        case "table":
          return { ...block, head: cells(block.head), rows: block.rows?.map(cells) };
        default:
          return block;
      }
    });

  const document = { blocks: blocks(TextView.parse(source, { ...OPTIONS, streaming: cut }).blocks) };
  return found ? document : null;
}

/** The document as one run of text, for a card that cuts it after some lines: a heading is bold, a
 * list keeps its markers, a table its cells. */
export function flatten(document: TextViewDocument): TextViewInline[] {
  const text = (s: string): TextViewInline => ({ type: "text", text: s });
  const join = (parts: TextViewInline[][], between: string) =>
    parts.flatMap((part, i) => (i ? [text(between), ...part] : part));
  const flat = (block: TextViewBlock, depth: number): TextViewInline[] => {
    switch (block.type) {
      case "paragraph":
        return block.content;
      case "heading":
        return [{ type: "strong", content: block.content }];
      case "blockquote":
        return join(block.children.map((b) => flat(b, depth)), "\n");
      case "list":
        return join(
          block.items.map((item, i) => {
            const marker =
              item.checked !== undefined ? (item.checked ? "☑" : "☐") : block.ordered ? `${(block.start ?? 1) + i}.` : "•";
            return [text(`${"\u2003".repeat(depth)}${marker} `), ...join(item.children.map((b) => flat(b, depth + 1)), "\n")];
          }),
          "\n",
        );
      case "table":
        return join(
          [block.head, ...(block.rows ?? [])].map((row) => join(row.map((c) => c.content), " | ")),
          "\n",
        );
      case "codeBlock":
        return [{ type: "code", code: block.code }];
      case "rule":
        return [text("———")];
      default:
        return [];
    }
  };
  return document.blocks.flatMap((block, i) => {
    const before = document.blocks[i - 1];
    const gap = before ? [text(before.type === "heading" ? "\n" : "\n\n")] : [];
    return [...gap, ...flat(block, 0)];
  });
}
