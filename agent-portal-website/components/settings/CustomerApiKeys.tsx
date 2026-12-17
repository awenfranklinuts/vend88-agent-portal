"use client";

import { useCallback, useEffect, useState } from "react";
import styled from "styled-components";
import axios from "axios";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import { PrimaryButton, SecondaryButton, Modal, ModalContent, ModalTitle, ModalActions, ModalButton } from "@/components/ui/AdminPageLayout";

/**
 * Keys for the customer list API (GET /api/v1/accounts), which the promotion
 * broadcast tool reads. The test key only returns sample customers.
 * Backend: routes/customerApi.js.
 */

type Kind = "live" | "test";
interface KeyInfo { key_hint: string; created_at: string; created_by: string; last_used_at: string | null; }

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
  margin: 0;
  max-width: 70ch;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 1.25rem 0;

  & + & {
    border-top: 1px solid #eef2f7;
  }

  &:last-of-type {
    padding-bottom: 0;
  }
`;

const RowText = styled.div`
  flex: 1;
  min-width: 240px;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: #5c6b7a;

  strong {
    display: block;
    font-size: 0.9375rem;
    color: #0a3655;
  }
`;

const Buttons = styled.div`
  display: flex;
  gap: 0.5rem;
`;

const NewKey = styled.div`
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 10px;
  padding: 0.75rem 1rem;
  font-size: 0.8125rem;
  color: #0a3655;

  div {
    flex: 1;
    min-width: 0;
  }

  code {
    display: block;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.875rem;
    word-break: break-all;
  }
`;

const auto = { width: "auto" };
const fmt = (iso: string) => new Date(iso).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" });

export default function CustomerApiKeys({ token }: { token: string }) {
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const zh = lang === "zh";
  const L = (en: string, zhText: string) => (zh ? zhText : en);

  const [keys, setKeys] = useState<Record<Kind, KeyInfo | null> | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState<{ kind: Kind; key: string } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: Kind; action: "create" | "revoke" } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await axios.post("/api/customer-api/keys", { token });
      setKeys(res.data.data);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const run = async (kind: Kind, action: "create" | "revoke") => {
    setBusy(true);
    try {
      const res = await axios.post(`/api/customer-api/keys/${action}`, { token, kind });
      setKeys(res.data.data);
      if (action === "create") setShown({ kind, key: res.data.key });
      else if (shown?.kind === kind) setShown(null);
      showToast(action === "create" ? L("Key created. Copy it now.", "密钥已创建，请立即复制。") : L("Key revoked", "密钥已撤销"), "success");
    } catch (err: any) {
      showToast(err?.response?.data?.message || L("That didn't work. Please try again.", "操作失败，请重试"), "error");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown?.key || "");
      showToast(L("Key copied", "密钥已复制"), "success");
    } catch {
      showToast(L("Failed to copy", "复制失败"), "error");
    }
  };

  const rows: { kind: Kind; name: string; text: string }[] = [
    { kind: "test", name: L("Test key", "测试密钥"), text: L("Returns five made-up customers. Use it while the tool is being built.", "仅返回五个虚构客户，供开发阶段使用。") },
    { kind: "live", name: L("Live key", "正式密钥"), text: L("Returns your real customers. Share it only when the tool is ready.", "返回真实客户，请在工具就绪后再提供。") },
  ];

  return (
    <Card>
      <Title>{L("Customer list API", "客户查询接口")}</Title>
      <Text>
        {L(
          "Lets the promotion broadcast tool read each store's name, brand, status and whether it agreed to promotional messages. It can't change anything, and never sees phone numbers, emails or logins.",
          "供促销群发工具读取每家店铺的名称、品牌、状态及是否同意接收促销信息。该接口只读，不包含电话、邮箱或登录信息。"
        )}
      </Text>

      {failed ? (
        <Row>
          <RowText>{L("Couldn't load the keys.", "加载密钥失败。")}</RowText>
          <SecondaryButton type="button" onClick={load} style={auto}>{L("Try again", "重试")}</SecondaryButton>
        </Row>
      ) : keys && rows.map(({ kind, name, text }) => {
        const info = keys[kind];
        return (
          <Row key={kind}>
            <RowText>
              <strong>{name}</strong>
              {text}
              <br />
              {info
                ? `${info.key_hint} · ${L("created", "创建于")} ${fmt(info.created_at)} · ${info.last_used_at ? `${L("last used", "最近使用")} ${fmt(info.last_used_at)}` : L("never used", "从未使用")}`
                : L("No key yet", "尚无密钥")}
            </RowText>
            <Buttons>
              {info && <SecondaryButton type="button" disabled={busy} onClick={() => setConfirm({ kind, action: "revoke" })} style={auto}>{L("Revoke", "撤销")}</SecondaryButton>}
              <PrimaryButton type="button" disabled={busy} onClick={() => (info ? setConfirm({ kind, action: "create" }) : run(kind, "create"))} style={auto}>
                {info ? L("Replace", "更换") : L("Create key", "创建密钥")}
              </PrimaryButton>
            </Buttons>
            {shown?.kind === kind && (
              <NewKey>
                <div>
                  <code>{shown.key}</code>
                  {L("Copy it now, it won't be shown again. Send it privately.", "请立即复制，之后不会再显示。请私下发送。")}
                </div>
                <SecondaryButton type="button" onClick={copy} style={auto}>{L("Copy", "复制")}</SecondaryButton>
              </NewKey>
            )}
          </Row>
        );
      })}

      <Modal $show={!!confirm} onClick={() => setConfirm(null)}>
        {confirm && (
          <ModalContent style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <ModalTitle>{confirm.action === "create" ? L("Replace this key?", "更换此密钥？") : L("Revoke this key?", "撤销此密钥？")}</ModalTitle>
            <Text>
              {confirm.action === "create"
                ? L("The current key stops working immediately. The tool must switch to the new one.", "当前密钥将立即失效，工具需改用新密钥。")
                : L("The tool can't use this key any more. You can create a new one later.", "工具将无法再使用此密钥。您可以稍后创建新密钥。")}
            </Text>
            <ModalActions style={{ marginTop: "1.5rem" }}>
              <ModalButton onClick={() => setConfirm(null)}>{L("Cancel", "取消")}</ModalButton>
              <ModalButton $danger disabled={busy} onClick={() => run(confirm.kind, confirm.action)}>
                {confirm.action === "create" ? L("Replace", "更换") : L("Revoke", "撤销")}
              </ModalButton>
            </ModalActions>
          </ModalContent>
        )}
      </Modal>
    </Card>
  );
}
