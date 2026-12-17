"use client";

import { useCallback, useEffect, useState } from "react";
import styled from "styled-components";
import axios from "axios";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { PrimaryButton, SecondaryButton, FormGroup, FormInput, FormLabel } from "@/components/ui/AdminPageLayout";

/**
 * Address and keys of the service that sends promotions (Promotion Broadcast).
 * Keys are stored on the server and never come back. Backend: routes/broadcast.js.
 */

interface Connection { base_url: string; site_key_hint: string; broadcast_key_hint: string; connected: boolean; }

const Card = styled.section`
  background: white;
  border-radius: 16px;
  padding: 1.75rem 2rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);

  @media (max-width: 968px) {
    padding: 1.25rem;
  }
`;

const Title = styled.h2`
  font-size: 1.125rem;
  font-weight: 700;
  color: #0a3655;
  margin: 0 0 0.25rem;
`;

const Text = styled.p`
  font-size: 0.875rem;
  line-height: 1.5;
  color: #5c6b7a;
  margin: 0 0 1.25rem;
  max-width: 70ch;
`;

const TwoCol = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 1rem;

  @media (max-width: 968px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.5rem;
`;

const Result = styled.p<{ $ok: boolean }>`
  margin: 0 0 1rem;
  font-size: 0.875rem;
  line-height: 1.5;
  color: ${p => p.$ok ? "#047857" : "#b91c1c"};
`;

const auto = { width: "auto" };

export default function BroadcastConnection({ token }: { token: string }) {
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const zh = lang === "zh";
  const L = (en: string, zhText: string) => (zh ? zhText : en);

  const [saved, setSaved] = useState<Connection | null>(null);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState("");
  const [siteKey, setSiteKey] = useState("");
  const [broadcastKey, setBroadcastKey] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (c: Connection) => {
    setSaved(c);
    setUrl(c.base_url);
    setSiteKey("");
    setBroadcastKey("");
  };

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await axios.post("/api/broadcast/settings", { token });
      apply(res.data.data);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy("save");
    setResult(null);
    try {
      const res = await axios.post("/api/broadcast/settings/save", {
        token,
        base_url: url.trim(),
        ...(siteKey.trim() && { site_key: siteKey }),
        ...(broadcastKey.trim() && { broadcast_key: broadcastKey }),
      });
      apply(res.data.data);
      showToast(L("Saved", "已保存"), "success");
    } catch (err: any) {
      showToast(err?.response?.data?.message || L("Failed to save", "保存失败"), "error");
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    setResult(null);
    try {
      const res = await axios.post("/api/broadcast/settings/test", { token });
      setResult({
        ok: true,
        text: res.data.sending_enabled
          ? L("Connected. Sending is open on their side.", "连接成功。对方已开放正式发送。")
          : L("Connected. Their side only allows checks for now, not sending.", "连接成功。对方目前仅开放预检，尚未开放发送。"),
      });
    } catch (err: any) {
      setResult({ ok: false, text: err?.response?.data?.message || L("The test didn't go through. Please try again.", "测试未完成，请重试。") });
    } finally {
      setBusy(null);
    }
  };

  const dirty = !!saved && (url.trim() !== saved.base_url || !!siteKey.trim() || !!broadcastKey.trim());
  const placeholder = (hint: string | undefined) => (hint ? L(`Saved (${hint}) - type to replace`, `已保存（${hint}）- 输入以替换`) : L("Not set", "未设置"));

  return (
    <Card>
      <Title>{L("Promotion broadcast connection", "促销群发连接")}</Title>
      <Text>
        {L(
          "The service that sends promotions to stores' WeChat and WhatsApp groups. Its developer gives you both keys. They are stored on the server and never shown again.",
          "向店铺微信群和 WhatsApp 群发送促销信息的服务。两个密钥由其开发者提供，保存在服务器，之后不再显示。"
        )}
      </Text>

      {failed ? (
        <Actions style={{ justifyContent: "flex-start", alignItems: "center" }}>
          <span>{L("Couldn't load the connection.", "加载连接失败。")}</span>
          <SecondaryButton type="button" onClick={load} style={auto}>{L("Try again", "重试")}</SecondaryButton>
        </Actions>
      ) : saved && (
        <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          <FormGroup>
            <FormLabel htmlFor="bc-url">{L("Address", "服务地址")}</FormLabel>
            <FormInput id="bc-url" value={url} onChange={(e) => setUrl(e.target.value)} />
          </FormGroup>
          <TwoCol>
            <FormGroup>
              <FormLabel htmlFor="bc-site">{L("Site key", "站点密钥（Site Key）")}</FormLabel>
              <FormInput id="bc-site" type="password" autoComplete="off" placeholder={placeholder(saved.site_key_hint)} value={siteKey} onChange={(e) => setSiteKey(e.target.value)} />
            </FormGroup>
            <FormGroup>
              <FormLabel htmlFor="bc-key">{L("Broadcast key", "群发密钥（Broadcast Key）")}</FormLabel>
              <FormInput id="bc-key" type="password" autoComplete="off" placeholder={placeholder(saved.broadcast_key_hint)} value={broadcastKey} onChange={(e) => setBroadcastKey(e.target.value)} />
            </FormGroup>
          </TwoCol>
          {result && <Result role="status" $ok={result.ok}>{result.text}</Result>}
          <Actions>
            <SecondaryButton type="button" onClick={test} disabled={!!busy || dirty || !saved.connected} title={dirty ? L("Save first", "请先保存") : undefined} style={auto}>
              {busy === "test" ? L("Testing...", "测试中...") : L("Test connection", "测试连接")}
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={!!busy || !dirty} style={auto}>
              {busy === "save" ? L("Saving...", "保存中...") : L("Save connection", "保存连接")}
            </PrimaryButton>
          </Actions>
        </form>
      )}
    </Card>
  );
}
