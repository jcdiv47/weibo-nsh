// Post and comment text, as weibo.com shows it: `@name` mentions link to their profiles,
// `#topics#` to their posts, short links show what they stand for ("网页链接", "xxx的微博视频")
// and open it: the post's video in the player, a Weibo post ("微博正文") on its page in the app,
// anything else in the browser. "图一" to "图九" open the post's picture they name. Emoticon codes ("[允悲]") show as their pictures, once known
// (`emoticons.ts`), a little taller than the text around them.
import { Image, openUrl, Text } from "nsh";
import type { TextViewInline } from "nsh/base";
import { t } from "nsh/i18n";
import { type Link, postIdOf, type Status } from "../api";
import { emoticons } from "../emoticons";
import { openPostById, openProfileByName, openTopic } from "../nav";
import { segments } from "../segments";
import { Icon } from "./Icon";
import { openViewer } from "./ImageViewer";

/** Weibo's link orange, for mentions and links. */
export const LINK_CLASS = "text-link";
export const LINK_TINT = "tint-link";

// "图一" to "图九": a picture of the post, by its place.
const PICTURE_REF = /图([一二三四五六七八九])/g;
const NUMERALS = "一二三四五六七八九";

/** Plain text with its picture references ("图一") apart, as 0-based indices under `count`. */
export function pictureRefs(text: string, count: number): (string | { pic: number; label: string })[] {
  if (!count || !text.includes("图")) return [text];
  const out: (string | { pic: number; label: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(PICTURE_REF)) {
    const at = m.index!;
    const pic = NUMERALS.indexOf(m[1]);
    if (pic >= count) continue;
    if (at > last) out.push(text.slice(last, at));
    out.push({ pic, label: m[0] });
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const EMOTICON = /\[[^\[\]\n]+\]/g;

/** Plain text with its known emoticon codes apart, with their pictures. */
export function emoticonParts(text: string): (string | { code: string; src: string })[] {
  // Text with no code needn't follow the table: it would draw again whenever any post teaches one.
  if (!text.includes("[")) return [text];
  const known = emoticons();
  const out: (string | { code: string; src: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(EMOTICON)) {
    const src = known[m[0]];
    if (!src) continue;
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ code: m[0], src });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** An emoticon in a line of text. */
export function Emoticon(props: { code: string; src: string }) {
  // A little taller than the letters (the text runs 13 to 16 points), as weibo.com draws them;
  // `middle` keeps the line's height. That middle is half the x height above the baseline, a
  // point or so below the middle of Chinese characters, so it goes up a point, as the link
  // icons do.
  return (
    <Image
      src={props.src}
      accessibilityLabel={props.code}
      style={{ width: 18, height: 18, verticalAlign: "middle", translate: [0, -1] }}
    />
  );
}

/** Plain text with its known emoticon codes as their pictures. */
function Plain(props: { text: string }) {
  return <>{emoticonParts(props.text).map((p) => (typeof p === "string" ? p : <Emoticon code={p.code} src={p.src} />))}</>;
}

/** The icon before a link's title. `align-middle` centers it on the letters, as the emoticons are;
 * on the baseline it sits above them. That middle is half the x height above the baseline, a point
 * or so below the middle of Chinese characters, so it goes up a point. */
export function LinkIcon(props: { video: boolean }) {
  return <Icon name={props.video ? "player-play" : "link"} class={`size-4 align-middle -translate-y-px ${LINK_TINT}`} />;
}

/** Opens an address of a post's text: its video in the player, a Weibo post on its page, pictures in
 * the viewer, anything else in the browser. */
export function openLink(url: string, link?: Link, onVideo?: () => void) {
  // Pages saved before links knew their posts: read the address.
  const post = link?.post ?? postIdOf(link?.url ?? url);
  if (link?.video && onVideo) onVideo();
  else if (post) openPostById(post);
  else if (link?.pics?.length) openViewer(link.pics, 0);
  else openUrl(link?.url ?? url).catch(() => {});
}

function UrlLink(props: { url: string; link?: Link; onVideo?: () => void }) {
  const video = () => !!props.link?.video && !!props.onVideo;
  return (
    <Text
      role="link"
      accessibilityLabel={props.link?.title ?? props.url}
      onPress={() => openLink(props.url, props.link, props.onVideo)}
      class={`${LINK_CLASS} active:opacity-60`}
    >
      <If when={props.link} else={props.url}>
        {(link) => (
          <>
            <LinkIcon video={video()} /> {link().title}
          </>
        )}
      </If>
    </Text>
  );
}

interface WeiboTextProps {
  text: string;
  /** The post's short links (`Status.links`). */
  links?: Record<string, Link>;
  /** Plays the post's video, for its video link. */
  onVideo?: () => void;
  /** Mentions in the text's color (comments), still links. */
  plainMentions?: boolean;
  /** Leaves out picture links ("查看图片"): the pictures show beside the text. */
  hidePictureLinks?: boolean;
  /** The post's pictures: "图一" to "图九" in the text open them. */
  pics?: Status["pics"];
}

/** Weibo text's content, for inside a `Text`: its mentions, topics, links and emoticons. */
function WeiboText(props: WeiboTextProps) {
  const plain = (text: string) =>
    pictureRefs(text, props.pics?.length ?? 0).map((p) =>
      typeof p === "string" ? (
        <Plain text={p} />
      ) : (
        <Text
          role="link"
          accessibilityLabel={t("post.picture", { i: p.pic + 1, n: props.pics!.length })}
          onPress={() => openViewer(props.pics!, p.pic)}
          class={`${LINK_CLASS} active:opacity-60`}
        >
          {p.label}
        </Text>
      ),
    );
  return (
    <>
      {segments(props.text).map((s) =>
        typeof s === "string" ? (
          plain(s)
        ) : "url" in s ? (
          props.hidePictureLinks && props.links?.[s.url]?.pics?.length ? (
            ""
          ) : (
            <UrlLink url={s.url} link={props.links?.[s.url]} onVideo={props.onVideo} />
          )
        ) : "topic" in s ? (
          <Text
            role="link"
            accessibilityLabel={t("post.topic", { topic: s.topic })}
            onPress={() => openTopic(s.topic)}
            class={`${LINK_CLASS} active:opacity-60`}
          >
            {s.topic}
          </Text>
        ) : (
          <Text
            role="link"
            accessibilityLabel={t("post.mention", { name: s.mention })}
            onPress={() => openProfileByName(s.mention)}
            class={`${props.plainMentions ? "" : LINK_CLASS} active:opacity-60`}
          >
            @{s.mention}
          </Text>
        ),
      )}
    </>
  );
}

const MARK_CLASS: Partial<Record<TextViewInline["type"], string>> = {
  strong: "font-semibold",
  emphasis: "italic",
  strikethrough: "line-through",
};

/** Markdown inside a line (`markdown.ts`), as spans of the text around it. */
function Inlines(props: Omit<WeiboTextProps, "text"> & { nodes: TextViewInline[] }) {
  const inner = (nodes: TextViewInline[]) => (
    <Inlines
      nodes={nodes}
      links={props.links}
      onVideo={props.onVideo}
      plainMentions={props.plainMentions}
      hidePictureLinks={props.hidePictureLinks}
      pics={props.pics}
    />
  );
  return (
    <>
      {props.nodes.map((node) => {
        switch (node.type) {
          case "text":
            return (
              <WeiboText
                text={node.text}
                links={props.links}
                onVideo={props.onVideo}
                plainMentions={props.plainMentions}
                hidePictureLinks={props.hidePictureLinks}
                pics={props.pics}
              />
            );
          case "break":
            return "\n";
          case "code":
            return <Text class="rounded-[4px] bg-hairline font-mono">{node.code}</Text>;
          case "link":
            return (
              <Text
                role="link"
                onPress={() => openLink(node.url, props.links?.[node.url], props.onVideo)}
                class={`${LINK_CLASS} active:opacity-60`}
              >
                {inner(node.content)}
              </Text>
            );
          case "strong":
          case "emphasis":
          case "strikethrough":
            return <Text class={MARK_CLASS[node.type]}>{inner(node.content)}</Text>;
          default:
            return "";
        }
      })}
    </>
  );
}

export interface RichTextProps extends WeiboTextProps {
  class?: string;
  /** Ends the text with this in the link color, not itself a link: "全文" after a cut long post,
   * whose card opens the post on a press anyway. */
  more?: string;
  /** The text with its Markdown read, shown in its place. */
  nodes?: TextViewInline[];
}

export function RichText(props: RichTextProps) {
  return (
    <Text class={props.class}>
      <Inlines
        nodes={props.nodes ?? [{ type: "text", text: props.text }]}
        links={props.links}
        onVideo={props.onVideo}
        plainMentions={props.plainMentions}
        hidePictureLinks={props.hidePictureLinks}
        pics={props.pics}
      />
      <If when={props.more}>
        {(more) => (
          <>
            {/[.…]$/.test(props.text.trimEnd()) ? " " : "… "}
            <Text class={LINK_CLASS}>{more()}</Text>
          </>
        )}
      </If>
    </Text>
  );
}
