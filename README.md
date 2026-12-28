# 两个人的小菜单 · 服务端版

情侣点单应用，**带服务端**：菜单、订单存在服务器上，两边手机实时同步，一方下单另一方立刻收到提示。

- 前端：单页 HTML + 原生 JS（无框架、无构建）
- 后端：Node.js 原生 `http` 模块（**零 npm 依赖**），REST + SSE 实时推送
- 存储：`data/rooms.json` JSON 文件（自动原子写入，重启不丢数据）

## 一、跑起来

需要 Node.js 18 或更高版本。

```bash
cd 情侣点单-服务端版
node server.js          # 或 npm start
# 默认 http://localhost:3000
# 换端口：PORT=8080 node server.js
```

**手机怎么打开**：电脑和手机连同一个 WiFi，用 `ifconfig` / `ipconfig` 查电脑的局域网 IP，
手机浏览器访问 `http://192.168.x.x:3000`，点「建一间我们的点单小屋」即可。

## 二、部署到公网（任选其一，免费额度够用）

三种方式都不用改代码，平台会自动执行 `npm start` 并读取 `PORT` 环境变量。

1. **Zeabur**：新建项目 → 部署 GitHub 仓库（或直接上传本目录），类型选 Node.js。
2. **Render**：New → Web Service → 指向仓库，Build Command 留空或 `npm install`，Start Command 填 `node server.js`。
3. **Railway**：New Project → Deploy from repo，自动识别 Node 项目。

也可以用 Docker（仓库自带 `Dockerfile`）：

```bash
docker build -t couple-menu . && docker run -p 3000:3000 couple-menu
```

部署完得到形如 `https://xxx.onrender.com` 的地址，把 `/?room=房间号` 的链接或二维码发给对方就完事。

> 注意：免费实例长时间无人访问会休眠，第一次打开会慢几秒；`data/` 目录在部分平台重启后被重置，
> 建议挂载持久化磁盘（Render/Railway 都能加 Volume，挂到 `/app/data`）。

## 三、怎么用

| 页签 | 功能 |
|---|---|
| 点单 | 分类筛选，`+` 加减，底部购物车 → 写一句留言 → 下单 |
| 订单 | 两边点的单都在这里，显示谁点的、什么状态，可「标记完成」或删除 |
| 菜单 | 添加 / 编辑 / 删除菜品：菜名、分类、心意值、emoji、备注 |
| 分享 | 6 位房间号、二维码、链接、双方称呼、我的名字 |

**同步机制**：所有的增删改都走 `/api/rooms/:code/...`，服务端处理完立刻通过 SSE 广播给该房间所有在线客户端，前端收到事件后重新拉取全量状态，所以不会出现两边数据不一致。

对方下单时，你这边会弹出 `宝 点了 3 样，快去做 💌`，并轻微震动（支持的手机）。

## 四、接口一览

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/rooms` | 建房，body `{me, ta}`，返回 6 位房间号 |
| GET | `/api/rooms/:code` | 全量状态（称呼、菜单、订单、版本号） |
| GET | `/api/rooms/:code/events` | SSE 事件流（`order.new` / `dish.add` / `dish.update` / `dish.delete` / `order.status` / `couple`） |
| POST | `/api/rooms/:code/dishes` | 加菜 |
| PUT | `/api/rooms/:code/dishes/:id` | 改菜 |
| DELETE | `/api/rooms/:code/dishes/:id` | 删菜 |
| POST | `/api/rooms/:code/orders` | 下单，body `{items:[{id,qty}], note, by}` |
| POST | `/api/rooms/:code/orders/:id/status` | 标记完成 `{status:'done'}` |
| DELETE | `/api/rooms/:code/orders/:id` | 删订单 |
| PATCH | `/api/rooms/:code/couple` | 改双方称呼 |

所有响应统一为 `{ok:true, data:...}` 或 `{ok:false, error:'...'}`。

## 五、安全与边界

- 房间号就是口令（6 位，约 8.9 亿种组合），适合情侣自用，**不适合放敏感信息**。
- 没有账号体系，谁拿到链接谁就能进这间小屋。
- 数据是单个 JSON 文件，适合两个人用；人多了要换成 SQLite / Postgres。
- 购物车存在各自手机浏览器里（`localStorage`，按房间隔离），所以「你选了没下单」对方看不到——这是有意的。
