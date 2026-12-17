# AI Chatbot Integration

> **For:** Chatbot API developer
> **From:** Vend88 (Agent Portal)
> **Date:** 17 December 2026
> **Status:** Vend88 side built. Waiting for the chatbot API.

The Vend88 website already has an AI chat bubble. Admins set up the assistant in the Agent Portal under **AI Management**: its name, instructions, knowledge and which modules show the chat. Right now every message gets a fixed "fallback" reply, because no chatbot is connected.

Your job is to build **one endpoint** that takes a chat message and returns an AI reply. When you send us its URL and key, the website chat starts using it. Nothing on your side needs to know about the website itself.

```
Website visitor ──> Vend88 backend ──(1) POST your endpoint──> Your chatbot
                    (dbapi.vend88.com) <──── { reply } ─────────┘
                                       <──(2) GET config (optional)── Your chatbot
```

1. **Required:** Vend88 calls your endpoint for every message.
2. **Optional:** your service calls Vend88 to read the assistant setup on its own, for example to cache it.

---

## 1. The endpoint you build

### `POST <your URL>`

The URL must be `https://`, or plain `http://` to a private address inside our AWS network (the planned setup: the chatbot runs on its own server next to ours and is not exposed to the internet). We call it server to server, so CORS does not matter.

**Request headers**

```
Content-Type: application/json
Authorization: Bearer <your API key>
```

You choose the API key. We send it on every call, so reject calls that don't carry it.

If your service is hosted on OpenAI Sites, also give us the site's service token. We then add `OAI-Sites-Authorization: Bearer <site token>` to every call. We do not follow redirects.

**Request body**

```json
{
  "channel": "website",
  "session_id": "w_3f9a1c...",
  "message": "How much does VendPOS cost?",
  "messages": [
    { "role": "user", "content": "Hi" },
    { "role": "assistant", "content": "Hi! How can I help?" },
    { "role": "user", "content": "How much does VendPOS cost?" }
  ],
  "assistant": {
    "name": "Vend88 Assistant",
    "instructions": "You are the Vend88 assistant. Answer questions about ...",
    "knowledge": "Pricing: ...\nHardware bundles: ...\nFAQs: ..."
  },
  "context": { "page": "/pricing" },
  "test": false
}
```

| Field | Type | Description |
|-------|------|-------------|
| `channel` | string | Which Vend88 module the chat came from. Today always `website`. Later: `dashboard`, `store_app`, `pos`, `qr_ordering`, `agent_portal`. |
| `session_id` | string | One visitor conversation. Same value for every message in that chat. |
| `message` | string | The new message (max 2,000 characters). Also the last item of `messages`. |
| `messages` | array | The conversation so far, oldest first, up to the last 20 turns. `role` is `user` or `assistant`. Vend88 stores the history, so your service can be stateless. |
| `assistant.instructions` | string | How the assistant should behave. Use it as the system prompt. |
| `assistant.knowledge` | string | Facts to answer from (prices, products, FAQs). Up to 50,000 characters. Add it to the system prompt or use it for retrieval. |
| `assistant.name` | string | Display name, if you want the bot to introduce itself. |
| `context.page` | string | Website page the visitor is on, e.g. `/pricing`. May be empty. |
| `test` | boolean | `true` when an admin is testing from the Agent Portal. You can leave these out of analytics or billing. |

Admins can change the instructions and knowledge at any time in the portal. Each request carries the current version, so read them from the request rather than hard-coding them.

**Response: 200**

```json
{
  "reply": "Here is our most popular terminal:",
  "images": [
    { "url": "https://cdn.example.com/sunmi-t3.jpg", "alt": "Sunmi T3 terminal" }
  ]
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `reply` | string | Yes, unless `images` is sent | Plain text. Line breaks are kept. Markdown and HTML are **not** rendered. Max 8,000 characters; anything longer is cut off. |
| `images` | array | No | Up to 4 images shown under the reply. Each item is `{ "url", "alt" }` or just the URL as a string. |
| `images[].url` | string | Yes | Must be a public `https://` link to a JPG, PNG, WebP or GIF. The visitor's browser loads it directly, so it must not need a login. `http://` links and anything else are dropped. |
| `images[].alt` | string | No | Short description, used for accessibility and as the hover text. Max 200 characters. |

Images show as thumbnails in the chat, and a visitor can click one to open it full size. A reply can be images only, with `reply` as an empty string. Earlier images are **not** sent back to you in `messages`, which carries text only.

**When our staff join a chat**

Vend88 staff can join a website chat from the Agent Portal and answer the visitor themselves. You don't need to build anything for this:

- While staff are in the chat, we do not call your endpoint for that `session_id`.
- When they leave, calls start again. What staff said is included in `messages` with the role `assistant`, so your bot knows what the visitor was already told.
- If staff join while your bot is still working on an answer, that answer is not shown.

**Errors and timeouts**

- The default timeout is **20 seconds**, which admins can set from 2 to 60 seconds in the portal.
- Any of these makes the visitor get the fallback reply instead of an error: no answer within the timeout, a non-200 status, or a body with neither `reply` nor `images`.
- The failure reason shows in the portal's Conversations tab, so a clear HTTP status helps us debug. A short code such as `{ "error": "test_only" }` is shown there too.

---

## 2. Reading the setup from Vend88 (optional)

You only need this if your service wants the assistant setup outside of a chat request.

### `GET https://dbapi.vend88.com/portal/ai/integration/config`

```
Authorization: Bearer <Vend88 integration key>
```

We create the integration key in the portal (it starts with `v88ai_`) and send it to you privately. If we rotate or revoke it, the old key stops working straight away.

**Response: 200**

```json
{
  "status_code": 200,
  "status_msg": "success",
  "data": {
    "assistant": {
      "name": "Vend88 Assistant",
      "instructions": "...",
      "knowledge": "...",
      "fallback_reply": "Thanks for your message! ..."
    },
    "channels": [
      { "id": "website", "label": "Website", "available": true, "enabled": true,
        "display_name": "VendPOS Assistant",
        "greeting": "Hi! ...", "suggestions": ["How much does VendPOS cost?"] },
      { "id": "pos", "label": "VendPOS", "available": false, "enabled": false,
        "display_name": "Vend88 Assistant", "greeting": "...", "suggestions": [] }
    ],
    "updated_at": "2026-12-11T03:20:00.000Z"
  }
}
```

`display_name` is the name each module shows in its chat (the website is branded VendPOS). If the bot introduces itself, use the name for the request's `channel`.

A missing or wrong key gets `401 { "message": "Invalid integration key" }`. Use `updated_at` to tell whether a cached copy is out of date.

---

## 3. Handover

| You send Vend88 | Vend88 sends you |
|-----------------|------------------|
| Endpoint URL (`https://...`) | Integration key `v88ai_...` (optional, only for section 2) |
| Your API key | |
| Site token, if hosted on OpenAI Sites | |

Send keys privately, not in this document. We enter your URL and key under **AI Management → Connection & test**. We then use the test chat there, where your endpoint gets `"test": true`, before the website starts using it.

### Quick self-test

```bash
curl -X POST https://<your URL> \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your API key>" \
  -d '{"channel":"website","session_id":"w_test0001","message":"Hi",
       "messages":[{"role":"user","content":"Hi"}],
       "assistant":{"name":"Vend88 Assistant",
                    "instructions":"Be helpful.","knowledge":""},
       "context":{"page":"/"},"test":true}'
# expect: {"reply":"..."} in well under 20 seconds
```
