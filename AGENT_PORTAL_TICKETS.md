# Vend88 · 活动咨询与客服工单联调

仅开放已绑定的 Vendpos 测试店铺及其微信、WhatsApp 各一个测试群。所有请求由 Agent Portal 后端发起。前端不要保存密钥。旧工单、其他群及重新绑定前的工单不可通过本接口查询。

## 1. 广播与咨询

沿用 [Broadcast API](AGENT_PORTAL_BROADCAST.md) 的预检和提交。两个请求可携带相同的可选字段 `promotion`，重试时保持内容一致。下面示例中的时间为 UTC Unix 毫秒，请换成实际活动起止时间。

```json
{"promotion":{"id":"summer-01","title":"夏季优惠","terms":"限首次订购","starts_at":1801440000000,"ends_at":1804118400000}}
```

提供时五个字段均必填，标题最多 120 字符，条款最多 800 字符。若不提供，系统以广播 request_id 作为活动标识，只引用通知原文，不推断缺失的期限或条件。仅匹配本次绑定下已确认 sent 的 Portal 广播，匹配窗口为最近 7 天，两个渠道合计最多保留 80 条匹配记录。匹配窗口与活动有效期分开计算。

客户可引用机器人发出的完整广播原文提问，无需 @。引用卡片无法读取时，请 @机器人并说明活动名称。普通问题需 @，无法区分多条活动时会请客户明确。发送“转人工”或“talk to human”可建单。工单接管后，同群同一客户的 @ 提问、可识别的活动引用会作为补充，普通闲聊不会被收录。也可发送“补充 工单号：内容”。

## 2. 接口与鉴权

站点为 https://vendpos-pospal-agent-lab.finitestrawberry2.chatgpt.site 。沿用 Site Key，工单使用独立 Ticket Key。不要复用 Chat Key、Broadcast Key 或客户查询 Key。禁用浏览器直连，不传 Cookie 或 Origin。

```http
OAI-Sites-Authorization: Bearer <Site Key>
Authorization: Bearer <Ticket Key>
Content-Type: application/json
```

| 方法与路径 | 用途 |
| --- | --- |
| GET /api/vend88/tickets | 列表，支持 status、channel、updated_since（ISO 8601）和 cursor |
| GET /api/vend88/tickets/{id} | 详情与事件，使用返回的完整 TK-… 标识，CS-… 是客户看到的编号 |
| PATCH /api/vend88/tickets/{id} | 接单、更新状态、负责人、内部备注及解决结果 |
| POST /api/vend88/tickets/{id}/reply | 发送一条纯文本至原工单所在群，禁止传入目标群或收件人 |

列表返回 items、cursor 和 reply_channels。每页先扫描最多 25 条再过滤，空页也要继续翻至 cursor 为 null。按 id、revision 合并更新。reply_channels 表示支持回复且心跳在线的渠道，实际发送还需即时授权。

## 3. 接单与回复

读取详情，使用最新 revision 和实际经办人 actor。PATCH 示例中 note 仅写入工单，不会发到群里。

```json
{"revision":1,"actor":"agent-17","status":"in_progress","assignee":"agent-17","note":"正在核实适用条件"}
```

new 为待处理。in_progress 和 waiting_customer 会开启人工接管。resolved 或 closed 需要非空 resolution，释放接管并取消尚未领取的回复。其他未结的人工工单仍会阻止自动回答。多张工单时请指定工单号。已交给桌面客户端的发送无法撤回。

**回复会显示工单号，群内所有成员可见。** 请在 Portal 回复按钮旁显示渠道和群内可见提示，不要发送私密资料。仅人工接管期间可回复。POST 示例使用上一步返回的新版本号。

```json
{"revision":2,"actor":"agent-17","request_id":"reply-demo-001","message":"这项优惠适用于首次订购。"}
```

message 最多 1200 字符。request_id 为 12 至 80 位英文字母、数字、下划线或短横线。同一工单的同一次回复固定使用同一个 request_id。202 表示已排队，重试同一请求可得 200。按详情 events 中的 request_id 跟踪 pending、sending、sent、failed、cancelled、expired、unconfirmed。排队超时为 5 分钟，领取后超过 2 分钟未确认请人工核查。sent 表示客户端报告已发出，不代表客户已读。结果不明时请核对原群，不能换新编号自动重发。

401 请检查密钥，403 请检查调用来源，404 请检查工单范围。409 请先重读详情，核查 revision、接管状态、桥接在线和店铺授权。429 或 503 请退避后重试，保留原请求标识。

## 4. 可选 Webhook

未配置回调时可轮询列表和详情。请提供固定 HTTPS 回调地址（无查询参数）并通过安全渠道约定独立签名密钥，至少 32 字符。首次启用前请联调验签。服务端使用 VEND88_TICKET_WEBHOOK_URL 和 VEND88_TICKET_WEBHOOK_SECRET。

通知为 POST JSON，仅含 event_id、event、ticket_id、number、revision、status、updated_at、channel。事件包括 ticket.created、ticket.updated、ticket.escalated、ticket.customer_note 及 reply.*。使用原始请求体计算 HMAC-SHA256，输入为 X-Portal-Time（Unix 秒）加英文句点再加原始字节。将小写十六进制结果加前缀 sha256= 与 X-Portal-Signature 恒时比较。建议拒绝时间差超过 5 分钟的请求，按 event_id 去重，按 revision 忽略旧通知。

接收后尽快返回 2xx，再通过 GET 拉取详情。网络错误、408、429 或 5xx 最多再尝试两次，不跟随重定向。通知可能丢失或乱序，请保留定时轮询对账。
