"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import axios from "axios";
import { useAuth, isPortalUser, hasPermission, canSeeAllTeams } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import MainLayout from "@/components/layout/MainLayout";
import AdminSidebar from "@/components/layout/AdminSidebar";
import {
  Container, MainContent, ContentHeader, PageTitle, PageDescription, LoadingText,
  PrimaryButton, SecondaryButton, SearchInput, FormInput, FormTextarea, FormLabel,
  Modal, ModalContent, ModalTitle, ModalActions, ModalButton,
} from "@/components/ui/AdminPageLayout";

/**
 * Promotion Broadcast: write a promotion, pick stores' groups, check that each
 * can receive it, then send it. Sending needs a passed check of that exact
 * message and those groups, and a confirmation. Every send is listed below with
 * each group's result. Backend: routes/broadcast.js.
 */

type Channel = "wechat" | "whatsapp";
type State = "not_linked" | "consent_unverified" | "offline" | "ready" | "unknown";
interface Store { account_id: string; business_name: string; status: string; broadcast_allowed: boolean; }
interface Target { account_id: string; channel: Channel; }
type SendState = "pending" | "sending" | "sent" | "failed" | "expired" | "cancelled" | "unconfirmed";
interface Details { title: string; terms: string; starts_at: number; ends_at: number; }
interface Sent {
  id: string; message: string; reason: string; sent_by: string; created_at: string; can_retry: boolean;
  status: "unknown" | "queued" | "done" | "refused";
  details: Details | null;
  targets: (Target & { business_name: string; state: SendState })[];
}
interface Check { request_id: string; binding_revision: number | null; ready: boolean; sending_enabled: boolean; targets: (Target & { state: State })[]; }

const CHANNELS: { id: Channel; en: string; zh: string }[] = [
  { id: "wechat", en: "WeChat", zh: "微信" },
  { id: "whatsapp", en: "WhatsApp", zh: "WhatsApp" },
];

const Grid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.5rem;
  align-items: start;

  @media (max-width: 1200px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const Card = styled.section`
  background: white;
  border-radius: 16px;
  padding: 1.75rem 2rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);

  @media (max-width: 968px) {
    padding: 1.25rem;
  }
`;

const Heading = styled.h2`
  font-size: 1.125rem;
  font-weight: 700;
  color: #0a3655;
  margin: 0 0 1rem;
`;

const Note = styled.p`
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: #5c6b7a;
`;

const Banner = styled.div`
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 12px;
  padding: 0.875rem 1.25rem;
  margin-bottom: 1.5rem;
  font-size: 0.875rem;
  line-height: 1.5;
  color: #0a3655;

  a {
    color: #1d4ed8;
    font-weight: 600;
  }
`;

const ListTools = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 0.5rem;

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
    color: #0a3655;
    white-space: nowrap;
    cursor: pointer;
  }
`;

const StoreList = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 420px;
  overflow-y: auto;
`;

const StoreRow = styled.li`
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 0.25rem;

  & + & {
    border-top: 1px solid #eef2f7;
  }
`;

const StoreName = styled.div`
  flex: 1;
  min-width: 0;
  font-size: 0.9375rem;
  color: #0a3655;

  strong {
    display: block;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    font-size: 0.8125rem;
    color: #5c6b7a;
  }
`;

const ChannelLabel = styled.label<{ $disabled: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.875rem;
  color: ${p => p.$disabled ? "#8a97a6" : "#0a3655"};
  cursor: ${p => p.$disabled ? "default" : "pointer"};
`;

const Counter = styled.div<{ $over: boolean }>`
  margin-top: 0.375rem;
  text-align: right;
  font-size: 0.8125rem;
  color: ${p => p.$over ? "#b91c1c" : "#5c6b7a"};
`;

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1rem;
`;

const DetailsToggle = styled.label`
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  margin-top: 0.75rem;
  font-size: 0.875rem;
  line-height: 1.5;
  color: #0a3655;
  cursor: pointer;

  input {
    margin-top: 0.25rem;
  }
`;

const DetailsFields = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.875rem 1rem;
  margin: 0.875rem 0 0.5rem;

  > .wide {
    grid-column: 1 / -1;
  }

  @media (max-width: 968px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const Results = styled.ul`
  list-style: none;
  margin: 1.5rem 0 0;
  padding: 0;
  border-top: 1px solid #eef2f7;

  li {
    padding: 0.875rem 0;
    border-bottom: 1px solid #eef2f7;
    font-size: 0.875rem;
    line-height: 1.5;
    color: #5c6b7a;
  }

  strong {
    color: #0a3655;
  }
`;

const StateText = styled.span<{ $ok: boolean }>`
  font-weight: 600;
  color: ${p => p.$ok ? "#047857" : "#b45309"};
`;

const ErrorText = styled.p`
  margin: 1rem 0 0;
  font-size: 0.875rem;
  line-height: 1.5;
  color: #b91c1c;
`;

const Quote = styled.div`
  max-height: 220px;
  overflow-y: auto;
  margin: 0.75rem 0 1.25rem;
  padding: 0.875rem 1rem;
  border-radius: 10px;
  background: #f1f5f9;
  font-size: 0.9375rem;
  line-height: 1.5;
  color: #0a3655;
  white-space: pre-wrap;
  word-break: break-word;
`;

const GroupList = styled.ul`
  margin: 0 0 1rem;
  padding-left: 1.25rem;
  font-size: 0.9375rem;
  line-height: 1.6;
  color: #0a3655;
`;

const SentRow = styled.li`
  padding: 1.25rem 0;

  & + & {
    border-top: 1px solid #eef2f7;
  }

  p {
    margin: 0.25rem 0 0.625rem;
    max-width: 80ch;
    font-size: 0.9375rem;
    line-height: 1.5;
    color: #0a3655;
    white-space: pre-wrap;
    word-break: break-word;
  }
`;

const GroupResult = styled.div`
  font-size: 0.875rem;
  line-height: 1.6;
  color: #0a3655;
`;

const SendText = styled.span<{ $tone: "good" | "wait" | "bad" }>`
  font-weight: 600;
  color: ${p => p.$tone === "good" ? "#047857" : p.$tone === "bad" ? "#b91c1c" : "#b45309"};
`;

const auto = { width: "auto" };
const REFRESH_MS = 6000;
const fmt = (iso: string) => new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" });
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-AU", { dateStyle: "medium" });
const EMPTY_DETAILS = { title: "", terms: "", from: "", to: "" };
const keyOf = (t: Target) => `${t.channel}:${t.account_id}`;

export default function BroadcastPage() {
  const router = useRouter();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const zh = lang === "zh";
  const L = (en: string, zhText: string) => (zh ? zhText : en);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [stores, setStores] = useState<Store[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [limits, setLimits] = useState({ targets: 4, message: 1800 });
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [agreedOnly, setAgreedOnly] = useState(true);
  const [message, setMessage] = useState("");
  const [withDetails, setWithDetails] = useState(false);
  const [facts, setFacts] = useState(EMPTY_DETAILS);
  const [targets, setTargets] = useState<Target[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [checkError, setCheckError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState<{ rows: Sent[]; total: number; limit: number } | null>(null);
  const [sentPage, setSentPage] = useState(1);
  const [sentError, setSentError] = useState(false);
  const [retrying, setRetrying] = useState("");

  const allowed = !!token && isPortalUser(role) && canSeeAllTeams(adminProfile) && hasPermission(adminProfile, "manage_broadcast");

  useEffect(() => {
    if (isLoading) return;
    if (!token || !isPortalUser(role)) router.push("/login");
    else if (adminProfile && !allowed) router.push("/admin");
  }, [token, role, isLoading, adminProfile, allowed, router]);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await axios.post("/api/broadcast/stores", { token });
      setStores(res.data.data);
      setConnected(res.data.connected);
      setLimits(res.data.limits);
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || "error");
    }
  }, [token]);

  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  // Only the newest request may fill the list
  const sentRequest = useRef(0);
  const loadSent = useCallback(async () => {
    const n = ++sentRequest.current;
    try {
      const res = await axios.post("/api/broadcast/history", { token, page: sentPage });
      if (n !== sentRequest.current) return;
      setSent({ rows: res.data.data, total: res.data.total, limit: res.data.limit });
      setSentError(false);
    } catch {
      if (n === sentRequest.current) setSentError(true);
    }
  }, [token, sentPage]);

  useEffect(() => { if (allowed) loadSent(); }, [allowed, loadSent]);

  // Keep asking while something on the page has no final result
  const waiting = !!sent?.rows.some((m) => m.status === "queued" || m.status === "unknown");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(loadSent, REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting, loadSent]);

  const nameOf = useMemo(() => new Map((stores || []).map((s) => [s.account_id, s.business_name])), [stores]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const picked = new Set(targets.map((t) => t.account_id));
    // A picked store stays visible, so it can always be unticked
    return (stores || []).filter((s) => picked.has(s.account_id)
      || ((!agreedOnly || s.broadcast_allowed) && (!q || s.business_name.toLowerCase().includes(q))));
  }, [stores, search, agreedOnly, targets]);

  // A check only holds for the exact message and groups it was run on
  const resetCheck = () => { setCheck(null); setCheckError(""); };
  const toggle = (t: Target) => {
    resetCheck();
    setTargets((cur) => (cur.some((x) => keyOf(x) === keyOf(t)) ? cur.filter((x) => keyOf(x) !== keyOf(t)) : [...cur, t]));
  };

  // Whole days: from the start of the first to the end of the last
  const details: Details | undefined = withDetails ? {
    title: facts.title.trim(),
    terms: facts.terms.trim(),
    starts_at: new Date(`${facts.from}T00:00:00`).getTime(),
    ends_at: new Date(`${facts.to}T23:59:59`).getTime(),
  } : undefined;
  const detailsProblem = !details ? ""
    : !details.title || !details.terms || !facts.from || !facts.to ? L("Fill in all the promotion details, or untick them.", "请填写全部活动详情，或取消勾选。")
      : !(details.ends_at > details.starts_at) ? L("The last day must be on or after the first day.", "结束日期不能早于开始日期。")
        : details.ends_at <= Date.now() ? L("This promotion has already ended.", "该活动已结束。")
          : "";
  const setFact = (name: keyof typeof EMPTY_DETAILS, value: string) => { resetCheck(); setFacts((f) => ({ ...f, [name]: value })); };

  const run = async () => {
    setBusy(true);
    resetCheck();
    try {
      const res = await axios.post("/api/broadcast/preview", { token, message, targets, details });
      setCheck(res.data.data);
    } catch (err: any) {
      setCheckError(err?.response?.data?.message || L("The check didn't go through. Please try again.", "检查未完成，请重试。"));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!check || busy) return;
    setBusy(true);
    setCheckError("");
    try {
      const res = await axios.post("/api/broadcast/send", {
        token, message, targets, details, request_id: check.request_id, binding_revision: check.binding_revision,
      });
      const result: Sent = res.data.data;
      if (result.status === "refused") {
        setCheck(null);
        setCheckError(`${L("Nothing was sent.", "未发送任何信息。")} ${result.reason}`);
      } else {
        setCheck(null);
        setMessage("");
        setWithDetails(false);
        setFacts(EMPTY_DETAILS);
        setTargets([]);
        showToast(
          result.status === "unknown"
            ? L("We couldn't confirm it was accepted. See Sent promotions below.", "无法确认是否已受理，请查看下方发送记录。")
            : L("Handed over for sending. Results show below.", "已提交发送，结果见下方。"),
          result.status === "unknown" ? "error" : "success"
        );
      }
    } catch (err: any) {
      if (err?.response?.data?.message && err.response.status < 500) {
        setCheck(null);
        setCheckError(err.response.data.message);
      } else {
        // The check is kept: sending again uses the same id, so it cannot go out twice
        setCheckError(L("We lost the connection while sending. Look under Sent promotions first. If it isn't there, press Send again; it won't go out twice.", "发送时连接中断。请先查看下方发送记录；如没有记录，可再次点击发送，不会重复发送。"));
      }
    } finally {
      setConfirming(false);
      setBusy(false);
      if (sentPage === 1) loadSent(); else setSentPage(1);
    }
  };

  const retry = async (id: string) => {
    setRetrying(id);
    try {
      await axios.post("/api/broadcast/retry", { token, id });
    } catch (err: any) {
      showToast(err?.response?.data?.message || L("That didn't work. Please try again.", "操作失败，请重试。"), "error");
    } finally {
      setRetrying("");
      loadSent();
    }
  };

  const sendText: Record<SendState, { label: string; tone: "good" | "wait" | "bad" }> = {
    pending: { label: L("Waiting to send", "等待发送"), tone: "wait" },
    sending: { label: L("Sending", "发送中"), tone: "wait" },
    sent: { label: L("Sent", "已发送"), tone: "good" },
    failed: { label: L("Failed", "发送失败"), tone: "bad" },
    expired: { label: L("Expired, not sent", "已过期，未发送"), tone: "bad" },
    cancelled: { label: L("Cancelled", "已取消"), tone: "bad" },
    unconfirmed: { label: L("Not confirmed. Look in the group before sending again.", "结果不确定，请先到群内核对再决定是否重发。"), tone: "bad" },
  };
  const channelName = (id: Channel) => { const c = CHANNELS.find((x) => x.id === id)!; return zh ? c.zh : c.en; };

  const stateText: Record<State, { label: string; help: string }> = {
    ready: { label: L("Ready", "已就绪"), help: L("This group can receive the message.", "该群可以接收信息。") },
    not_linked: { label: L("No group linked", "未绑定群组"), help: L("Link this store's group in Interface, then check again.", "请在 Interface 中为该店铺绑定群组后重新检查。") },
    consent_unverified: { label: L("Not agreed", "未确认同意"), help: L("If the customer agreed, tick it on the store's page under Store Owner.", "如客户已同意，请在店铺页面的「店主」部分勾选。") },
    offline: { label: L("Sender offline", "发送端离线"), help: L("The sending robot or the group is unavailable. Check again later.", "发送机器人离线或群组不可用，请稍后重新检查。") },
    unknown: { label: L("Not confirmed", "无法确认"), help: L("The service gave no clear answer for this group, so treat it as not ready.", "服务未给出明确结果，请视为未就绪。") },
  };

  if (isLoading || (allowed && !stores && !loadError)) {
    return <Container><LoadingText>Loading...</LoadingText></Container>;
  }
  if (!allowed) return null;

  const title = L("Promotion Broadcast", "促销群发");
  const text = message.trim();
  const over = text.length > limits.message;
  const full = targets.length >= limits.targets;

  return (
    <MainLayout currentPage={title} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
      <Container>
        <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
        <MainContent>
          <ContentHeader>
            <PageTitle>{title}</PageTitle>
            <PageDescription>
              {L("Write a promotion and send it to stores' WeChat and WhatsApp groups.", "编写促销信息，并发送到店铺的微信群和 WhatsApp 群。")}
            </PageDescription>
          </ContentHeader>

          {!connected && (
            <Banner>
              {L("The broadcast service isn't connected, so messages can't be checked. ", "群发服务尚未连接，暂时无法检查。")}
              {hasPermission(adminProfile, "manage_system_settings")
                ? <Link href="/admin/settings">{L("Add its keys in System Settings", "前往系统设置添加密钥")}</Link>
                : L("Ask a super admin to add its keys.", "请联系超级管理员添加密钥。")}
            </Banner>
          )}

          {loadError ? (
            <Card>
              <Note>{L("Couldn't load the stores.", "加载店铺失败。")}</Note>
              <Actions><SecondaryButton type="button" onClick={load} style={auto}>{L("Try again", "重试")}</SecondaryButton></Actions>
            </Card>
          ) : (
            <Grid>
              <Card>
                <Heading>{L("Stores", "店铺")} ({L(`${targets.length} of ${limits.targets} groups picked`, `已选 ${targets.length} / ${limits.targets} 个群`)})</Heading>
                <ListTools>
                  <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("Search stores", "搜索店铺")} aria-label={L("Search stores", "搜索店铺")} />
                  <label>
                    <input type="checkbox" checked={agreedOnly} onChange={(e) => setAgreedOnly(e.target.checked)} />
                    {L("Agreed only", "仅显示已同意")}
                  </label>
                </ListTools>
                {shown.length === 0 ? (
                  <Note style={{ padding: "1.5rem 0" }}>
                    {agreedOnly && !search.trim()
                      ? L("No store has agreed to promotions yet. Tick it on a store's page under Store Owner, or untick Agreed only to see every store.", "暂无同意接收促销的店铺。请在店铺页面的「店主」部分勾选，或取消「仅显示已同意」查看所有店铺。")
                      : L("No stores match.", "没有匹配的店铺。")}
                  </Note>
                ) : (
                  <StoreList>
                    {shown.map((s) => (
                      <StoreRow key={s.account_id}>
                        <StoreName>
                          <strong title={s.business_name}>{s.business_name || s.account_id}</strong>
                          <span>{s.broadcast_allowed ? L("Agreed to promotions", "已同意接收促销") : L("Not agreed", "未同意")}</span>
                        </StoreName>
                        {CHANNELS.map((c) => {
                          const t = { account_id: s.account_id, channel: c.id };
                          const on = targets.some((x) => keyOf(x) === keyOf(t));
                          return (
                            <ChannelLabel key={c.id} $disabled={!on && full}>
                              <input type="checkbox" checked={on} disabled={busy || (!on && full)} onChange={() => toggle(t)} aria-label={`${s.business_name} ${c.en}`} />
                              {zh ? c.zh : c.en}
                            </ChannelLabel>
                          );
                        })}
                      </StoreRow>
                    ))}
                  </StoreList>
                )}
              </Card>

              <Card>
                <Heading>{L("Message", "信息内容")}</Heading>
                <FormLabel htmlFor="bc-message">{L("Plain text, sent the same to every group", "纯文本，所有群组内容相同")}</FormLabel>
                <FormTextarea id="bc-message" rows={8} value={message} disabled={busy} onChange={(e) => { resetCheck(); setMessage(e.target.value); }} />
                <Counter $over={over}>{text.length} / {limits.message}</Counter>
                <DetailsToggle>
                  <input type="checkbox" checked={withDetails} disabled={busy} onChange={(e) => { resetCheck(); setWithDetails(e.target.checked); }} />
                  <span>
                    {L("Give the group's robot the promotion details", "向群机器人提供活动详情")}
                    <Note>{L("So it can answer questions like \"When does this end?\". Customers don't see these as part of the message.", "便于机器人回答「活动什么时候结束？」等问题，不会附加在发送的信息中。")}</Note>
                  </span>
                </DetailsToggle>
                {withDetails && (
                  <DetailsFields>
                    <div className="wide">
                      <FormLabel htmlFor="bc-title">{L("Promotion name", "活动名称")}</FormLabel>
                      <FormInput id="bc-title" maxLength={120} value={facts.title} disabled={busy} onChange={(e) => setFact("title", e.target.value)} />
                    </div>
                    <div>
                      <FormLabel htmlFor="bc-from">{L("First day", "开始日期")}</FormLabel>
                      <FormInput id="bc-from" type="date" value={facts.from} disabled={busy} onChange={(e) => setFact("from", e.target.value)} />
                    </div>
                    <div>
                      <FormLabel htmlFor="bc-to">{L("Last day", "结束日期")}</FormLabel>
                      <FormInput id="bc-to" type="date" min={facts.from} value={facts.to} disabled={busy} onChange={(e) => setFact("to", e.target.value)} />
                    </div>
                    <div className="wide">
                      <FormLabel htmlFor="bc-terms">{L("Conditions", "活动条件")}</FormLabel>
                      <FormTextarea id="bc-terms" rows={3} maxLength={800} value={facts.terms} disabled={busy} onChange={(e) => setFact("terms", e.target.value)} placeholder={L("For example: first order only, one per store", "例如：仅限首次订购，每店一次")} />
                    </div>
                    {detailsProblem && <Note className="wide">{detailsProblem}</Note>}
                  </DetailsFields>
                )}
                <Actions>
                  {check?.ready ? (
                    <PrimaryButton type="button" onClick={() => setConfirming(true)} disabled={busy} style={auto}>
                      {L("Send...", "发送...")}
                    </PrimaryButton>
                  ) : (
                    <PrimaryButton type="button" onClick={run} disabled={busy || !connected || !text || over || !targets.length || !!detailsProblem} style={auto}>
                      {busy ? L("Checking...", "检查中...") : L("Check groups", "检查群组")}
                    </PrimaryButton>
                  )}
                  <Note>
                    {!check
                      ? L("Checking doesn't send anything.", "检查不会发送任何信息。")
                      : check.ready
                        ? L("Every group is ready.", "所有群组均已就绪。")
                        : check.targets.every((t) => t.state === "ready")
                          ? L("Every group is ready, but sending isn't open on the broadcast service yet.", "所有群组均已就绪，但群发服务尚未开放正式发送。")
                          : L("Fix or untick the groups below that aren't ready, then check again.", "请处理或取消下方未就绪的群组，然后重新检查。")}
                  </Note>
                </Actions>
                {checkError && <ErrorText role="alert">{checkError}</ErrorText>}
                {check && (
                  <Results role="status">
                    {check.targets.map((t) => {
                      const c = CHANNELS.find((x) => x.id === t.channel)!;
                      return (
                        <li key={keyOf(t)}>
                          <strong>{nameOf.get(t.account_id) || t.account_id} · {zh ? c.zh : c.en}</strong>{" "}
                          <StateText $ok={t.state === "ready"}>{stateText[t.state].label}</StateText>
                          <br />
                          {stateText[t.state].help}
                        </li>
                      );
                    })}
                  </Results>
                )}
              </Card>
            </Grid>
          )}

          <Card style={{ marginTop: "1.5rem" }}>
            <Heading>{L("Sent promotions", "发送记录")}</Heading>
            {sentError && <ErrorText role="alert">{L("Couldn't load the latest results.", "加载最新结果失败。")} <button type="button" onClick={loadSent}>{L("Try again", "重试")}</button></ErrorText>}
            {sent && sent.rows.length === 0 && <Note>{L("Nothing has been sent yet.", "暂无发送记录。")}</Note>}
            {sent && sent.rows.length > 0 && (
              <>
                <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {sent.rows.map((m) => (
                    <SentRow key={m.id}>
                      <Note>{fmt(m.created_at)} · {m.sent_by}</Note>
                      <p>{m.message}</p>
                      {m.details && <Note>{m.details.title} · {fmtDay(m.details.starts_at)} – {fmtDay(m.details.ends_at)} · {m.details.terms}</Note>}
                      {m.status === "refused" ? (
                        <GroupResult>
                          <SendText $tone="bad">{L("Not sent", "未发送")}</SendText> {m.reason}
                          <br />{m.targets.map((t) => `${t.business_name} · ${channelName(t.channel)}`).join(", ")}
                        </GroupResult>
                      ) : m.targets.map((t) => (
                        <GroupResult key={keyOf(t)}>
                          {t.business_name} · {channelName(t.channel)}{" "}
                          {m.status === "unknown"
                            ? <SendText $tone="wait">{L("Not confirmed yet", "尚未确认")}</SendText>
                            : <SendText $tone={sendText[t.state].tone}>{sendText[t.state].label}</SendText>}
                        </GroupResult>
                      ))}
                      {m.status === "unknown" && (
                        <Actions>
                          {m.can_retry && (
                            <SecondaryButton type="button" onClick={() => retry(m.id)} disabled={!!retrying} style={auto}>
                              {retrying === m.id ? L("Trying...", "重试中...") : L("Try again", "重试")}
                            </SecondaryButton>
                          )}
                          <Note>{L("The broadcast service didn't confirm this. Trying again can't send it twice.", "群发服务未确认受理。重试不会重复发送。")}</Note>
                        </Actions>
                      )}
                    </SentRow>
                  ))}
                </ul>
                {sent.total > sent.limit && (
                  <Actions>
                    <SecondaryButton type="button" disabled={sentPage <= 1} onClick={() => setSentPage(sentPage - 1)} style={auto}>{L("Previous", "上一页")}</SecondaryButton>
                    <Note>{sentPage} / {Math.ceil(sent.total / sent.limit)}</Note>
                    <SecondaryButton type="button" disabled={sentPage * sent.limit >= sent.total} onClick={() => setSentPage(sentPage + 1)} style={auto}>{L("Next", "下一页")}</SecondaryButton>
                  </Actions>
                )}
              </>
            )}
          </Card>

          <Modal $show={confirming && !!check} onClick={() => !busy && setConfirming(false)}>
            {confirming && check && (
              <ModalContent role="dialog" aria-modal="true" aria-label={L("Send this promotion?", "发送此促销信息？")} style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
                <ModalTitle>{L("Send this promotion?", "发送此促销信息？")}</ModalTitle>
                <Quote>{text}</Quote>
                {details && <Note style={{ marginBottom: "1.25rem" }}>{L("The robot will also know:", "机器人还会知道：")} {details.title} · {fmtDay(details.starts_at)} – {fmtDay(details.ends_at)} · {details.terms}</Note>}
                <FormLabel as="div">{L(`Goes to ${check.targets.length} ${check.targets.length === 1 ? "group" : "groups"}`, `将发送到 ${check.targets.length} 个群`)}</FormLabel>
                <GroupList>
                  {check.targets.map((t) => <li key={keyOf(t)}>{nameOf.get(t.account_id) || t.account_id} · {channelName(t.channel)}</li>)}
                </GroupList>
                <Note>{L("Everyone in these groups will see it. It can't be taken back from here.", "群内所有人都会看到，且无法从此处撤回。")}</Note>
                <ModalActions style={{ marginTop: "1.5rem" }}>
                  <ModalButton disabled={busy} onClick={() => setConfirming(false)}>{L("Cancel", "取消")}</ModalButton>
                  <ModalButton $primary disabled={busy} onClick={send}>{busy ? L("Sending...", "发送中...") : L("Send now", "立即发送")}</ModalButton>
                </ModalActions>
              </ModalContent>
            )}
          </Modal>
        </MainContent>
      </Container>
    </MainLayout>
  );
}
