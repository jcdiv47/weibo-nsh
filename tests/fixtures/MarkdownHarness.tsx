// A post with Markdown as its page shows it and as a card does, and a plain one between them.
import { mount, Scroll, Text, View } from "nsh";
import type { Status } from "../../api";
import { StatusCard } from "../../components/StatusCard";
import { nav } from "../../nav";

const post = (id: string, text: string): Status => ({
  id,
  mblogid: id,
  text,
  isLongText: false,
  createdAt: "Sat Dec 26 10:00:00 +0800 2026",
  user: { id: "1", name: "作者", avatar: "" },
  reposts: 0,
  comments: 0,
  likes: 0,
  liked: false,
  pics: [],
  links: { "http://t.cn/A6abc": { title: "网页链接", url: "https://example.com/", video: false } },
  editCount: 0,
  favorited: false,
});

const MARKDOWN = `# 本周小结
这周**重点**看了 @some_name 的文章，#读书# 的[原文](http://t.cn/A6abc)在这里 http://t.cn/A6abc
第二行，\`inline code\` 和 ~~删掉的~~ 文字。

## 清单
1. 第一条，**加粗**，后面的字多一些，好看它换行以后怎么对齐
2. 第二条
   - 里面一条 @other

> 引用一句话 #话题#

\`\`\`js
const a = 1;
\`\`\`

| 名称 | 涨幅 |
|---|---|
| 小米 | **5%** |

---
结尾`;

mount(() => (
  <View class="flex-1 bg-ground pt-16">
    <Text>{JSON.stringify(nav.routes().at(-1))}</Text>
    <Scroll class="flex-1">
      <View>
        <StatusCard status={post("1", MARKDOWN)} full />
      </View>
      <StatusCard status={post("2", "普通的一条 5*3*2 ^_^ @plain_one")} />
      <View>
        <StatusCard status={post("3", MARKDOWN)} />
      </View>
    </Scroll>
  </View>
));
