# 客户查询接口（Customer List API）

> **致：** Interface Broadcast 开发者
> **来自：** Vend88（Agent Portal）
> **日期：** 2026 年 12 月 17 日
> **版本：** v1，只读

Interface 的 Broadcast 页面用此接口查询客户、筛选品牌，并确认客户是否同意接收促销信息。

## 1. 地址与认证

```
https://dbapi.vend88.com/api/v1
Authorization: Bearer <API Key>
```

我们会私下提供两个 API Key：

| Key | 返回内容 | 用途 |
|-----|----------|------|
| `v88acc_test_...` | 五个虚构客户 | 开发和测试，不会接触真实客户 |
| `v88acc_live_...` | 真实客户 | 测试完成后上线使用 |

两个 Key 的地址和返回格式完全相同，上线时只需更换 Key。返回中的 `test` 表示当前是否为测试数据。请只在服务器端使用 Key，不要放在网页代码中。

## 2. 查询客户列表

### `GET /accounts`

| 参数 | 说明 |
|------|------|
| `search` | 商户名称关键字 |
| `brand` | `vendpos` 或 `pospal` |
| `status` | `active`、`setup`、`inactive`、`suspended`、`test` |
| `broadcast_allowed` | `true` 或 `false` |
| `page` | 页码，默认 1 |
| `limit` | 每页数量，默认 50，最多 200 |

所有参数均可选，可以组合使用。结果按商户名称排序。

```bash
curl -H "Authorization: Bearer <API Key>" \
  "https://dbapi.vend88.com/api/v1/accounts?brand=vendpos&status=active&broadcast_allowed=true"
```

```json
{
  "status_code": 200,
  "status_msg": "success",
  "test": true,
  "data": [
    {
      "account_id": "test-001",
      "business_name": "Sample Cafe",
      "brand": "vendpos",
      "status": "active",
      "broadcast_allowed": true
    }
  ],
  "total": 1,
  "page": 1,
  "limit": 50
}
```

| 字段 | 说明 |
|------|------|
| `account_id` | 客户唯一编号，不会改变。请用它关联群组，不要用商户名称 |
| `business_name` | 商户名称，可能会修改 |
| `brand` | 目前全部为 `vendpos`。以后加入 Pospal 客户时会返回 `pospal`，接口不变 |
| `status` | `active` 使用中；`setup` 开通中；`inactive` 停用；`suspended` 暂停；`test` 测试店铺 |
| `broadcast_allowed` | 客户是否同意接收促销信息，默认 `false` |

一个 `account_id` 对应一家店铺。同一客户有多家店铺时，会有多个 `account_id`。

## 3. 查询单个客户

### `GET /accounts/<account_id>`

返回格式相同，`data` 为单个客户。

## 4. 发送规则

1. 只向 `broadcast_allowed` 为 `true` 的客户发送。
2. **每次发送前**，用 `GET /accounts/<account_id>` 再确认一次。客户可能在您上次同步后已取消同意。
3. 查询失败或返回 404 时，请不要发送。
4. 客户在群内要求停止接收时，请马上通知我们，由我们在 Agent Portal 中更新。

## 5. 群组

我们没有微信群和 WhatsApp 群的数据，所以接口不返回 `groups`。请在 Interface 中开发群组绑定功能，并用 `account_id` 关联。

## 6. 错误

| 状态码 | 原因 |
|--------|------|
| 400 | 参数有误，`message` 会说明原因 |
| 401 | Key 缺失、错误或已撤销 |
| 404 | 找不到该客户 |
| 429 | 请求过多，上限为每 15 分钟 1,000 次 |

```json
{ "status_code": 401, "status_msg": "error", "message": "Invalid API key" }
```
