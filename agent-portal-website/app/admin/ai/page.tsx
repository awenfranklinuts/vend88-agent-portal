"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  PrimaryButton, SecondaryButton, SearchInput, FilterSelect,
  FormInput, FormTextarea, FormLabel, FormGroup,
  TableContainer, TableWrapper, Table, Thead, Th, Tbody, Tr, Td,
  EmptyState, EmptyText, EmptySubtext,
  Modal, ModalContent, ModalTitle, ModalActions, ModalButton,
} from "@/components/ui/AdminPageLayout";

/**
 * AI Management: one assistant, set up once, switched on per module.
 *
 * - Modules: which parts of Vend88 show the chat (only Website has one so far)
 *   and how it looks there.
 * - Assistant: name, instructions, knowledge and fallback reply - shared by
 *   ("broadcast to") every module.
 * - Connection: the external chatbot API. Until it is set, chats are answered
 *   with the fallback reply. Includes a test chat.
 * - Conversations: what website visitors asked.
 *
 * Backend: /portal/ai/* (routes/ai.js), proxied by app/api/ai/[...path].
 */

type Tab = "modules" | "assistant" | "connection" | "conversations";

interface ChannelInfo { id: string; label: string; description: string; available: boolean; }
interface ChannelSettings { enabled: boolean; display_name: string; greeting: string; suggestions: string[]; accent_color: string; }
interface Settings {
  assistant: { name: string; instructions: string; knowledge: string; fallback_reply: string };
  connection: { api_url: string; timeout_ms: number; api_key_set: boolean; api_key_hint: string; connected: boolean };
  channels: Record<string, ChannelSettings>;
  integration: { key_set: boolean; key_hint: string; created_at: string | null; created_by: string | null; last_used_at: string | null };
  updated_at: string | null;
  updated_by: string | null;
}
interface ConversationRow {
  id: string; channel: string; page: string; started_at: string; updated_at: string;
  message_count: number; fallback_count: number; first_message: string;
}
interface ChatImage { url: string; alt?: string; }
interface ChatMessage { role: "user" | "assistant"; content: string; at?: string; fallback?: boolean; error?: string | null; images?: ChatImage[]; }

/* ─── Styles ─── */

const StatsRow = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 1.5rem;

  @media (max-width: 968px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const StatCard = styled.div`
  background: white;
  border-radius: 16px;
  padding: 1.25rem 1.5rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);
`;

const StatLabel = styled.div`
  font-size: 0.875rem;
  color: #5c6b7a;
  margin-bottom: 0.5rem;
`;

const StatValue = styled.div<{ $tone?: "good" | "warn" | "muted" }>`
  font-size: 1.375rem;
  font-weight: 700;
  color: ${p => p.$tone === "good" ? "#047857" : p.$tone === "warn" ? "#b45309" : p.$tone === "muted" ? "#6b7280" : "#0a3655"};
`;

const StatSub = styled.div`
  font-size: 0.8125rem;
  color: #8a97a6;
  margin-top: 0.25rem;
`;

const Tabs = styled.div`
  display: flex;
  gap: 0.25rem;
  background: white;
  border-radius: 12px;
  padding: 0.375rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);
  margin-bottom: 1.5rem;
  overflow-x: auto;
`;

const TabButton = styled.button<{ $active: boolean }>`
  flex: 1;
  padding: 0.625rem 1rem;
  border: none;
  border-radius: 8px;
  background: ${p => p.$active ? "#3b82f6" : "transparent"};
  color: ${p => p.$active ? "white" : "#0a3655"};
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    background: ${p => p.$active ? "#3b82f6" : "rgba(59, 130, 246, 0.08)"};
  }
`;

const Card = styled.section`
  background: white;
  border-radius: 16px;
  padding: 1.75rem 2rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);
  margin-bottom: 1.5rem;

  @media (max-width: 968px) {
    padding: 1.25rem;
  }
`;

const CardTitle = styled.h2`
  font-size: 1.125rem;
  font-weight: 700;
  color: #0a3655;
  margin: 0 0 0.25rem;
`;

const CardText = styled.p`
  font-size: 0.875rem;
  color: #5c6b7a;
  margin: 0 0 1.25rem;
  line-height: 1.5;
`;

const Hint = styled.div`
  font-size: 0.8125rem;
  color: #8a97a6;
  margin-top: 0.375rem;
  line-height: 1.45;
`;

const ModuleList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
`;

const ModuleRow = styled.div<{ $muted?: boolean }>`
  border: 1px solid #e0e7ef;
  border-radius: 12px;
  padding: 1rem 1.25rem;
  opacity: ${p => p.$muted ? 0.7 : 1};
`;

const ModuleHead = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
`;

const ModuleName = styled.div`
  flex: 1;
  min-width: 0;

  strong {
    display: block;
    font-size: 1rem;
    color: #0a3655;
  }

  span {
    font-size: 0.8125rem;
    color: #5c6b7a;
  }
`;

const Badge = styled.span<{ $tone: "live" | "off" | "soon" | "warn" }>`
  padding: 0.25rem 0.75rem;
  border-radius: 12px;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  white-space: nowrap;
  ${p => ({
    live: "background: #d1fae5; color: #065f46;",
    off: "background: #e5e7eb; color: #374151;",
    soon: "background: #ede9fe; color: #5b21b6;",
    warn: "background: #fef3c7; color: #92400e;",
  })[p.$tone]}
`;

const Switch = styled.button<{ $on: boolean }>`
  position: relative;
  width: 44px;
  height: 24px;
  border: none;
  border-radius: 12px;
  background: ${p => p.$on ? "#10b981" : "#d1d5db"};
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s ease;

  &::after {
    content: "";
    position: absolute;
    top: 3px;
    left: ${p => p.$on ? "23px" : "3px"};
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition: left 0.2s ease;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
`;

const ModuleBody = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 1.5rem;
  margin-top: 1.25rem;
  padding-top: 1.25rem;
  border-top: 1px solid #eef2f7;

  @media (max-width: 1100px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const ColorRow = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;

  input[type="color"] {
    width: 44px;
    height: 44px;
    border: 2px solid #e0e7ef;
    border-radius: 8px;
    padding: 2px;
    background: white;
    cursor: pointer;
  }
`;

const Actions = styled.div`
  display: flex;
  gap: 0.75rem;
  justify-content: flex-end;
  align-items: center;
  margin-top: 1.25rem;
  flex-wrap: wrap;
`;

const SavedNote = styled.span`
  font-size: 0.8125rem;
  color: #8a97a6;
  margin-right: auto;
`;

/* Preview of the website widget, roughly as visitors see it */
const Preview = styled.div`
  background: #f7f7f9;
  border-radius: 14px;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  align-self: start;
`;

const PreviewLabel = styled.div`
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #8a97a6;
`;

const PreviewPanel = styled.div`
  background: white;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(17, 21, 31, 0.12);
`;

const PreviewHead = styled.div<{ $color: string }>`
  background: #11151f;
  color: white;
  padding: 0.75rem 1rem;
  font-size: 0.875rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 0.5rem;

  &::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${p => p.$color};
  }
`;

const PreviewBody = styled.div`
  padding: 0.875rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

const Bubble = styled.div<{ $mine?: boolean; $color?: string }>`
  align-self: ${p => p.$mine ? "flex-end" : "flex-start"};
  max-width: 85%;
  padding: 0.5rem 0.75rem;
  border-radius: 12px;
  font-size: 0.8125rem;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  background: ${p => p.$mine ? (p.$color || "#3b82f6") : "#f1f3f7"};
  color: ${p => p.$mine ? "white" : "#11151f"};
`;

const Chips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
`;

const Chip = styled.span<{ $color: string }>`
  font-size: 0.75rem;
  padding: 0.25rem 0.625rem;
  border-radius: 999px;
  border: 1px solid ${p => p.$color};
  color: ${p => p.$color};
`;

const Launcher = styled.div<{ $color: string }>`
  align-self: flex-end;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: ${p => p.$color};
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  box-shadow: 0 6px 16px rgba(17, 21, 31, 0.2);
`;

const TwoCol = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1rem;

  @media (max-width: 968px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const TestBox = styled.div`
  border: 1px solid #e0e7ef;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  height: 380px;
`;

const TestLog = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

const TestMeta = styled.div<{ $error?: boolean }>`
  align-self: flex-start;
  font-size: 0.75rem;
  color: ${p => p.$error ? "#b91c1c" : "#8a97a6"};
`;

const TestInputRow = styled.form`
  display: flex;
  gap: 0.5rem;
  padding: 0.75rem;
  border-top: 1px solid #e0e7ef;
`;

const Code = styled.pre`
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 10px;
  padding: 1rem 1.25rem;
  font-size: 0.8125rem;
  line-height: 1.55;
  overflow-x: auto;
  margin: 0.75rem 0 0;
`;

const Details = styled.details`
  margin-top: 1.25rem;

  summary {
    cursor: pointer;
    font-size: 0.875rem;
    font-weight: 600;
    color: #1e40af;
  }
`;

const FilterBar = styled.div`
  display: flex;
  gap: 0.75rem;
  margin-bottom: 1rem;
  flex-wrap: wrap;
`;

const ClickRow = styled(Tr)`
  cursor: pointer;
`;

const Ellipsis = styled.div`
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #0a3655;
`;

const Pager = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem 1.5rem;
  font-size: 0.875rem;
  color: #5c6b7a;
`;

const Transcript = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 55vh;
  overflow-y: auto;
  margin: 1rem 0;
`;

const WideModal = styled(ModalContent)`
  max-width: 640px;
  width: 100%;
`;

const ImageRow = styled.div`
  align-self: flex-start;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-width: 85%;

  a {
    display: block;
    width: 120px;
    height: 90px;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid #e0e7ef;
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
`;

// Images a chatbot reply carried (https only, checked by the backend)
function ReplyImages({ images }: { images?: ChatImage[] }) {
  if (!images?.length) return null;
  return (
    <ImageRow>
      {images.map((img) => (
        <a key={img.url} href={img.url} target="_blank" rel="noopener noreferrer" title={img.alt || img.url}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img.url} alt={img.alt || ""} loading="lazy" />
        </a>
      ))}
    </ImageRow>
  );
}

const ChatIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "-");
const errMsg = (err: any, fallback: string) => err?.response?.data?.message || fallback;

/* ─── Page ─── */

export default function AiManagementPage() {
  const router = useRouter();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const zh = lang === "zh";
  const L = (en: string, zhText: string) => (zh ? zhText : en);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("modules");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [stats, setStats] = useState({ conversations: 0, conversations_7d: 0 });

  // Editable copies, so typing does not touch what is saved until Save
  const [assistant, setAssistant] = useState<Settings["assistant"] | null>(null);
  const [website, setWebsite] = useState<{ display_name: string; greeting: string; suggestions: string; accent_color: string } | null>(null);
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [timeoutSec, setTimeoutSec] = useState("20");

  const allowed = !!token && isPortalUser(role) && canSeeAllTeams(adminProfile) && hasPermission(adminProfile, "manage_ai");

  useEffect(() => {
    if (isLoading) return;
    if (!token || !isPortalUser(role)) router.push("/login");
    else if (adminProfile && !allowed) router.push("/admin");
  }, [token, role, isLoading, adminProfile, allowed, router]);

  const applySettings = useCallback((s: Settings) => {
    setSettings(s);
    setAssistant({ ...s.assistant });
    const w = s.channels.website;
    setWebsite({ display_name: w.display_name || "", greeting: w.greeting, suggestions: w.suggestions.join("\n"), accent_color: w.accent_color });
    setApiUrl(s.connection.api_url);
    setApiKey("");
    setTimeoutSec(String(Math.round(s.connection.timeout_ms / 1000)));
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await axios.post("/api/ai/settings", { token });
      applySettings(res.data.data);
      setChannels(res.data.channels || []);
      setStats(res.data.stats || { conversations: 0, conversations_7d: 0 });
    } catch (err: any) {
      showToast(errMsg(err, L("Failed to load AI settings", "加载 AI 设置失败")), "error");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, applySettings, showToast]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const save = async (patch: Record<string, unknown>, done = L("Saved", "已保存")) => {
    setSaving(true);
    try {
      const res = await axios.post("/api/ai/settings/save", { token, ...patch });
      applySettings(res.data.data);
      showToast(done, "success");
      return true;
    } catch (err: any) {
      showToast(errMsg(err, L("Failed to save", "保存失败")), "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || (allowed && loading && !settings)) {
    return (
      <Container>
        <LoadingText>Loading...</LoadingText>
      </Container>
    );
  }
  if (!allowed || !settings || !assistant || !website) return null;

  const websiteOn = settings.channels.website?.enabled;
  const connected = settings.connection.connected;
  const title = L("AI Management", "AI 管理");

  return (
    <MainLayout currentPage={title} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
      <Container>
        <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
        <MainContent>
          <ContentHeader>
            <PageTitle>{title}</PageTitle>
            <PageDescription>
              {L(
                "Set up the AI assistant once and switch it on for each module. Everything here is shared by every module that has the chat.",
                "统一设置 AI 助手，并按模块开启。此处的设置由所有开启聊天的模块共享。"
              )}
            </PageDescription>
          </ContentHeader>

          <StatsRow>
            <StatCard>
              <StatLabel>{L("Website chat", "官网聊天")}</StatLabel>
              <StatValue $tone={websiteOn ? "good" : "muted"}>{websiteOn ? L("Live", "已上线") : L("Off", "已关闭")}</StatValue>
              <StatSub>{L("Chat bubble on the public website", "官网上的聊天气泡")}</StatSub>
            </StatCard>
            <StatCard>
              <StatLabel>{L("Chatbot API", "聊天机器人 API")}</StatLabel>
              <StatValue $tone={connected ? "good" : "warn"}>{connected ? L("Connected", "已连接") : L("Not connected", "未连接")}</StatValue>
              <StatSub>{connected ? L("Visitors get AI replies", "访客将收到 AI 回复") : L("Visitors get the fallback reply", "访客将收到备用回复")}</StatSub>
            </StatCard>
            <StatCard>
              <StatLabel>{L("Conversations (7 days)", "对话（近 7 天）")}</StatLabel>
              <StatValue>{stats.conversations_7d}</StatValue>
              <StatSub>{L(`${stats.conversations} in total`, `共 ${stats.conversations} 个`)}</StatSub>
            </StatCard>
          </StatsRow>

          <Tabs role="tablist">
            {([
              ["modules", L("Modules", "模块")],
              ["assistant", L("Assistant", "助手")],
              ["connection", L("Connection & test", "连接与测试")],
              ["conversations", L("Conversations", "对话记录")],
            ] as [Tab, string][]).map(([id, label]) => (
              <TabButton key={id} role="tab" aria-selected={tab === id} $active={tab === id} onClick={() => setTab(id)}>
                {label}
              </TabButton>
            ))}
          </Tabs>

          {tab === "modules" && (
            <Card>
              <CardTitle>{L("Modules", "模块")}</CardTitle>
              <CardText>
                {L(
                  "The assistant is broadcast to every module switched on here. Only the website has a chat so far; the others will be switchable once their chat is built.",
                  "助手会推送到此处开启的每个模块。目前只有官网有聊天功能，其他模块在聊天功能完成后即可开启。"
                )}
              </CardText>
              <ModuleList>
                {channels.map((c) => {
                  const on = !!settings.channels[c.id]?.enabled;
                  return (
                    <ModuleRow key={c.id} $muted={!c.available}>
                      <ModuleHead>
                        <ModuleName>
                          <strong>{c.label}</strong>
                          <span>{c.description}</span>
                        </ModuleName>
                        {!c.available ? (
                          <Badge $tone="soon">{L("Coming soon", "即将推出")}</Badge>
                        ) : on && !connected ? (
                          <Badge $tone="warn">{L("Live · fallback only", "已上线 · 仅备用回复")}</Badge>
                        ) : (
                          <Badge $tone={on ? "live" : "off"}>{on ? L("Live", "已上线") : L("Off", "已关闭")}</Badge>
                        )}
                        <Switch
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`${c.label} ${on ? "on" : "off"}`}
                          $on={on}
                          disabled={!c.available || saving}
                          onClick={() =>
                            save(
                              { channels: { [c.id]: { enabled: !on } } },
                              !on ? L(`${c.label} chat switched on`, `${c.label} 聊天已开启`) : L(`${c.label} chat switched off`, `${c.label} 聊天已关闭`)
                            )
                          }
                        />
                      </ModuleHead>

                      {c.id === "website" && (
                        <ModuleBody>
                          <div>
                            <FormGroup>
                              <FormLabel htmlFor="ai-display-name">{L("Name shown on the website", "官网显示名称")}</FormLabel>
                              <FormInput
                                id="ai-display-name"
                                maxLength={80}
                                value={website.display_name}
                                placeholder={assistant.name}
                                onChange={(e) => setWebsite({ ...website, display_name: e.target.value })}
                              />
                              <Hint>{L(`Header of the chat. Leave blank to use the assistant name (${assistant.name}).`, `聊天窗口标题。留空则使用助手名称（${assistant.name}）。`)}</Hint>
                            </FormGroup>
                            <FormGroup>
                              <FormLabel htmlFor="ai-greeting">{L("Greeting", "欢迎语")}</FormLabel>
                              <FormTextarea
                                id="ai-greeting"
                                rows={2}
                                maxLength={500}
                                value={website.greeting}
                                onChange={(e) => setWebsite({ ...website, greeting: e.target.value })}
                              />
                              <Hint>{L("First message visitors see when they open the chat.", "访客打开聊天时看到的第一条消息。")}</Hint>
                            </FormGroup>
                            <FormGroup>
                              <FormLabel htmlFor="ai-suggestions">{L("Suggested questions", "推荐问题")}</FormLabel>
                              <FormTextarea
                                id="ai-suggestions"
                                rows={4}
                                value={website.suggestions}
                                onChange={(e) => setWebsite({ ...website, suggestions: e.target.value })}
                              />
                              <Hint>{L("One per line, up to 6. Shown as buttons under the greeting.", "每行一个，最多 6 个，显示为欢迎语下方的按钮。")}</Hint>
                            </FormGroup>
                            <FormGroup>
                              <FormLabel htmlFor="ai-color">{L("Accent colour", "主题色")}</FormLabel>
                              <ColorRow>
                                <input
                                  type="color"
                                  aria-label={L("Pick colour", "选择颜色")}
                                  value={/^#[0-9a-f]{6}$/i.test(website.accent_color) ? website.accent_color : "#ff5a1f"}
                                  onChange={(e) => setWebsite({ ...website, accent_color: e.target.value })}
                                />
                                <FormInput
                                  id="ai-color"
                                  style={{ maxWidth: 140 }}
                                  value={website.accent_color}
                                  onChange={(e) => setWebsite({ ...website, accent_color: e.target.value })}
                                />
                              </ColorRow>
                              <Hint>{L("Website orange is #ff5a1f.", "官网橙色为 #ff5a1f。")}</Hint>
                            </FormGroup>
                            <Actions>
                              <PrimaryButton
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  save({
                                    channels: {
                                      website: {
                                        display_name: website.display_name.trim(),
                                        greeting: website.greeting,
                                        suggestions: website.suggestions.split("\n").map((s) => s.trim()).filter(Boolean),
                                        accent_color: website.accent_color.trim(),
                                      },
                                    },
                                  })
                                }
                              >
                                {saving ? L("Saving...", "保存中...") : L("Save website chat", "保存官网聊天")}
                              </PrimaryButton>
                            </Actions>
                          </div>
                          <WebsitePreview
                            name={website.display_name.trim() || assistant.name}
                            greeting={website.greeting}
                            suggestions={website.suggestions.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 6)}
                            color={/^#[0-9a-f]{6}$/i.test(website.accent_color) ? website.accent_color : "#ff5a1f"}
                            label={L("Preview", "预览")}
                          />
                        </ModuleBody>
                      )}
                    </ModuleRow>
                  );
                })}
              </ModuleList>
            </Card>
          )}

          {tab === "assistant" && (
            <Card>
              <CardTitle>{L("Assistant", "助手")}</CardTitle>
              <CardText>
                {L(
                  "Shared by every module. The instructions and knowledge are sent to the chatbot API with each message, so changes here apply straight away without touching the chatbot.",
                  "所有模块共享。说明和知识会随每条消息发送给聊天机器人 API，因此修改后立即生效。"
                )}
              </CardText>
              <FormGroup>
                <FormLabel htmlFor="ai-name">{L("Assistant name", "助手名称")}</FormLabel>
                <FormInput id="ai-name" maxLength={80} value={assistant.name} onChange={(e) => setAssistant({ ...assistant, name: e.target.value })} />
              </FormGroup>
              <FormGroup>
                <FormLabel htmlFor="ai-instructions">{L("Instructions", "说明")}</FormLabel>
                <FormTextarea
                  id="ai-instructions"
                  rows={6}
                  maxLength={8000}
                  value={assistant.instructions}
                  onChange={(e) => setAssistant({ ...assistant, instructions: e.target.value })}
                />
                <Hint>{L("How the assistant should behave: tone, what to answer, what to avoid, when to send people to the team.", "助手的行为方式：语气、回答范围、需避免的内容、何时转给团队。")}</Hint>
              </FormGroup>
              <FormGroup>
                <FormLabel htmlFor="ai-knowledge">{L("Knowledge", "知识库")}</FormLabel>
                <FormTextarea
                  id="ai-knowledge"
                  rows={12}
                  maxLength={50000}
                  value={assistant.knowledge}
                  placeholder={L("e.g. Pricing: ... \nHardware bundles: ... \nSupport hours: ... \nFAQs: ...", "例如：价格……\n硬件套餐……\n支持时间……\n常见问题……")}
                  onChange={(e) => setAssistant({ ...assistant, knowledge: e.target.value })}
                />
                <Hint>{L(`Facts the assistant can answer from: prices, plans, hardware, support hours, FAQs. ${assistant.knowledge.length.toLocaleString()} / 50,000 characters.`, `助手可引用的信息：价格、套餐、硬件、支持时间、常见问题。${assistant.knowledge.length.toLocaleString()} / 50,000 字符。`)}</Hint>
              </FormGroup>
              <FormGroup>
                <FormLabel htmlFor="ai-fallback">{L("Fallback reply", "备用回复")}</FormLabel>
                <FormTextarea
                  id="ai-fallback"
                  rows={3}
                  maxLength={1000}
                  value={assistant.fallback_reply}
                  onChange={(e) => setAssistant({ ...assistant, fallback_reply: e.target.value })}
                />
                <Hint>{L("Sent when the chatbot API is not connected yet, is down, or takes too long. Visitors never see an error.", "当聊天机器人 API 未连接、出错或超时时发送。访客不会看到错误。")}</Hint>
              </FormGroup>
              <Actions>
                {settings.updated_at && (
                  <SavedNote>{L(`Last saved ${fmt(settings.updated_at)} by ${settings.updated_by || "-"}`, `最后保存：${fmt(settings.updated_at)}，${settings.updated_by || "-"}`)}</SavedNote>
                )}
                <SecondaryButton type="button" onClick={() => setAssistant({ ...settings.assistant })} disabled={saving}>
                  {L("Discard changes", "放弃更改")}
                </SecondaryButton>
                <PrimaryButton type="button" disabled={saving} onClick={() => save({ assistant })}>
                  {saving ? L("Saving...", "保存中...") : L("Save assistant", "保存助手")}
                </PrimaryButton>
              </Actions>
            </Card>
          )}

          {tab === "connection" && (
            <>
              <Card>
                <CardTitle>{L("Chatbot API (Vend88 → chatbot)", "聊天机器人 API（Vend88 → 聊天机器人）")}</CardTitle>
                <CardText>
                  {L(
                    "Where chat messages are sent for an AI reply. Leave the URL empty until the chatbot API is ready - the chat still works and answers with the fallback reply.",
                    "聊天消息发送到此处以获取 AI 回复。在聊天机器人 API 就绪前可留空——聊天仍可用，并以备用回复作答。"
                  )}
                </CardText>
                <FormGroup>
                  <FormLabel htmlFor="ai-url">{L("API URL", "API 地址")}</FormLabel>
                  <FormInput id="ai-url" placeholder="https://..." value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
                </FormGroup>
                <TwoCol>
                  <FormGroup>
                    <FormLabel htmlFor="ai-key">{L("API key", "API 密钥")}</FormLabel>
                    <FormInput
                      id="ai-key"
                      type="password"
                      autoComplete="off"
                      placeholder={settings.connection.api_key_set ? L(`Saved (${settings.connection.api_key_hint}) - type to replace`, `已保存（${settings.connection.api_key_hint}）- 输入以替换`) : L("Optional", "可选")}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                    />
                    <Hint>{L("Sent as Authorization: Bearer <key>. Stored on the server, never shown again.", "以 Authorization: Bearer <key> 发送。保存在服务器，不再显示。")}</Hint>
                  </FormGroup>
                  <FormGroup>
                    <FormLabel htmlFor="ai-timeout">{L("Timeout (seconds)", "超时（秒）")}</FormLabel>
                    <FormInput id="ai-timeout" type="number" min={2} max={60} value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} />
                    <Hint>{L("After this the visitor gets the fallback reply.", "超时后访客将收到备用回复。")}</Hint>
                  </FormGroup>
                </TwoCol>
                <Actions>
                  {settings.connection.api_key_set && (
                    <SecondaryButton type="button" disabled={saving} onClick={() => save({ connection: { clear_api_key: true } }, L("API key removed", "API 密钥已移除"))}>
                      {L("Remove key", "移除密钥")}
                    </SecondaryButton>
                  )}
                  <PrimaryButton
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      save({
                        connection: {
                          api_url: apiUrl.trim(),
                          timeout_ms: Math.round(Number(timeoutSec) * 1000),
                          ...(apiKey.trim() && { api_key: apiKey.trim() }),
                        },
                      })
                    }
                  >
                    {saving ? L("Saving...", "保存中...") : L("Save connection", "保存连接")}
                  </PrimaryButton>
                </Actions>
                <Details>
                  <summary>{L("What the chatbot API needs to accept (for the developer building it)", "聊天机器人 API 需支持的格式（供开发者参考）")}</summary>
                  <Code>{`POST <API URL>
Authorization: Bearer <API key>        (only when a key is set)
Content-Type: application/json

{
  "channel": "website",                 // which module the chat came from
  "session_id": "k3f9...",              // one per visitor chat
  "message": "How much is VendPOS?",    // the new message
  "messages": [                         // last 20 turns, newest last
    { "role": "user", "content": "Hi" },
    { "role": "assistant", "content": "Hi! How can I help?" },
    { "role": "user", "content": "How much is VendPOS?" }
  ],
  "assistant": { "name": "...", "instructions": "...", "knowledge": "..." },
  "context": { "page": "/pricing" },
  "test": false                         // true for test chats from this page
}

200 OK
{ "reply": "VendPOS starts at ...",
  "images": [{ "url": "https://...", "alt": "..." }] }   // optional, up to 4

Full guide: vend88-agent-portal/docs/AI_CHATBOT_INTEGRATION.md`}</Code>
                </Details>
              </Card>

              <IntegrationKey token={token!} integration={settings.integration} zh={zh} onChange={applySettings} />

              <TestChat token={token!} connected={connected} zh={zh} />
            </>
          )}

          {tab === "conversations" && <Conversations token={token!} channels={channels} zh={zh} />}
        </MainContent>
      </Container>
    </MainLayout>
  );
}

/* ─── Website preview ─── */

function WebsitePreview({ name, greeting, suggestions, color, label }: { name: string; greeting: string; suggestions: string[]; color: string; label: string }) {
  return (
    <Preview>
      <PreviewLabel>{label}</PreviewLabel>
      <PreviewPanel>
        <PreviewHead $color={color}>{name || "Assistant"}</PreviewHead>
        <PreviewBody>
          {greeting && <Bubble>{greeting}</Bubble>}
          {suggestions.length > 0 && (
            <Chips>
              {suggestions.map((s, i) => <Chip key={i} $color={color}>{s}</Chip>)}
            </Chips>
          )}
        </PreviewBody>
      </PreviewPanel>
      <Launcher $color={color}><ChatIcon /></Launcher>
    </Preview>
  );
}

/* ─── Integration key ─── */

const KeyBox = styled.div`
  display: flex;
  gap: 0.5rem;
  align-items: center;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 10px;
  padding: 0.75rem 1rem;
  margin-bottom: 0.75rem;

  code {
    flex: 1;
    min-width: 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.875rem;
    color: #0a3655;
    word-break: break-all;
  }
`;

const KeyFacts = styled.div`
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.375rem 1.25rem;
  font-size: 0.875rem;
  color: #0a3655;

  span:nth-child(odd) {
    color: #5c6b7a;
  }
`;

function IntegrationKey({ token, integration, zh, onChange }: {
  token: string;
  integration: Settings["integration"];
  zh: boolean;
  onChange: (s: Settings) => void;
}) {
  const L = (en: string, zhText: string) => (zh ? zhText : en);
  const { showToast } = useToast();
  const [newKey, setNewKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"rotate" | "revoke" | null>(null);

  const run = async (action: "key" | "revoke") => {
    setBusy(true);
    try {
      const res = await axios.post(`/api/ai/integration/${action}`, { token });
      onChange(res.data.data);
      setNewKey(action === "key" ? res.data.key : "");
      showToast(action === "key" ? L("New key created - copy it now", "已生成新密钥，请立即复制") : L("Key revoked", "密钥已撤销"), "success");
    } catch (err: any) {
      showToast(errMsg(err, L("Failed", "操作失败")), "error");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(newKey);
      showToast(L("Key copied", "密钥已复制"), "success");
    } catch {
      showToast(L("Failed to copy", "复制失败"), "error");
    }
  };

  return (
    <Card>
      <CardTitle>{L("Integration key (chatbot → Vend88)", "集成密钥（聊天机器人 → Vend88）")}</CardTitle>
      <CardText>
        {L(
          "Give this key to the chatbot developer. Their service uses it to read the assistant setup and which modules are live (GET /portal/ai/integration/config). It is shown once; rotating it stops the old key straight away.",
          "将此密钥提供给聊天机器人开发者。其服务用它读取助手设置及已开启的模块（GET /portal/ai/integration/config）。密钥仅显示一次；轮换后旧密钥立即失效。"
        )}
      </CardText>

      {newKey && (
        <>
          <KeyBox>
            <code>{newKey}</code>
            <SecondaryButton type="button" onClick={copy} style={{ width: "auto" }}>{L("Copy", "复制")}</SecondaryButton>
          </KeyBox>
          <Hint style={{ marginBottom: "1rem" }}>{L("Copy it now - it will not be shown again. Send it privately, not in a shared doc.", "请立即复制——之后不会再显示。请私下发送，不要放在共享文档中。")}</Hint>
        </>
      )}

      {integration.key_set ? (
        <KeyFacts>
          <span>{L("Key", "密钥")}</span><span>{integration.key_hint}</span>
          <span>{L("Created", "创建时间")}</span><span>{fmt(integration.created_at)} · {integration.created_by || "-"}</span>
          <span>{L("Last used", "最近使用")}</span><span>{integration.last_used_at ? fmt(integration.last_used_at) : L("Never", "从未使用")}</span>
        </KeyFacts>
      ) : (
        <Hint>{L("No key yet. The chatbot cannot call Vend88 until you create one.", "尚无密钥。创建前聊天机器人无法调用 Vend88。")}</Hint>
      )}

      <Actions>
        {integration.key_set && (
          <SecondaryButton type="button" disabled={busy} onClick={() => setConfirm("revoke")}>{L("Revoke", "撤销")}</SecondaryButton>
        )}
        <PrimaryButton type="button" disabled={busy} onClick={() => (integration.key_set ? setConfirm("rotate") : run("key"))}>
          {integration.key_set ? L("Rotate key", "轮换密钥") : L("Create key", "创建密钥")}
        </PrimaryButton>
      </Actions>

      <Modal $show={!!confirm} onClick={() => setConfirm(null)}>
        {confirm && (
          <ModalContent onClick={(e) => e.stopPropagation()}>
            <ModalTitle>{confirm === "rotate" ? L("Rotate the key?", "轮换密钥？") : L("Revoke the key?", "撤销密钥？")}</ModalTitle>
            <p style={{ color: "#5c6b7a", fontSize: "0.9375rem", lineHeight: 1.5 }}>
              {confirm === "rotate"
                ? L("The current key stops working immediately. The chatbot must switch to the new key.", "当前密钥将立即失效，聊天机器人需改用新密钥。")
                : L("The chatbot will no longer be able to call Vend88 until you create a new key.", "在创建新密钥前，聊天机器人将无法调用 Vend88。")}
            </p>
            <ModalActions>
              <ModalButton onClick={() => setConfirm(null)}>{L("Cancel", "取消")}</ModalButton>
              <ModalButton $danger onClick={() => run(confirm === "rotate" ? "key" : "revoke")} disabled={busy}>
                {confirm === "rotate" ? L("Rotate", "轮换") : L("Revoke", "撤销")}
              </ModalButton>
            </ModalActions>
          </ModalContent>
        )}
      </Modal>
    </Card>
  );
}

/* ─── Test chat ─── */

function TestChat({ token, connected, zh }: { token: string; connected: boolean; zh: boolean }) {
  const L = (en: string, zhText: string) => (zh ? zhText : en);
  const [log, setLog] = useState<(ChatMessage & { latency?: number })[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [log, busy]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    const history = log.map(({ role, content }) => ({ role, content }));
    setLog((l) => [...l, { role: "user", content: message }]);
    setText("");
    setBusy(true);
    try {
      const res = await axios.post("/api/ai/test", { token, message, history });
      setLog((l) => [...l, { role: "assistant", content: res.data.reply, images: res.data.images, error: res.data.error, fallback: !res.data.connected || !!res.data.error, latency: res.data.latency_ms }]);
    } catch (err: any) {
      setLog((l) => [...l, { role: "assistant", content: "", error: errMsg(err, "Request failed") }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardTitle>{L("Test the assistant", "测试助手")}</CardTitle>
      <CardText>
        {L(
          "Uses the saved settings, exactly as a website visitor would. Test chats are not logged. Save any changes first.",
          "使用已保存的设置，与官网访客体验一致。测试对话不会被记录。请先保存更改。"
        )}
        {!connected && L(" The API is not connected, so you will see the fallback reply.", " API 未连接，因此将显示备用回复。")}
      </CardText>
      <TestBox>
        <TestLog>
          {log.length === 0 && <TestMeta>{L("Send a message to try it.", "发送一条消息试试。")}</TestMeta>}
          {log.map((m, i) => (
            <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {m.content && <Bubble $mine={m.role === "user"}>{m.content}</Bubble>}
              <ReplyImages images={m.images} />
              {m.role === "assistant" && (
                <TestMeta $error={!!m.error}>
                  {m.error
                    ? `${m.content ? L("Fallback reply sent. ", "已发送备用回复。") : ""}${m.error}`
                    : m.fallback
                      ? L("Fallback reply (not connected)", "备用回复（未连接）")
                      : L(`AI reply · ${m.latency ?? 0} ms`, `AI 回复 · ${m.latency ?? 0} 毫秒`)}
                </TestMeta>
              )}
            </div>
          ))}
          {busy && <TestMeta>{L("Waiting for a reply...", "等待回复中...")}</TestMeta>}
          <div ref={endRef} />
        </TestLog>
        <TestInputRow onSubmit={send}>
          <FormInput value={text} maxLength={2000} placeholder={L("Type a message", "输入消息")} onChange={(e) => setText(e.target.value)} />
          <SecondaryButton type="button" onClick={() => setLog([])} disabled={busy || log.length === 0} style={{ width: "auto" }}>
            {L("Clear", "清空")}
          </SecondaryButton>
          <PrimaryButton type="submit" disabled={busy || !text.trim()} style={{ width: "auto" }}>
            {L("Send", "发送")}
          </PrimaryButton>
        </TestInputRow>
      </TestBox>
    </Card>
  );
}

/* ─── Conversations ─── */

function Conversations({ token, channels, zh }: { token: string; channels: ChannelInfo[]; zh: boolean }) {
  const L = (en: string, zhText: string) => (zh ? zhText : en);
  const { showToast } = useToast();
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [channel, setChannel] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<{ id: string; channel: string; page: string; started_at: string; messages: ChatMessage[] } | null>(null);
  const limit = 25;

  // Search runs a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.post("/api/ai/conversations", { token, channel: channel || undefined, search: query || undefined, page, limit });
      setRows(res.data.data || []);
      setTotal(res.data.total || 0);
    } catch (err: any) {
      showToast(errMsg(err, zh ? "加载对话失败" : "Failed to load conversations"), "error");
    } finally {
      setLoading(false);
    }
  }, [token, channel, query, page, zh, showToast]);

  useEffect(() => { load(); }, [load]);

  const openRow = async (id: string) => {
    try {
      const res = await axios.post("/api/ai/conversations/get", { token, id });
      setOpen(res.data.data);
    } catch (err: any) {
      showToast(errMsg(err, zh ? "加载对话失败" : "Failed to load the conversation"), "error");
    }
  };

  const remove = async () => {
    if (!open) return;
    try {
      await axios.post("/api/ai/conversations/delete", { token, id: open.id });
      setOpen(null);
      showToast(zh ? "已删除" : "Conversation deleted", "success");
      load();
    } catch (err: any) {
      showToast(errMsg(err, zh ? "删除失败" : "Failed to delete"), "error");
    }
  };

  const channelLabel = useMemo(() => Object.fromEntries(channels.map((c) => [c.id, c.label])), [channels]);
  const pages = Math.max(1, Math.ceil(total / limit));

  return (
    <>
      <FilterBar>
        <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L("Search messages", "搜索消息")} />
        <FilterSelect value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }} aria-label={L("Module", "模块")}>
          <option value="">{L("All modules", "所有模块")}</option>
          {channels.filter((c) => c.available).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </FilterSelect>
      </FilterBar>

      <TableContainer>
        {loading && rows.length === 0 ? (
          <LoadingText>Loading...</LoadingText>
        ) : rows.length === 0 ? (
          <EmptyState>
            <EmptyText>{query ? L("No conversations match", "没有匹配的对话") : L("No conversations yet", "暂无对话")}</EmptyText>
            <EmptySubtext>{L("Website chats show up here once the website chat is switched on and visitors use it.", "官网聊天开启并有访客使用后，对话会显示在这里。")}</EmptySubtext>
          </EmptyState>
        ) : (
          <>
            <TableWrapper>
              <Table>
                <Thead>
                  <tr>
                    <Th>{L("Last message", "最后消息")}</Th>
                    <Th>{L("Module", "模块")}</Th>
                    <Th>{L("Page", "页面")}</Th>
                    <Th>{L("First question", "首个问题")}</Th>
                    <Th>{L("Messages", "消息数")}</Th>
                    <Th>{L("Fallback replies", "备用回复")}</Th>
                  </tr>
                </Thead>
                <Tbody>
                  {rows.map((r) => (
                    <ClickRow key={r.id} onClick={() => openRow(r.id)}>
                      <Td>{fmt(r.updated_at)}</Td>
                      <Td>{channelLabel[r.channel] || r.channel}</Td>
                      <Td>{r.page || "-"}</Td>
                      <Td><Ellipsis title={r.first_message}>{r.first_message}</Ellipsis></Td>
                      <Td>{r.message_count}</Td>
                      <Td>{r.fallback_count}</Td>
                    </ClickRow>
                  ))}
                </Tbody>
              </Table>
            </TableWrapper>
            <Pager>
              <span>{L(`${total} conversations`, `共 ${total} 个对话`)}</span>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <SecondaryButton type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} style={{ width: "auto" }}>{L("Previous", "上一页")}</SecondaryButton>
                {page} / {pages}
                <SecondaryButton type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} style={{ width: "auto" }}>{L("Next", "下一页")}</SecondaryButton>
              </span>
            </Pager>
          </>
        )}
      </TableContainer>

      <Modal $show={!!open} onClick={() => setOpen(null)}>
        {open && (
          <WideModal onClick={(e) => e.stopPropagation()}>
            <ModalTitle>{L("Conversation", "对话")}</ModalTitle>
            <div style={{ fontSize: "0.8125rem", color: "#5c6b7a" }}>
              {channelLabel[open.channel] || open.channel} · {open.page || "-"} · {fmt(open.started_at)}
            </div>
            <Transcript>
              {open.messages.map((m, i) => (
                <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {m.content && <Bubble $mine={m.role === "user"}>{m.content}</Bubble>}
                  <ReplyImages images={m.images} />
                  {m.role === "assistant" && (m.fallback || m.error) && (
                    <TestMeta $error={!!m.error}>{m.error || L("Fallback reply", "备用回复")}</TestMeta>
                  )}
                </div>
              ))}
            </Transcript>
            <ModalActions>
              <ModalButton $danger onClick={remove}>{L("Delete", "删除")}</ModalButton>
              <ModalButton $primary onClick={() => setOpen(null)}>{L("Close", "关闭")}</ModalButton>
            </ModalActions>
          </WideModal>
        )}
      </Modal>
    </>
  );
}
