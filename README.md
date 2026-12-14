# OpenRouter 额度 · DSH 插件

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH plugin](https://img.shields.io/badge/DSH-plugin-8b5cf6)](https://www.dsh.so/)

仓库：https://github.com/lazofvwupb-crypto/dsh-openrouter-quota · 已提交 dsh.so 插件市场审核

在 DeepSeek Harness 里直观看到你的 OpenRouter 额度：**已用多少、还剩多少、按当前速度还能用多久**。

左栏常驻入口（插件市场 / 自动化任务 之间），点开就是一张完整的额度面板；也可以在对话里说「打开界面」随时弹出。

![额度总览](docs/screenshots/01-overview.png)

---

## 功能

### 1. 左栏常驻页面，不打断对话
- 侧栏新增一行 `OpenRouter 额度`，位置在「插件市场」和「自动化任务」之间。
- 点一下就在主区域打开整页（不是占用右栏、也不是塞进消息流），点别的会话或收起即回对话。
- 对话里说「打开界面」时用弹窗打开，跟着对话一起滚动，聊完即走。

### 2. 用量一眼看全
![用量与余额](docs/screenshots/02-balance.png)

| 指标 | 说明 |
| --- | --- |
| 账户余额 | 充值总额 − 累计已用（需要 Provisioning Key） |
| 今日 | 当天已产生费用（UTC 口径，OpenRouter 按 UTC 结算） |
| 本月 | 本月累计费用 |
| Key 上限 / 剩余 | 设了 spend limit 的 Key 才有上限；没设就显示「不限额」 |
| 本月还需 | 按近 7 天日均推算的本月剩余天数花费 |

![用量与余额](docs/screenshots/02-balance.png)

### 3. 余额与曲线
- 充值余额、已用、可用一览（需要 **Provisioning Key**）。
- 30 天每日消耗曲线，花费峰值一眼可见。
- 没有 Provisioning Key 时不会报错，只是「余额」退化成 Key 的上限剩余。

### 4. 免费模型额度（很多人不知道的那 1000）
- OpenRouter 的 `:free` 模型免费，但有「**每天 1000 次**（账号池共享）」的隐藏上限。
- 插件按你当天所有 `:free` 请求的花费折算成「已用 ≈ N / 1000」，并显示**重置时间**（UTC 00:00）。
- 想换免费模型时，先看这张卡就知道今天还剩多少额度。

![免费模型额度](docs/screenshots/04-free-tier.png)

### 5. 「预计还能用多久」
- 有上限的 Key：按近 7 天日均消耗推算还能撑几天。
- 有充值余额：按近 7 天日均消耗推算还能撑几天。
- 两个都没有时给一句实话：「没有上限也没有余额数据，无法估算」。

### 6. 网络自适应（国内用 OpenRouter 的痛点）
- 服务端先**直连** `openrouter.ai`，失败再**自动切到 `HTTPS_PROXY`**（Clash / 系统代理都算），两边都失败才报错。
- 报错信息中英双语，并直接告诉你失败在哪一层（网络 / HTTP 状态码 / 响应体），不用猜。

### 7. 凭据只存在本机
- 页面可以**粘贴 / 清除**推理 Key 和 Management Key；也支持从 `~/.dsh/.env` 读 `OPENROUTER_API_KEY` / `OPENROUTER_MANAGEMENT_KEY`。
- Key 只写进 DSH 本机凭据库，**页面拿不到明文**，接口只回「后四位 + 是否配置」。
- 请求由 DSH 宿主进程发出（浏览器直连 openrouter.ai 会被同源策略挡住），所以 Key 不会出现在浏览器网络面板里。

![用量明细](docs/screenshots/03-usage.png)

---

## 安装

### 方式 A：DSH 插件市场（推荐）
在 DSH 的「插件市场」里搜索 `openrouter-quota` 安装。已提交到 dsh.so 注册表（2026-12-14，条目审核中），收录后即可搜到。

### 方式 B：命令行（直接从 GitHub 装）
```bash
dsh plugin --profile desktop add git+https://github.com/lazofvwupb-crypto/dsh-openrouter-quota
```
市场收录后也可以直接 `dsh plugin --profile desktop add dsh-openrouter-quota`。

### 方式 C：本地开发（软链）
```powershell
git clone https://github.com/lazofvwupb-crypto/dsh-openrouter-quota
cd dsh-openrouter-quota
cmd /c mklink /J "%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-openrouter-quota" "%CD%"
```
然后把 `dsh-openrouter-quota` 加进 profile 的 `package.json`（`dependencies` 与 `dsh.profile.bundles` 两处），刷新 DSH 页面。

安装后侧栏立刻多出 `OpenRouter 额度` 一行，点开即可使用；不需要改任何配置文件。

---

## 配置

| 环境变量 | 用途 | 必需 |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | 推理 Key（`sk-or-v1-…`），查 Key 用量与上限 | 是 |
| `OPENROUTER_MANAGEMENT_KEY` | Provisioning Key，查**充值与余额**、30 天曲线 | 否 |

两种方式二选一：
1. 写进 `~/.dsh/.env`（推荐，重启后仍在）；
2. 直接在页面里粘贴，点「保存」——存进 DSH 凭据库，不进插件配置文件。

---

## 数据来源与口径

| 数据 | 端点 | 说明 |
| --- | --- | --- |
| 用量 / 上限 | `GET /api/v1/key` | 推理 Key 即可查 |
| 余额 / 曲线 | `GET /api/v1/credits`、`GET /api/v1/activity` | 需要 Provisioning Key |
| 免费模型剩余 | `GET /api/v1/models` | 仅用于估算免费模型的平均单价 |

几个容易被忽略的口径：
- **`limit = null`** 表示这把 Key 没有 spend limit（常见情况）——此时「上限剩余」不适用，插件会显示「不限额」。
- `credits.remaining = total_credits − total_usage` 是**充值口径**，和单把 Key 的用量不是一回事。
- 免费模型的 1000/天 是 OpenRouter 的隐藏产品限制，接口不直接给；插件按「当日免费花费 ÷ 免费模型平均单价」折算，属于**近似值**，看趋势足够。
- 日期按 UTC 结算，所以「今日」在北京时间 08:00 换日。

---

## 安全与隐私

- 插件不联网上传任何东西，只请求 `openrouter.ai` 的官方接口。
- 不把 Key 写进日志、不写进插件配置、不返回给页面。
- 主页面的所有请求都由 DSH 宿主进程发出，浏览器侧没有 Key。

---

## 常见问题

**Q：显示「OpenRouter request failed」怎么办？**
A：看提示里的状态码。`401` = Key 无效或已删除；`403` = 这把 Key 没权限查余额（换 Provisioning Key）；网络层失败 = 需要开代理，插件会自动尝试 `HTTPS_PROXY`。

**Q：为什么「余额」是空的？**
A：只有 Provisioning Key 能查充值余额。推理 Key 只能看「Key 上限剩余」。

**Q：免费模型剩余显示 1000/1000，但我明明用过？**
A：说明当天的免费请求花费还没被统计到（OpenRouter 的 activity 有延迟），或者你用别的 Key 花的。

**Q：会拖慢 DSH 吗？**
A：面板每 60 秒拉一次，失败自动降频，关掉页面不发请求。

---

## 截图

![总览](docs/screenshots/01-overview.png)

| 余额与进度 | 免费模型配额 |
| --- | --- |
| ![余额](docs/screenshots/02-balance.png) | ![免费额度](docs/screenshots/04-free-tier.png) |

---

## English

A DSH plugin that puts your OpenRouter quota on a dedicated page: spend, remaining balance, per-key limit, a 30-day burn curve, the hidden 1000/day free-model pool, and a "days left" estimate at your recent burn rate.
Direct-then-proxy networking, bilingual errors, keys kept in the local DSH credential store.

## License

MIT
