"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styled from "styled-components";
import axios from "axios";
import { useAuth, isPortalUser, hasPermission, canSeeAllTeams } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { setWaitingTickets } from "@/lib/waitingChats";
import MainLayout from "@/components/layout/MainLayout";
import AdminSidebar from "@/components/layout/AdminSidebar";
import {
  Container, MainContent, ContentHeader, PageTitle, PageDescription, LoadingText,
  PrimaryButton, SecondaryButton, FormTextarea, FormLabel,
} from "@/components/ui/AdminPageLayout";

/**
 * Support Tickets: customers who sent "talk to human" in their WeChat or
 * WhatsApp group. Staff take a ticket (the robot then leaves that customer to
 * them), reply into the group, and write down how it was solved.
 * Backend: routes/tickets.js.
 */

type View = "open" | "mine" | "solved";
type ReplyState = "pending" | "sending" | "sent" | "failed" | "cancelled" | "expired" | "unconfirmed";
interface Ticket {
  id: string; number: string; title: string; customer: string; group: string; business_name: string;
  channel: "wechat" | "whatsapp"; status: string; assignee_name: string; mine: boolean;
  created_at: string | null; updated_at: string | null; revision: number | null;
}
interface TicketEvent { type: "reply" | "customer" | "asked" | "update"; at: string | null; by: string; text: string; assigned_to?: string; status?: string; state?: ReplyState; request_id?: string; }
interface Detail extends Ticket { taken: boolean; resolution: string; promotion: string; context_missing: boolean; turns: { role: "customer" | "robot"; text: string }[]; events: TicketEvent[]; }
interface Limits { reply: number; note: number; resolution: number; }

const LIST_MS = 30000;
const OPEN_MS = 30000;
const SENDING_MS = 5000;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "");
const isSolved = (status: string) => status === "resolved" || status === "closed";

const Panes = styled.div<{ $open: boolean }>`
  display: grid;
  grid-template-columns: minmax(280px, 2fr) minmax(0, 3fr);
  gap: 1.5rem;
  align-items: start;

  /* One at a time when there is no room for both */
  @media (max-width: 1200px) {
    grid-template-columns: minmax(0, 1fr);

    > :first-child {
      display: ${p => p.$open ? "none" : "block"};
    }
    > :last-child {
      display: ${p => p.$open ? "block" : "none"};
    }
  }
`;

const Card = styled.section`
  background: white;
  border-radius: 16px;
  padding: 1.5rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);

  @media (max-width: 968px) {
    padding: 1.25rem;
  }
`;

const Tabs = styled.div`
  display: flex;
  gap: 0.25rem;
  margin-bottom: 0.75rem;
`;

const Tab = styled.button<{ $active: boolean }>`
  padding: 0.5rem 0.875rem;
  border: none;
  border-radius: 8px;
  background: ${p => p.$active ? "#3b82f6" : "transparent"};
  color: ${p => p.$active ? "white" : "#0a3655"};
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: ${p => p.$active ? "#3b82f6" : "rgba(59, 130, 246, 0.08)"};
  }
`;

const List = styled.ul`
  list-style: none;
  margin: 0 -0.75rem;
  padding: 0;

  li + li {
    border-top: 1px solid #eef2f7;
  }
`;

const Row = styled.button<{ $active: boolean }>`
  display: block;
  width: 100%;
  padding: 0.875rem 0.75rem;
  border: none;
  border-radius: 8px;
  background: ${p => p.$active ? "#eff6ff" : "transparent"};
  text-align: left;
  font: inherit;
  cursor: pointer;

  &:hover {
    background: ${p => p.$active ? "#eff6ff" : "#f8fafc"};
  }
  &:focus-visible {
    outline: 2px solid #3b82f6;
    outline-offset: -2px;
  }

  strong {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    margin: 0.25rem 0;
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1.4;
    color: #0a3655;
    word-break: break-word;
  }
`;

const RowTop = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.8125rem;
  color: #5c6b7a;
`;

const Note = styled.p`
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: #5c6b7a;
`;

const Status = styled.span<{ $tone: "new" | "busy" | "done" }>`
  font-size: 0.8125rem;
  font-weight: 600;
  white-space: nowrap;
  color: ${p => p.$tone === "new" ? "#b91c1c" : p.$tone === "busy" ? "#b45309" : "#047857"};
`;

const Heading = styled.h2`
  margin: 0.25rem 0 0.375rem;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.4;
  color: #0a3655;
  word-break: break-word;
`;

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1rem;
`;

const Talk = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  max-height: 52vh;
  overflow-y: auto;
  margin: 1.25rem 0;
  padding: 1.25rem 0;
  border-top: 1px solid #eef2f7;
  border-bottom: 1px solid #eef2f7;
`;

// The customer on the left, our side (robot or staff) on the right
const Turn = styled.div<{ $ours: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: ${p => p.$ours ? "flex-end" : "flex-start"};
  gap: 0.25rem;

  > div {
    max-width: 85%;
    padding: 0.625rem 0.875rem;
    border-radius: 12px;
    background: ${p => p.$ours ? "#dbeafe" : "#f1f5f9"};
    font-size: 0.9375rem;
    line-height: 1.5;
    color: #0a3655;
    white-space: pre-wrap;
    word-break: break-word;
  }
`;

const StaffNote = styled.div`
  padding: 0.625rem 0.875rem;
  border-radius: 12px;
  background: #fffbeb;
  font-size: 0.875rem;
  line-height: 1.5;
  color: #0a3655;
  white-space: pre-wrap;
  word-break: break-word;
`;

const EventLine = styled.div`
  text-align: center;
  font-size: 0.8125rem;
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

const Public = styled.p`
  margin: 0 0 0.625rem;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.5;
  color: #b45309;
`;

const ErrorText = styled.p`
  margin: 0.75rem 0 0;
  font-size: 0.875rem;
  line-height: 1.5;
  color: #b91c1c;
`;

const auto = { width: "auto" };

function useText() {
  const { lang } = useLanguage();
  const zh = lang === "zh";
  const L = (en: string, zhText: string) => (zh ? zhText : en);
  const statusText = (s: string) => ({
    new: L("New", "待处理"),
    in_progress: L("In progress", "处理中"),
    waiting_customer: L("Waiting for customer", "待客户补充"),
    resolved: L("Solved", "已解决"),
    closed: L("Closed", "已关闭"),
  } as Record<string, string>)[s] || s;
  const tone = (s: string): "new" | "busy" | "done" => (s === "new" ? "new" : isSolved(s) ? "done" : "busy");
  const channel = (c: Ticket["channel"]) => (c === "whatsapp" ? "WhatsApp" : L("WeChat", "微信"));
  return { L, statusText, tone, channel };
}

export default function TicketsPage() {
  const router = useRouter();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { L, statusText, tone, channel } = useText();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [view, setView] = useState<View>("open");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<{ rows: Ticket[]; total: number; limit: number; complete: boolean } | null>(null);
  const [connected, setConnected] = useState(true);
  const [limits, setLimits] = useState<Limits>({ reply: 1200, note: 2000, resolution: 4000 });
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");

  const allowed = !!token && isPortalUser(role) && canSeeAllTeams(adminProfile) && hasPermission(adminProfile, "manage_ai");

  useEffect(() => {
    if (isLoading) return;
    if (!token || !isPortalUser(role)) router.push("/login");
    else if (adminProfile && !allowed) router.push("/admin");
  }, [token, role, isLoading, adminProfile, allowed, router]);

  // Only the newest request may fill the list
  const request = useRef(0);
  const load = useCallback(async () => {
    const n = ++request.current;
    try {
      const res = await axios.post("/api/tickets/list", { token, view, page });
      if (n !== request.current) return;
      const { data, total, limit, complete, waiting } = res.data;
      setConnected(res.data.connected);
      setList({ rows: data, total, limit: limit || 25, complete: complete !== false });
      if (res.data.limits) setLimits(res.data.limits);
      setWaitingTickets(waiting);
      setError("");
    } catch (err: any) {
      if (n === request.current) setError(err?.response?.data?.message || "error");
    }
  }, [token, view, page]);

  useEffect(() => {
    if (!allowed) return;
    load();
    const timer = setInterval(load, LIST_MS);
    return () => clearInterval(timer);
  }, [allowed, load]);

  const show = (next: View) => { setView(next); setPage(1); setList(null); };

  if (isLoading || !adminProfile) return <Container><LoadingText>Loading...</LoadingText></Container>;
  if (!allowed) return null;

  const title = L("Support Tickets", "客服工单");
  const pages = list ? Math.max(Math.ceil(list.total / list.limit), 1) : 1;

  return (
    <MainLayout currentPage={title} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
      <Container>
        <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
        <MainContent>
          <ContentHeader>
            <PageTitle>{title}</PageTitle>
            <PageDescription>
              {L("Customers who asked for a person in their WeChat or WhatsApp group.", "客户在微信群或 WhatsApp 群中请求人工服务。")}
            </PageDescription>
          </ContentHeader>

          {!connected ? (
            <Banner>
              {L("Support tickets aren't connected yet. ", "客服工单尚未连接。")}
              {hasPermission(adminProfile, "manage_system_settings")
                ? <Link href="/admin/settings">{L("Add the ticket key in System Settings", "前往系统设置添加工单密钥")}</Link>
                : L("Ask a super admin to add the ticket key.", "请联系超级管理员添加工单密钥。")}
            </Banner>
          ) : (
            <Panes $open={!!openId}>
              <Card>
                <Tabs role="group" aria-label={L("Which tickets", "工单筛选")}>
                  {([["open", L("Open", "未完成")], ["mine", L("Mine", "我的")], ["solved", L("Solved", "已解决")]] as [View, string][]).map(([id, label]) => (
                    <Tab key={id} type="button" $active={view === id} aria-pressed={view === id} onClick={() => show(id)}>{label}</Tab>
                  ))}
                </Tabs>
                {error && (
                  <ErrorText role="alert" style={{ marginBottom: "0.75rem" }}>
                    {L("Couldn't load the latest tickets.", "加载最新工单失败。")} {error !== "error" && error}{" "}
                    <button type="button" onClick={load}>{L("Try again", "重试")}</button>
                  </ErrorText>
                )}
                {!list && !error && <Note style={{ padding: "1rem 0" }}>{L("Loading tickets...", "正在加载工单...")}</Note>}
                {list && !list.complete && <Note>{L("There are too many tickets to load them all, so some may be missing here.", "工单过多，未能全部加载，列表可能不完整。")}</Note>}
                {list && list.rows.length === 0 && (
                  <Note style={{ padding: "1rem 0" }}>
                    {view === "open"
                      ? L("No open tickets. A ticket appears here within about a minute after a customer sends \"talk to human\" in their group.", "暂无未完成的工单。客户在群内发送「转人工」后，约一分钟内会显示在这里。")
                      : view === "mine" ? L("You have no open tickets.", "您没有未完成的工单。") : L("Nothing solved yet.", "暂无已解决的工单。")}
                  </Note>
                )}
                {list && list.rows.length > 0 && (
                  <List>
                    {list.rows.map((t) => (
                      <li key={t.id}>
                        <Row type="button" $active={t.id === openId} aria-current={t.id === openId || undefined} onClick={() => setOpenId(t.id)}>
                          <RowTop>
                            <Status $tone={tone(t.status)}>{statusText(t.status)}</Status>
                            <span>{fmt(t.updated_at)}</span>
                          </RowTop>
                          <strong>{t.title || t.number}</strong>
                          <Note as="span">
                            {[t.customer, t.business_name || t.group, channel(t.channel), t.number].filter(Boolean).join(" · ")}
                            {t.assignee_name && ` · ${t.mine ? L("You", "您") : t.assignee_name}`}
                          </Note>
                        </Row>
                      </li>
                    ))}
                  </List>
                )}
                {pages > 1 && (
                  <Actions>
                    <SecondaryButton type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} style={auto}>{L("Previous", "上一页")}</SecondaryButton>
                    <Note>{page} / {pages}</Note>
                    <SecondaryButton type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} style={auto}>{L("Next", "下一页")}</SecondaryButton>
                  </Actions>
                )}
              </Card>

              {openId ? (
                // A fresh copy per ticket, so a draft can never end up on another customer's
                <TicketPanel key={openId} id={openId} token={token!} limits={limits} onChanged={load} onClose={() => setOpenId("")} />
              ) : (
                <Card><Note>{L("Pick a ticket to read it and reply.", "选择工单以查看并回复。")}</Note></Card>
              )}
            </Panes>
          )}
        </MainContent>
      </Container>
    </MainLayout>
  );
}

function TicketPanel({ id, token, limits, onChanged, onClose }: { id: string; token: string; limits: Limits; onChanged: () => void; onClose: () => void }) {
  const { L, statusText, tone, channel } = useText();
  const { showToast } = useToast();

  const [ticket, setTicket] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"" | "update" | "reply">("");
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");
  const [form, setForm] = useState<"" | "note" | "solve">("");
  const [text, setText] = useState("");
  // A reply whose outcome we don't know. It is sent again exactly as it was,
  // under the same id, so it cannot reach the group twice.
  const [unsure, setUnsure] = useState(false);
  const attempt = useRef<{ request_id: string; message: string; revision: number | null } | null>(null);

  // A slow answer must not put an older copy back
  const apply = useCallback((next: Detail) => {
    setTicket((cur) => (cur && (next.revision ?? 0) < (cur.revision ?? 0) ? cur : next));
    setLoadError("");
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await axios.post("/api/tickets/get", { token, id });
      apply(res.data.data);
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || L("Couldn't load this ticket.", "加载工单失败。"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, id, apply]);

  useEffect(() => { load(); }, [load]);
  const sending = !!ticket?.events.some((e) => e.state === "pending" || e.state === "sending");
  useEffect(() => {
    const timer = setInterval(load, sending ? SENDING_MS : OPEN_MS);
    return () => clearInterval(timer);
  }, [load, sending]);

  // Show the newest message when something was added
  const talk = useRef<HTMLDivElement>(null);
  const size = ticket ? ticket.turns.length + ticket.events.length : 0;
  useEffect(() => { if (talk.current) talk.current.scrollTop = talk.current.scrollHeight; }, [size]);

  const failed = (err: any, fallback: string) => {
    const body = err?.response?.data;
    if (body?.data) apply(body.data);
    setError(body?.message || fallback);
  };

  const update = async (change: { status: string; take?: boolean; note?: string; resolution?: string }) => {
    if (!ticket || busy) return;
    setBusy("update");
    setError("");
    try {
      const res = await axios.post("/api/tickets/update", { token, id, revision: ticket.revision, ...change });
      apply(res.data.data);
      setForm("");
      setText("");
      onChanged();
    } catch (err) {
      failed(err, L("We lost the connection. Check whether the change shows before trying again.", "连接中断，请先确认更改是否已生效再重试。"));
      load();
    } finally {
      setBusy("");
    }
  };

  const send = async () => {
    if (!ticket || busy) return;
    const message = reply.trim();
    if (!attempt.current || attempt.current.message !== message) {
      attempt.current = { request_id: `reply-${crypto.randomUUID()}`, message, revision: ticket.revision };
    } else if (attempt.current.revision === null) {
      attempt.current.revision = ticket.revision;
    }
    setBusy("reply");
    setError("");
    try {
      const res = await axios.post("/api/tickets/reply", { token, id, ...attempt.current });
      if (res.data.data) apply(res.data.data); else load();
      attempt.current = null;
      setUnsure(false);
      setReply("");
      showToast(L("Handed over for sending. The result shows in the conversation.", "已提交发送，结果会显示在对话中。"), "success");
      onChanged();
    } catch (err: any) {
      const status = err?.response?.status;
      // Refused for certain: next time use the ticket as it is then
      if (status && status < 500 && attempt.current) attempt.current.revision = null;
      setUnsure(!status || status >= 500);
      failed(err, L("We lost the connection. Press Send again; it can't go out twice.", "连接中断，请再次点击发送，不会重复发送。"));
    } finally {
      setBusy("");
    }
  };

  if (!ticket) {
    return (
      <Card>
        {loadError ? <ErrorText role="alert" style={{ marginTop: 0 }}>{loadError}</ErrorText> : <Note>{L("Loading ticket...", "正在加载工单...")}</Note>}
        <Actions>
          {loadError && <SecondaryButton type="button" onClick={load} style={auto}>{L("Try again", "重试")}</SecondaryButton>}
          <SecondaryButton type="button" onClick={onClose} style={auto}>{L("Back to tickets", "返回列表")}</SecondaryButton>
        </Actions>
      </Card>
    );
  }

  const solved = isSolved(ticket.status);
  const over = reply.trim().length > limits.reply;
  const replyText: Record<ReplyState, { label: string; bad?: boolean }> = {
    pending: { label: L("Waiting to send", "等待发送") },
    sending: { label: L("Sending", "发送中") },
    sent: { label: L("Sent", "已发送") },
    failed: { label: L("Failed, not sent", "发送失败"), bad: true },
    cancelled: { label: L("Cancelled, not sent", "已取消，未发送"), bad: true },
    expired: { label: L("Expired, not sent", "已过期，未发送"), bad: true },
    unconfirmed: { label: L("Not confirmed. Look in the group before sending again.", "结果不确定，请先到群内核对再决定是否重发。"), bad: true },
  };

  return (
    <Card aria-label={ticket.number}>
      <RowTop>
        <span>{ticket.number}</span>
        <SecondaryButton type="button" onClick={onClose} style={{ ...auto, padding: "0.375rem 0.875rem" }}>{L("Close", "关闭")}</SecondaryButton>
      </RowTop>
      <Heading>{ticket.title || ticket.number}</Heading>
      <Note>
        {[ticket.customer, ticket.business_name, `${channel(ticket.channel)}${ticket.group ? `: ${ticket.group}` : ""}`].filter(Boolean).join(" · ")}
      </Note>
      <Note>
        <Status $tone={tone(ticket.status)}>{statusText(ticket.status)}</Status>
        {ticket.assignee_name && ` · ${ticket.mine ? L("You have this ticket", "由您处理") : L(`${ticket.assignee_name} has this ticket`, `由 ${ticket.assignee_name} 处理`)}`}
        {ticket.taken && ` · ${L("The robot is paused for this customer", "机器人已暂停回答该客户")}`}
      </Note>

      <Actions>
        {ticket.status === "new" && (
          <PrimaryButton type="button" disabled={!!busy} onClick={() => update({ status: "in_progress", take: true })} style={auto}>{L("Take ticket", "接单")}</PrimaryButton>
        )}
        {ticket.taken && !ticket.mine && (
          <SecondaryButton type="button" disabled={!!busy} onClick={() => update({ status: ticket.status, take: true })} style={auto}>{L("Take over", "转由我处理")}</SecondaryButton>
        )}
        {ticket.status === "in_progress" && (
          <SecondaryButton type="button" disabled={!!busy} onClick={() => update({ status: "waiting_customer" })} style={auto}>{L("Waiting for customer", "待客户补充")}</SecondaryButton>
        )}
        {ticket.status === "waiting_customer" && (
          <SecondaryButton type="button" disabled={!!busy} onClick={() => update({ status: "in_progress" })} style={auto}>{L("Back to in progress", "继续处理")}</SecondaryButton>
        )}
        {ticket.taken && (
          <SecondaryButton type="button" disabled={!!busy} aria-expanded={form === "solve"} onClick={() => { setForm(form === "solve" ? "" : "solve"); setText(""); }} style={auto}>{L("Solve...", "解决...")}</SecondaryButton>
        )}
        {ticket.status === "resolved" && (
          <SecondaryButton type="button" disabled={!!busy} onClick={() => update({ status: "in_progress", take: true })} style={auto}>{L("Reopen", "重新处理")}</SecondaryButton>
        )}
        {!solved && (
          <SecondaryButton type="button" disabled={!!busy} aria-expanded={form === "note"} onClick={() => { setForm(form === "note" ? "" : "note"); setText(""); }} style={auto}>{L("Add note...", "添加备注...")}</SecondaryButton>
        )}
      </Actions>
      {ticket.status === "new" && <Note style={{ marginTop: "0.5rem" }}>{L("Taking it pauses the robot for this customer and lets you reply.", "接单后机器人会暂停回答该客户，您即可回复。")}</Note>}

      {form && (
        <form style={{ marginTop: "1rem" }} onSubmit={(e) => {
          e.preventDefault();
          update(form === "solve" ? { status: "resolved", resolution: text } : { status: ticket.status, note: text });
        }}>
          <FormLabel htmlFor="tk-form">{form === "solve" ? L("How was it solved?", "如何解决的？") : L("Note for staff", "内部备注")}</FormLabel>
          <FormTextarea id="tk-form" rows={3} autoFocus maxLength={form === "solve" ? limits.resolution : limits.note} value={text} disabled={!!busy} onChange={(e) => setText(e.target.value)} />
          <Note>
            {form === "solve"
              ? L("Kept on the ticket, not sent to the group. The robot starts answering this customer again once they have no other open ticket.", "仅保存在工单中，不会发送到群内。该客户没有其他未完成工单后，机器人会恢复回答。")
              : L("Only staff see this. It isn't sent to the group.", "仅内部可见，不会发送到群内。")}
            {form === "solve" && sending && ` ${L("A reply is still waiting to send; solving now will cancel it.", "仍有回复等待发送，现在解决会取消该回复。")}`}
          </Note>
          <Actions>
            <PrimaryButton type="submit" disabled={!!busy || !text.trim()} style={auto}>{form === "solve" ? L("Mark as solved", "标记为已解决") : L("Save note", "保存备注")}</PrimaryButton>
            <SecondaryButton type="button" disabled={!!busy} onClick={() => setForm("")} style={auto}>{L("Cancel", "取消")}</SecondaryButton>
          </Actions>
        </form>
      )}

      {ticket.promotion && (
        <StaffNote style={{ marginTop: "1rem" }}>
          <Note as="span">{L("About this promotion", "关于此促销")}</Note><br />{ticket.promotion}
        </StaffNote>
      )}

      <Talk ref={talk} tabIndex={0} role="log" aria-label={L("Conversation", "对话")}>
        {ticket.context_missing && <EventLine>{L("What was said before this wasn't recorded. Look in the group.", "未记录此前对话，请到群内查看。")}</EventLine>}
        {ticket.turns.map((m, i) => (
          <Turn key={i} $ours={m.role === "robot"}>
            <Note as="span">{m.role === "robot" ? L("Robot", "机器人") : ticket.customer || L("Customer", "客户")}</Note>
            <div>{m.text}</div>
          </Turn>
        ))}
        <EventLine>{L("Asked for a person", "请求人工服务")} · {fmt(ticket.created_at)}</EventLine>
        {ticket.events.map((e, i) => {
          if (e.type === "asked") return (
            <EventLine key={i}>{L("Asked for a person again", "再次请求人工服务")}{e.text && `: ${e.text}`} · {fmt(e.at)}</EventLine>
          );
          if (e.type === "update") return (
            <div key={i}>
              {(e.status || e.assigned_to) && (
                <EventLine>
                  {[
                    e.status ? statusText(e.status) : "",
                    e.assigned_to ? L(`${e.assigned_to} has the ticket`, `由 ${e.assigned_to} 处理`) : e.by,
                    fmt(e.at),
                  ].filter(Boolean).join(" · ")}
                </EventLine>
              )}
              {e.text && <StaffNote><Note as="span">{[L("Staff note", "内部备注"), e.by, fmt(e.at)].filter(Boolean).join(" · ")}</Note><br />{e.text}</StaffNote>}
            </div>
          );
          const state = e.state && replyText[e.state];
          return (
            <Turn key={e.request_id || i} $ours={e.type === "reply"}>
              <Note as="span">{[e.type === "reply" ? e.by || L("Staff", "客服") : ticket.customer || L("Customer", "客户"), fmt(e.at)].filter(Boolean).join(" · ")}</Note>
              <div>{e.text}</div>
              {state && <Note as="span" style={{ color: state.bad ? "#b91c1c" : undefined, fontWeight: 600 }}>{state.label}</Note>}
            </Turn>
          );
        })}
        {ticket.resolution && <StaffNote><Note as="span">{L("Solution", "处理结果")}</Note><br />{ticket.resolution}</StaffNote>}
      </Talk>

      {ticket.taken && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <FormLabel htmlFor="tk-reply">{L("Reply in the group", "在群内回复")}</FormLabel>
          <Public>
            {L(`Everyone in this ${channel(ticket.channel)} group will see your reply. Don't send private details.`, `此${channel(ticket.channel)}群的所有成员都会看到回复，请勿发送私密信息。`)}
          </Public>
          <FormTextarea id="tk-reply" rows={4} value={reply} disabled={!!busy || unsure} onChange={(e) => setReply(e.target.value)} />
          <Note style={{ textAlign: "right", color: over ? "#b91c1c" : undefined }}>{reply.trim().length} / {limits.reply}</Note>
          <Actions style={{ marginTop: 0 }}>
            <PrimaryButton type="submit" disabled={!!busy || !reply.trim() || over} style={auto}>
              {busy === "reply" ? L("Sending...", "发送中...") : unsure ? L("Send again", "再次发送") : L("Send to group", "发送到群")}
            </PrimaryButton>
            {unsure && (
              <SecondaryButton type="button" disabled={!!busy} onClick={() => { attempt.current = null; setUnsure(false); setError(""); setReply(""); }} style={auto}>
                {L("Discard it", "放弃此回复")}
              </SecondaryButton>
            )}
          </Actions>
        </form>
      )}
      {error && <ErrorText role="alert">{error}</ErrorText>}
      {loadError && <ErrorText role="alert">{L("Couldn't load the latest version of this ticket.", "加载工单最新内容失败。")} {loadError}</ErrorText>}
    </Card>
  );
}
