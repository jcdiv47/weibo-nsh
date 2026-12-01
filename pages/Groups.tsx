// The user's Weibo group chats: recent conversations (with unread counts and last message previews)
// merged with all joined groups. Pull to refresh; tapping a group opens its conversation and clears
// its unread badge.
import { Image, List, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";
import { clearGroupUnread, type GroupChat, groupChats } from "../chatApi";
import { FeedFooter } from "../components/FeedFooter";
import { createPageScroll, Page } from "../components/Header";
import { Icon } from "../components/Icon";
import { timeAgo } from "../format";
import { refreshed } from "../haptics";
import { openGroupChat } from "../nav";

function Empty() {
  return (
    <View class="flex-1 items-center justify-center gap-4 px-12 pb-24">
      <View class="size-[72px] items-center justify-center rounded-full bg-weibo-wash">
        <Icon name="message-circle" class="size-8 tint-weibo" />
      </View>
      <View class="items-center gap-1.5">
        <Text class="text-headline font-semibold text-ink">{t("chat.empty_title")}</Text>
        <Text class="text-center text-meta text-ink-2">{t("chat.empty_note")}</Text>
      </View>
    </View>
  );
}

function GroupRow(props: { group: GroupChat; onPress: () => void }) {
  const preview = () => {
    const g = props.group;
    if (!g.lastText) return t("chat.no_messages");
    return g.lastSender ? `${g.lastSender}: ${g.lastText}` : g.lastText;
  };
  const badge = () => (props.group.unread > 99 ? "99+" : String(props.group.unread));
  const initial = () => props.group.name.trim().slice(0, 1) || "#";

  return (
    <Button
      onPress={props.onPress}
      class="flex-row items-center gap-3 border-b border-hairline bg-ground px-4 py-3 active:bg-well"
    >
      <View class="size-12 items-center justify-center overflow-hidden rounded-full bg-weibo-wash">
        <If
          when={props.group.avatar}
          else={<Text class="text-headline font-semibold text-weibo">{initial()}</Text>}
        >
          {(src) => <Image src={src()} class="size-full object-cover" />}
        </If>
      </View>
      <View class="flex-1 gap-1">
        <View class="flex-row items-center gap-1.5">
          <If when={props.group.pinned}>
            <Icon name="pinned-filled" class="size-3.5 tint-weibo" />
          </If>
          <Text class="flex-1 text-body font-semibold text-ink line-clamp-1">{props.group.name}</Text>
          <If when={props.group.lastAt}>
            {(at) => <Text class="text-fine text-ink-3">{timeAgo(at())}</Text>}
          </If>
        </View>
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-meta text-ink-2 line-clamp-1">{preview()}</Text>
          <If when={props.group.unread > 0}>
            <View class="min-w-[20px] items-center justify-center rounded-full bg-weibo px-1.5 py-0.5">
              <Text class="text-fine font-semibold text-primary-foreground">{badge()}</Text>
            </View>
          </If>
        </View>
      </View>
    </Button>
  );
}

export function Groups() {
  const groups = signal<GroupChat[]>([]);
  const loading = signal(false);
  const refreshing = signal(false);
  const error = signal<string | null>(null);
  const loaded = signal(false);

  async function load(isRefresh = false): Promise<"loaded" | "failed" | null> {
    if (loading() || refreshing()) return null;
    if (isRefresh) refreshing.set(true);
    else loading.set(true);
    error.set(null);
    try {
      const list = await groupChats();
      groups.set(list);
      loaded.set(true);
      return "loaded";
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
      return "failed";
    } finally {
      loading.set(false);
      refreshing.set(false);
    }
  }

  load();

  function open(g: GroupChat) {
    if (g.unread > 0) {
      groups.set(groups().map((item) => (item.id === g.id ? { ...item, unread: 0 } : item)));
      clearGroupUnread(g.id);
    }
    openGroupChat(g);
  }

  const empty = () => loaded() && !loading() && !error() && !groups().length;
  const scroll = createPageScroll({
    refreshing: () => refreshing(),
    refresh: () => refreshed(load(true)),
  });

  return (
    <Page title={t("chat.groups_title")} scroll={scroll}>
      <If when={!empty()} else={<Empty />}>
        <List
          {...scroll.list()}
          each={groups()}
          keyExtractor={(g) => g.id}
          estimatedItemSize={72}
          refreshing={refreshing()}
          onRefresh={() => refreshed(load(true))}
          footer={
            <FeedFooter
              loading={loading()}
              error={error()}
              done={loaded()}
              empty={!groups().length}
              onRetry={() => load()}
            />
          }
          class="flex-1"
        >
          {(group) => <GroupRow group={group()} onPress={() => open(group())} />}
        </List>
      </If>
    </Page>
  );
}
