// A post's text, with the Markdown it may hold (`markdown.ts`). On the post's page it shows as a
// document (`blocks`): headings, lists, quotes, code, tables. In a card, which cuts it after some
// lines, it stays one run of text, bold and links and list markers kept. A post without Markdown
// shows as plain Weibo text in both.
import { computed } from "nsh";
import { TextView } from "nsh/base";
import type { TextViewBlock, TextViewDocument, TextViewInline } from "nsh/base";
import { flatten, parseMarkdown } from "../markdown";
import { openProfileByName, openTopic } from "../nav";
import { segments } from "../segments";
import { openViewer } from "./ImageViewer";
import { Emoticon, emoticonParts, LINK_CLASS, LinkIcon, openLink, pictureRefs, RichText, type RichTextProps } from "./RichText";

/** The document's parts in the app's type scale and colors. */
const CLASSES = {
  heading: "text-ink font-semibold",
  heading1: "text-title",
  heading2: "text-headline",
  heading3: "text-body",
  heading4: "text-body",
  heading5: "text-body",
  heading6: "text-body",
  blockquote: "border-hairline text-ink-2",
  link: `${LINK_CLASS} no-underline`,
  codeBlock: "border-hairline bg-well",
  code: "bg-well",
};

// Where the app's own links in a document go: a mention, a topic, a picture of the post.
const MENTION = "weibo-mention:";
const TOPIC = "weibo-topic:";
const PICTURE = "weibo-picture:";

type Links = Pick<RichTextProps, "links" | "pics" | "onVideo">;

/** Weibo text as a document's nodes. What is pressed is a link node, which wraps with the text
 * around it; only the small pictures are the app's own (`custom`), as those sit in a line whole. */
function weiboNodes(text: string, props: Links): TextViewInline[] {
  const plain = (s: string): TextViewInline => ({ type: "text", text: s });
  const link = (url: string, label: string): TextViewInline => ({ type: "link", url, content: [plain(label)] });
  return segments(text).flatMap((s): TextViewInline[] => {
    if (typeof s === "string") {
      return pictureRefs(s, props.pics?.length ?? 0).flatMap((p) =>
        typeof p === "string"
          ? emoticonParts(p).map((e): TextViewInline =>
              typeof e === "string" ? plain(e) : { type: "custom", name: "emoticon", text: e.code, attributes: { src: e.src } },
            )
          : [link(`${PICTURE}${p.pic}`, p.label)],
      );
    }
    if ("mention" in s) return [link(MENTION + s.mention, `@${s.mention}`)];
    if ("topic" in s) return [link(TOPIC + s.topic, s.topic)];
    const to = props.links?.[s.url];
    if (!to) return [link(s.url, s.url)];
    const icon: TextViewInline = { type: "custom", name: to.video && props.onVideo ? "video-icon" : "link-icon" };
    return [{ type: "link", url: s.url, content: [icon, plain(` ${to.title}`)] }];
  });
}

function openDocumentLink(url: string, props: Links) {
  if (url.startsWith(MENTION)) openProfileByName(url.slice(MENTION.length));
  else if (url.startsWith(TOPIC)) openTopic(url.slice(TOPIC.length));
  else if (url.startsWith(PICTURE)) openViewer(props.pics ?? [], Number(url.slice(PICTURE.length)));
  else openLink(url, props.links?.[url], props.onVideo);
}

/** The document with the Weibo text in it as nodes of its own. */
function withWeiboText(document: TextViewDocument, props: Links): TextViewDocument {
  const inlines = (nodes: TextViewInline[]): TextViewInline[] =>
    nodes.flatMap((node): TextViewInline[] => {
      if (node.type === "text") return weiboNodes(node.text, props);
      if (node.type === "strong" || node.type === "emphasis" || node.type === "strikethrough") {
        return [{ ...node, content: inlines(node.content) }];
      }
      return [node];
    });
  const cells = (row: { content: TextViewInline[] }[]) => row.map((c) => ({ ...c, content: inlines(c.content) }));
  const blocks = (list: TextViewBlock[]): TextViewBlock[] =>
    list.map((block): TextViewBlock => {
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
  return { blocks: blocks(document.blocks) };
}

export function PostText(
  props: Omit<RichTextProps, "nodes"> & {
    /** The text is a long post's beginning (`Status.isLongText`). */
    cut?: boolean;
    /** Shows Markdown as a document, at its full height. */
    blocks?: boolean;
    /** A long press selects the text. */
    selectable?: boolean;
  },
) {
  const document = computed(() => parseMarkdown(props.text, props.cut));
  return (
    <If
      when={props.blocks ? document() : null}
      else={
        <RichText
          text={props.text}
          nodes={document() ? flatten(document()!) : undefined}
          links={props.links}
          pics={props.pics}
          onVideo={props.onVideo}
          more={props.more}
          class={`${props.selectable ? "select-text " : ""}${props.class ?? ""}`}
        />
      }
    >
      {(doc) => (
        <TextView
          document={withWeiboText(doc(), props)}
          selectable={props.selectable}
          class={`gap-2.5 ${props.class ?? ""}`}
          classes={CLASSES}
          onLinkPress={({ url }) => openDocumentLink(url, props)}
          renderCustom={(node) =>
            node.name === "emoticon" ? (
              <Emoticon code={node.text ?? ""} src={node.attributes?.src ?? ""} />
            ) : (
              <LinkIcon video={node.name === "video-icon"} />
            )
          }
        />
      )}
    </If>
  );
}
