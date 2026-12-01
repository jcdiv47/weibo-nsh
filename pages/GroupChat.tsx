// A single Weibo group chat: chronological messages, "load earlier" pagination, periodic polling
// for new messages while open, and a bottom text composer that rides above the keyboard.
import { cleanup, Image, keyboardFrame, List, safeArea, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { t } from "nsh/i18n";
import { myUid, profile } from "../api";
import {
  clearGroupUnread,
  type GroupMessage,
  groupMessages,
  sendGroupMessage,
  splitQuotedMessage,
} from "../chatApi";
import { createPageScroll, GlassButton, Page } from "../components/Header";
import { Icon } from "../components/Icon";
import { RichText } from "../components/RichText";
import { Spinner } from "../components/Spinner";
import { timeAgo } from "../format";
import { failed, refreshed, succeeded } from "../haptics";
import { nav, openProfile } from "../nav";

/** How often to poll for new messages while this chat is the active screen. */
const POLL_MS = 5_000;
/** Show a centered timestamp divider when consecutive messages are this far apart. */
const TIME_GAP_MS = 5 * 60_000;

function mediaBadge(mediaType: number): string | null {
  switch (mediaType) {
    case 1:
      return t("chat.media_image");
    case 2:
      return t("chat.media_voice");
    case 5:
      return t("chat.media_file");
    case 10:
      return t("chat.media_video");
    default:
      return null;
  }
}

function mergeMessages(existing: GroupMessage[], incoming: GroupMessage[]): GroupMessage[] {
  const byId = new Map<string, GroupMessage>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.at !== b.at ? a.at - b.at : a.id.localeCompare(b.id)));
}

function BubbleBody(props: { text: string; links: GroupMessage["links"]; mine: boolean }) {
  const quoted = () => splitQuotedMessage(props.text);
  const textClass = () =>
    props.mine ? "text-body leading-[22px] text-primary-foreground" : "text-body leading-[22px] text-ink";
  const quoteBoxClass = () =>
    props.mine
      ? "mb-2 flex-row gap-2 rounded-xl bg-black/15 px-2.5 py-1.5"
      : "mb-2 flex-row gap-2 rounded-xl bg-ground/70 px-2.5 py-1.5";
  const quoteBarClass = () => (props.mine ? "w-0.5 rounded-full bg-primary-foreground/70" : "w-0.5 rounded-full bg-weibo/70");
  const quoteTextClass = () =>
    props.mine
      ? "flex-1 text-meta leading-[19px] text-primary-foreground/90"
      : "flex-1 text-meta leading-[19px] text-ink-2";

  return (
    <If
      when={quoted()}
      else={
        <RichText
          text={props.text}
          links={props.links}
          plainMentions={props.mine}
          class={textClass()}
        />
      }
    >
      {(q) => (
        <View>
          <View class={quoteBoxClass()}>
            <View class={quoteBarClass()} />
            <RichText
              text={q().quote}
              links={props.links}
              plainMentions
              class={quoteTextClass()}
            />
          </View>
          <RichText
            text={q().body}
            links={props.links}
            plainMentions={props.mine}
            class={textClass()}
          />
        </View>
      )}
    </If>
  );
}

function MessageRow(props: { msg: GroupMessage; prevAt: number | null; mine: boolean }) {
  const showTime = () => props.msg.at > 0 && (props.prevAt === null || props.msg.at - props.prevAt > TIME_GAP_MS);
  const badge = () => mediaBadge(props.msg.mediaType);
  const bodyText = () => {
    const tag = badge();
    const raw = props.msg.text.trim();
    if (!tag) return raw;
    if (!raw || raw === "分享图片" || raw === "分享视频" || raw === "分享文件") return tag;
    return `${tag} ${raw}`;
  };

  return (
    <View class="px-3.5 py-1.5">
      <If when={showTime()}>
        <View class="my-2 items-center">
          <Text class="text-fine text-ink-3">{timeAgo(props.msg.at)}</Text>
        </View>
      </If>
      <If
        when={!props.msg.system}
        else={
          <View class="my-1 items-center px-6">
            <Text class="text-center text-xs text-ink-3">{props.msg.text}</Text>
          </View>
        }
      >
        <If
          when={props.mine}
          else={
            <View class="flex-row items-start gap-2.5 pr-10">
              <Button
                accessibilityLabel={props.msg.senderName}
                onPress={() => openProfile(props.msg.fromUid)}
                class="size-9 overflow-hidden rounded-full bg-well active:opacity-70"
              >
                <If
                  when={props.msg.senderAvatar}
                  else={
                    <View class="size-full items-center justify-center">
                      <Icon name="user" class="size-5 tint-ink-3" />
                    </View>
                  }
                >
                  {(src) => <Image src={src()} class="size-full object-cover" />}
                </If>
              </Button>
              <View class="flex-1 items-start gap-1">
                <Text class="text-xs font-medium text-ink-2">{props.msg.senderName}</Text>
                <View class="rounded-[18px] rounded-tl-[4px] bg-well px-3.5 py-2.5">
                  <BubbleBody text={bodyText()} links={props.msg.links} mine={false} />
                </View>
              </View>
            </View>
          }
        >
          <View class="flex-row justify-end pl-10">
            <View class="rounded-[18px] rounded-tr-[4px] bg-weibo px-3.5 py-2.5">
              <BubbleBody text={bodyText()} links={props.msg.links} mine={true} />
            </View>
          </View>
        </If>
      </If>
    </View>
  );
}

export function GroupChat(props: { id: string; title?: string }) {
  const messages = signal<GroupMessage[]>([]);
  const nextMaxMid = signal<string | null>(null);
  const loading = signal(true);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const draft = signal("");
  const sending = signal(false);
  const sendError = signal<string | null>(null);
  const me = signal<{ uid: string; name: string; avatar: string }>({ uid: "", name: t("profile.me"), avatar: "" });

  myUid()
    .then(async (uid) => {
      me.set({ ...me(), uid });
      const p = await profile(uid).catch(() => null);
      if (p) me.set({ uid, name: p.user.name, avatar: p.user.avatar });
    })
    .catch(() => {});

  let alive = true;
  cleanup(() => {
    alive = false;
  });

  async function loadLatest(initial = false): Promise<"loaded" | "failed" | null> {
    if (initial) {
      loading.set(true);
      error.set(null);
    }
    try {
      const page = await groupMessages(props.id);
      if (!alive) return null;
      const before = messages().length;
      const merged = mergeMessages(messages(), page.items);
      messages.set(merged);
      if (initial) {
        nextMaxMid.set(page.items.length >= 20 ? page.nextMaxMid : null);
      }
      if (initial || merged.length > before) {
        clearGroupUnread(props.id);
      }
      return "loaded";
    } catch (e) {
      if (initial && alive) error.set(e instanceof Error ? e.message : String(e));
      return "failed";
    } finally {
      if (initial && alive) loading.set(false);
    }
  }

  async function loadEarlier() {
    const cursor = nextMaxMid();
    if (!cursor || loadingMore()) return;
    loadingMore.set(true);
    try {
      const page = await groupMessages(props.id, cursor);
      if (!alive) return;
      messages.set(mergeMessages(page.items, messages()));
      nextMaxMid.set(page.items.length >= 20 ? page.nextMaxMid : null);
    } catch {
      // Leave the button available so the user can retry.
    } finally {
      if (alive) loadingMore.set(false);
    }
  }

  async function send() {
    const content = draft().trim();
    if (!content || sending()) return;
    sending.set(true);
    sendError.set(null);
    try {
      const sent = await sendGroupMessage(props.id, content, me());
      if (!alive) return;
      draft.set("");
      messages.set(mergeMessages(messages(), [sent]));
      succeeded();
    } catch (e) {
      if (!alive) return;
      sendError.set(t("reply.failed", { error: e instanceof Error ? e.message : String(e) }));
      failed();
    } finally {
      if (alive) sending.set(false);
    }
  }

  loadLatest(true);

  const pollTimer = setInterval(() => {
    if (!alive || loading() || sending()) return;
    const routes = nav.routes();
    const top = routes[routes.length - 1];
    if (top?.name === "group-chat" && top.id === props.id) {
      loadLatest(false);
    }
  }, POLL_MS);
  cleanup(() => clearInterval(pollTimer));

  const scroll = createPageScroll();
  const kbHeight = () => keyboardFrame().height;

  return (
    <Page
      title={props.title || t("chat.groups_title")}
      scroll={scroll}
      right={
        <GlassButton label={t("chat.refresh")} onPress={() => refreshed(loadLatest(false))} size="size-10">
          <Icon name="refresh" class="size-5 tint-ink" />
        </GlassButton>
      }
    >
      <View class="flex-1 bg-ground">
        <If
          when={!loading() || messages().length > 0}
          else={
            <View class="flex-1 items-center justify-center gap-2">
              <Spinner size={24} stroke={2.5} />
              <Text class="text-meta text-ink-2">{t("common.loading")}</Text>
            </View>
          }
        >
          <If
            when={!error() || messages().length > 0}
            else={
              <View class="flex-1 items-center justify-center gap-3 px-8">
                <Text class="text-center text-meta text-ink-2">{error()}</Text>
                <Button
                  onPress={() => loadLatest(true)}
                  class="rounded-full bg-well px-4 py-2 active:opacity-70"
                >
                  <Text class="text-meta font-semibold text-ink">{t("common.retry")}</Text>
                </Button>
              </View>
            }
          >
            <List
              {...scroll.list()}
              each={messages()}
              keyExtractor={(m) => m.id}
              estimatedItemSize={76}
              header={
                <If when={nextMaxMid()}>
                  <View class="items-center py-3">
                    <Button
                      onPress={loadEarlier}
                      disabled={loadingMore()}
                      class="rounded-full bg-well px-4 py-1.5 active:opacity-70 disabled:opacity-50"
                    >
                      <Text class="text-xs font-medium text-ink-2">
                        {loadingMore() ? t("common.loading") : t("chat.load_earlier")}
                      </Text>
                    </Button>
                  </View>
                </If>
              }
              footer={<View class="h-3" />}
              class="flex-1"
            >
              {(msg, i) => {
                const list = messages();
                const idx = i();
                const prev = idx > 0 ? list[idx - 1] : null;
                return (
                  <MessageRow
                    msg={msg()}
                    prevAt={prev ? prev.at : null}
                    mine={!!me().uid && msg().fromUid === me().uid}
                  />
                );
              }}
            </List>
          </If>
        </If>

        <View
          class="border-t border-hairline bg-ground px-3 pt-2.5"
          style={{ paddingBottom: (kbHeight() > 0 ? kbHeight() : safeArea().bottom) + 10 }}
        >
          <If when={sendError()}>
            <Text class="mb-1.5 text-xs text-danger">{sendError()}</Text>
          </If>
          <View class="flex-row items-end gap-2">
            <Input
              value={draft()}
              onChange={(e) => draft.set(e.value)}
              placeholder={t("chat.placeholder")}
              multiline
              maxLength={2000}
              readonly={sending()}
              class="min-h-[40px] max-h-28 flex-1 rounded-2xl bg-well px-3.5 py-2 text-body leading-[22px] text-ink placeholder:text-ink-3"
            />
            <Button
              accessibilityLabel={t("reply.send")}
              onPress={send}
              disabled={!draft().trim() || sending()}
              class="size-10 items-center justify-center rounded-full bg-weibo active:opacity-70 disabled:opacity-40"
            >
              <Icon name="send" class="size-[18px] tint-primary-foreground" />
            </Button>
          </View>
        </View>
      </View>
    </Page>
  );
}
