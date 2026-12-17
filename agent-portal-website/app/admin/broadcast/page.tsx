"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import axios from "axios";
import { useAuth, isPortalUser, hasPermission, canSeeAllTeams } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import MainLayout from "@/components/layout/MainLayout";
import AdminSidebar from "@/components/layout/AdminSidebar";
import {
  Container, MainContent, ContentHeader, PageTitle, PageDescription, LoadingText,
  PrimaryButton, SecondaryButton, SearchInput, FormTextarea, FormLabel,
} from "@/components/ui/AdminPageLayout";

/**
 * Promotion Broadcast: write a promotion, pick stores' groups, and check whether
 * each could receive it. Nothing is sent from here yet - the sending service has
 * only opened its check. Backend: routes/broadcast.js.
 */

type Channel = "wechat" | "whatsapp";
type State = "not_linked" | "consent_unverified" | "offline" | "ready" | "unknown";
interface Store { account_id: string; business_name: string; status: string; broadcast_allowed: boolean; }
interface Target { account_id: string; channel: Channel; }
interface Check { ready: boolean; sending_enabled: boolean; targets: (Target & { state: State })[]; }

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

const auto = { width: "auto" };
const keyOf = (t: Target) => `${t.channel}:${t.account_id}`;

export default function BroadcastPage() {
  const router = useRouter();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { lang } = useLanguage();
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
  const [targets, setTargets] = useState<Target[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [checkError, setCheckError] = useState("");
  const [busy, setBusy] = useState(false);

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

  const run = async () => {
    setBusy(true);
    resetCheck();
    try {
      const res = await axios.post("/api/broadcast/preview", { token, message, targets });
      setCheck(res.data.data);
    } catch (err: any) {
      setCheckError(err?.response?.data?.message || L("The check didn't go through. Please try again.", "检查未完成，请重试。"));
    } finally {
      setBusy(false);
    }
  };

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
              {L("Write a promotion and check which stores' groups can receive it. Nothing is sent yet.", "编写促销信息，并检查哪些店铺的群组可以接收。目前不会发送任何信息。")}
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
                <Actions>
                  <PrimaryButton type="button" onClick={run} disabled={busy || !connected || !text || over || !targets.length} style={auto}>
                    {busy ? L("Checking...", "检查中...") : L("Check groups", "检查群组")}
                  </PrimaryButton>
                  <Note>{L("Sending will be added here once it opens.", "正式发送开放后将在此处提供。")}</Note>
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
        </MainContent>
      </Container>
    </MainLayout>
  );
}
