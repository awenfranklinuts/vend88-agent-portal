"use client";

import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import styled from "styled-components";
import { useAuth, isPortalUser, hasPermission, canSeeAllTeams } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/context/ToastContext";
import MainLayout from "@/components/layout/MainLayout";
import AdminSidebar from "@/components/layout/AdminSidebar";
import BlogPreview, { Cover } from "@/components/blog/BlogPreview";
import {
  Container, MainContent, LoadingText, PrimaryButton, SecondaryButton, ActionButton, StatusBadge,
  FormInput, FormSelect, FormTextarea, FormLabel, FormGroup, EmptyState, EmptyText,
  Modal, ModalContent, ModalTitle, ModalText, ModalActions, ModalButton,
} from "@/components/ui/AdminPageLayout";
import {
  WEBSITE, blogApi, blogError, imageUrl, preparePhoto,
  type Block, type CoverStyle, type Post, type PostContent, type PostType,
} from "@/lib/blog";

/**
 * Writes one website post. /admin/blog/new starts an empty one.
 *
 * The article is a list of blocks (text, heading, list...) rather than free
 * formatting, so anything pasted from Word arrives as plain words and the
 * website always draws it in its own style.
 */

type BlockKind = "text" | "heading" | "list" | "steps" | "note" | "image";

// One flat shape for every kind, so switching or editing a block never has to
// rebuild it. `text` holds the words; lists have one item per line.
interface EditorBlock { key: number; kind: BlockKind; text: string; title: string; src: string; alt: string; caption: string; }

interface Form {
  type: PostType; title: string; slug: string; summary: string; category: string; date: string;
  cover: { src: string; alt: string; style: CoverStyle };
  link: { to: string; label: string };
  customer: { name: string; business: string; location: string; uses: string };
  results: { value: string; label: string }[];
  quote: { text: string; name: string; role: string };
  approved: boolean;
  blocks: EditorBlock[];
}

// Pages the button at the end can open
const LINK_PAGES: [string, string][] = [
  ["/contact", "Contact us"],
  ["/pricing", "Pricing"],
  ["/hospitality", "Hospitality"],
  ["/retail", "Retail"],
  ["/hardware", "Hardware"],
  ["/features/qr-ordering", "QR ordering"],
  ["/features/kitchen-display-system", "Kitchen display"],
  ["/features/self-ordering-tablet", "Self-ordering tablet"],
  ["/features/membership-promotions", "Membership and promotions"],
  ["/features/supply-chain-management", "Supply chain and stock"],
];

const TOPICS = ["Service", "Inventory", "Kitchen", "Sales", "Hospitality", "Retail", "News"];

let nextKey = 1;
const newBlock = (kind: BlockKind, text = ""): EditorBlock => ({ key: nextKey++, kind, text, title: "", src: "", alt: "", caption: "" });

const emptyForm = (): Form => ({
  type: "article", title: "", slug: "", summary: "", category: "", date: "",
  cover: { src: "", alt: "", style: "photo" },
  link: { to: "/contact", label: "Talk to our team" },
  customer: { name: "", business: "", location: "", uses: "" },
  results: [{ value: "", label: "" }, { value: "", label: "" }, { value: "", label: "" }],
  quote: { text: "", name: "", role: "" },
  approved: false,
  blocks: [newBlock("text")],
});

// Headings that give a case study its story. Only offered while nothing is written yet.
const caseStudyBlocks = () =>
  ["The business", "The problem", "What they changed", "The result"].flatMap((h) => [newBlock("heading", h), newBlock("text")]);

function toEditorBlock(b: Block): EditorBlock {
  if (typeof b === "string") return newBlock("text", b);
  if ("h" in b) return newBlock("heading", b.h);
  if ("list" in b) return newBlock(b.ordered ? "steps" : "list", b.list.join("\n"));
  if ("note" in b) return { ...newBlock("note", b.note), title: b.title || "" };
  return { ...newBlock("image"), src: b.image.src, alt: b.image.alt, caption: b.image.caption || "" };
}

function toForm(p: Post): Form {
  const base = emptyForm();
  // Neighbouring paragraphs share one text box, the way people write them
  const blocks: EditorBlock[] = [];
  p.body.forEach((b, i) => {
    const last = blocks[blocks.length - 1];
    if (typeof b === "string" && last?.kind === "text") last.text += `\n\n${b}`;
    else blocks.push(toEditorBlock(b));
    // Empty boxes are not stored, so a heading still waiting for its text gets one back
    const next = p.body[i + 1];
    if (typeof b !== "string" && "h" in b && (next === undefined || (typeof next !== "string" && "h" in next))) blocks.push(newBlock("text"));
  });
  return {
    ...base,
    type: p.type, title: p.title, slug: p.slug, summary: p.summary, category: p.category, date: p.date,
    cover: p.cover, link: p.link,
    customer: p.customer ? { ...p.customer, uses: p.customer.uses.join(", ") } : base.customer,
    results: base.results.map((r, i) => p.results[i] || r),
    quote: p.quote || base.quote,
    approved: p.customer_approved,
    blocks: blocks.length ? blocks : base.blocks,
  };
}

const lines = (s: string) => s.split(/\n+/).map((l) => l.trim()).filter(Boolean);

function fromEditorBlock(b: EditorBlock): Block[] {
  switch (b.kind) {
    case "text": return lines(b.text);
    case "heading": return b.text.trim() ? [{ h: b.text.trim() }] : [];
    case "note": return b.text.trim() ? [{ note: b.text.trim(), ...(b.title.trim() && { title: b.title.trim() }) }] : [];
    case "image": return b.src ? [{ image: { src: b.src, alt: b.alt.trim(), ...(b.caption.trim() && { caption: b.caption.trim() }) } }] : [];
    default: {
      // A list pasted from Word brings its own bullets or numbers
      const list = lines(b.text).map((l) => l.replace(/^(?:[•·▪◦*–-]|\d{1,2}[.)])\s+/, ""));
      return list.length ? [{ list, ...(b.kind === "steps" && { ordered: true }) }] : [];
    }
  }
}

function toPost(f: Form): PostContent {
  const caseStudy = f.type === "case-study";
  return {
    slug: f.slug, type: f.type, category: f.category, date: f.date, title: f.title, summary: f.summary,
    cover: f.cover, link: f.link,
    body: f.blocks.flatMap(fromEditorBlock),
    customer: caseStudy ? { ...f.customer, uses: f.customer.uses.split(/[,\n]/).map((u) => u.trim()).filter(Boolean) } : null,
    results: caseStudy ? f.results.filter((r) => r.value.trim() || r.label.trim()) : [],
    quote: caseStudy && (f.quote.text || f.quote.name || f.quote.role) ? f.quote : null,
    customer_approved: caseStudy && f.approved,
  };
}

/* ─── Styles ─── */

const Bar = styled.div`
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  margin-bottom: 1.5rem;
  background: white;
  border-radius: 16px;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.12);

  button { width: auto; }
`;

const BarTitle = styled.div`
  flex: 1 1 240px;
  min-width: 0;

  a { font-size: 0.875rem; color: #1e40af; text-decoration: none; }
  a:hover { text-decoration: underline; }

  h1 {
    margin: 0.125rem 0 0;
    font-size: 1.25rem;
    font-weight: 700;
    color: #0a3655;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

const BarNote = styled.span`
  font-size: 0.8125rem;
  color: #5c6b7a;
`;

const Card = styled.section`
  background: white;
  border-radius: 16px;
  padding: 1.75rem 2rem;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);
  margin-bottom: 1.5rem;

  @media (max-width: 968px) { padding: 1.25rem; }
`;

const CardTitle = styled.h2`
  font-size: 1.125rem;
  font-weight: 700;
  color: #0a3655;
  margin: 0 0 1.25rem;
`;

const Hint = styled.div`
  font-size: 0.8125rem;
  color: #5c6b7a;
  margin-top: 0.375rem;
  line-height: 1.45;
`;

const Grid = styled.div<{ $cols?: number }>`
  display: grid;
  grid-template-columns: repeat(${p => p.$cols || 2}, minmax(0, 1fr));
  gap: 0 1.25rem;

  @media (max-width: 1100px) { grid-template-columns: minmax(0, 1fr); }
`;

const Choices = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
`;

const Choice = styled.button<{ $on: boolean }>`
  padding: 0.625rem 1rem;
  border: 2px solid ${p => (p.$on ? "#3b82f6" : "#e0e7ef")};
  border-radius: 8px;
  background: ${p => (p.$on ? "#eff6ff" : "white")};
  color: ${p => (p.$on ? "#1e40af" : "#0a3655")};
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;

  &:hover { border-color: #3b82f6; }
`;

const AddressRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9375rem;
  color: #5c6b7a;

  @media (max-width: 600px) { flex-direction: column; align-items: stretch; }
`;

const CoverRow = styled.div`
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 1.5rem;
  align-items: start;

  @media (max-width: 1100px) { grid-template-columns: minmax(0, 1fr); }
`;

const PhotoSlot = styled.label<{ $busy?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 16 / 10;
  padding: 1rem;
  border: 2px dashed #b6c5d6;
  border-radius: 14px;
  background: #f7faff;
  color: #1e40af;
  font-size: 0.9375rem;
  font-weight: 600;
  text-align: center;
  cursor: ${p => (p.$busy ? "progress" : "pointer")};

  &:hover, &:focus-within { border-color: #3b82f6; }

  input { position: absolute; opacity: 0; pointer-events: none; width: 1px; height: 1px; }
`;

const ReplacePhoto = styled(PhotoSlot)`
  aspect-ratio: auto;
  margin-top: 0.75rem;
  padding: 0.5rem 1rem;
  border: 2px solid #e0e7ef;
  border-radius: 8px;
  background: white;
  font-size: 0.875rem;
`;

const BlockPhoto = styled.img`
  display: block;
  width: 100%;
  border-radius: 14px;
`;

const BlockCard = styled.div`
  border: 1px solid #dbe4ee;
  border-radius: 12px;
  padding: 1rem 1.25rem 1.25rem;
  margin-bottom: 0.75rem;
`;

const BlockHead = styled.div`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-bottom: 0.625rem;

  strong { flex: 1; font-size: 0.8125rem; font-weight: 600; color: #5c6b7a; }
`;

const IconButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #374151;
  cursor: pointer;

  &:hover:not(:disabled) { background: #eef2f7; }
  &:disabled { opacity: 0.3; cursor: default; }
`;

// Grows with what is written, so nobody edits a long article through a slot
const GrowingText = styled(FormTextarea)`
  field-sizing: content;
  min-height: 3rem;
  line-height: 1.6;
`;

const HeadingInput = styled(FormInput)`
  font-size: 1.125rem;
  font-weight: 600;
`;

const AddRow = styled(Choices)`
  margin-top: 1.25rem;
  align-items: center;

  span { font-size: 0.875rem; font-weight: 600; color: #0a3655; margin-right: 0.25rem; }
`;

const Approval = styled.label`
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  padding: 1rem 1.25rem;
  border-radius: 12px;
  background: #fffbeb;
  color: #78350f;
  font-size: 0.9375rem;
  line-height: 1.5;
  cursor: pointer;

  input { width: 20px; height: 20px; margin-top: 0.125rem; flex-shrink: 0; accent-color: #3b82f6; }
`;

const ErrorNote = styled.p`
  margin: 0 0 1.5rem;
  padding: 1rem 1.25rem;
  border-radius: 12px;
  background: #fee2e2;
  color: #991b1b;
  font-size: 0.9375rem;
  line-height: 1.5;
`;

const Svg = ({ d }: { d: string }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/* ─── Photo picker ─── */

function PhotoPicker({ token, label, busyLabel, replace, onUploaded }: {
  token: string; label: string; busyLabel: string; replace?: boolean; onUploaded: (src: string) => void;
}) {
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    let image: string;
    try {
      image = await preparePhoto(file);
    } catch {
      showToast(lang === "zh" ? "无法打开此照片，请使用 JPG 或 PNG。" : "This photo could not be opened. Save it as JPG or PNG and try again.", "error");
      setBusy(false);
      return;
    }
    try {
      onUploaded((await blogApi<{ src: string }>("image/upload", { token, image })).src);
    } catch (err) {
      showToast(blogError(err, lang === "zh" ? "上传失败" : "The photo could not be uploaded. Try again."), "error");
    } finally {
      setBusy(false);
    }
  };

  const Slot = replace ? ReplacePhoto : PhotoSlot;
  return (
    <Slot $busy={busy}>
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={pick} />
      {busy ? busyLabel : label}
    </Slot>
  );
}

/* ─── Page ─── */

export default function BlogEditorPage() {
  const router = useRouter();
  const id = String(useParams()?.id);
  const isNew = id === "new";
  const uid = useId();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { lang } = useLanguage();
  const { showToast } = useToast();
  const L = (en: string, zh: string) => (lang === "zh" ? zh : en);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [saved, setSaved] = useState<Post | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState<"publish" | "unpublish" | "delete" | null>(null);
  const loadedId = useRef("");
  const latestForm = useRef(form);
  useEffect(() => { latestForm.current = form; }, [form]);

  const allowed = !!token && isPortalUser(role) && canSeeAllTeams(adminProfile) && hasPermission(adminProfile, "manage_blog");

  useEffect(() => {
    if (isLoading) return;
    if (!token || !isPortalUser(role)) router.push("/login");
    else if (adminProfile && !allowed) router.push("/admin");
  }, [token, role, isLoading, adminProfile, allowed, router]);

  useEffect(() => {
    // Once per post: a refreshed login token must not reload over what is being written
    if (!allowed || isNew || loadedId.current === id) return;
    loadedId.current = id;
    blogApi<Post>("get", { token, id }).then(
      (loaded) => { setSaved(loaded); setForm(toForm(loaded)); },
      (err) => setLoadError(blogError(err, "Failed to load this post"))
    );
  }, [allowed, isNew, id, token]);

  // Nothing written is lost by closing the tab or following a link by accident
  useEffect(() => {
    if (!dirty) return;
    const question = lang === "zh" ? "您有未保存的更改，确定离开吗？" : "You have changes that are not saved. Leave anyway?";
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a[href]");
      if (!link || link.getAttribute("target") === "_blank") return;
      if (!window.confirm(question)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, lang]);

  const post = useMemo(() => toPost(form), [form]);

  if (loadError) {
    return (
      <MainLayout currentPage={L("Blog", "博客")} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
        <Container>
          <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
          <MainContent>
            <EmptyState role="alert">
              <EmptyText>{loadError}</EmptyText>
              <Link href="/admin/blog">{L("Back to all posts", "返回全部文章")}</Link>
            </EmptyState>
          </MainContent>
        </Container>
      </MainLayout>
    );
  }
  if (!allowed || (!isNew && !saved)) return <Container><LoadingText>{L("Loading...", "加载中...")}</LoadingText></Container>;

  const live = saved?.status === "published";
  const patch = (p: Partial<Form>) => { setForm((f) => ({ ...f, ...p })); setDirty(true); };
  const setBlocks = (change: (blocks: EditorBlock[]) => EditorBlock[]) => { setForm((f) => ({ ...f, blocks: change(f.blocks) })); setDirty(true); };
  const editBlock = (key: number, p: Partial<EditorBlock>) => setBlocks((bs) => bs.map((b) => (b.key === key ? { ...b, ...p } : b)));
  const moveBlock = (i: number, by: number) => setBlocks((bs) => { const next = [...bs]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; });

  const setType = (type: PostType) => {
    const untouched = form.blocks.every((b) => !b.text.trim() && !b.src);
    patch({ type, ...(type === "case-study" && untouched && { blocks: caseStudyBlocks() }) });
  };

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setSaveError("");
    try {
      await action();
    } catch (err) {
      setSaveError(blogError(err, fallback));
      window.scrollTo({ top: 0 });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const save = (publish: boolean) =>
    run(async () => {
      const result = await blogApi<Post>("save", { token, post, publish, ...(saved && { id: saved.id, version: saved.updated_at }) });
      // The form stays as it is, with what the server filled in. Anything typed
      // while it was saving still counts as not saved.
      loadedId.current = result.id;
      setSaved(result);
      setDirty(latestForm.current !== form);
      setForm((f) => ({ ...f, slug: result.slug, date: result.date }));
      showToast(publish ? L("Published", "已发布") : result.status === "published" ? L("Live post updated", "已更新线上文章") : L("Draft saved", "草稿已保存"), "success");
      // Not router.replace: that would load the page again and lose empty boxes
      if (isNew) window.history.replaceState(null, "", `/admin/blog/${result.id}`);
    }, L("Could not save. Check your connection and try again.", "保存失败，请检查网络后重试。"));

  const unpublish = () =>
    run(async () => {
      const result = await blogApi<Post>("unpublish", { token, id: saved!.id });
      // Only the status changed, so anything typed since the last save stays
      setSaved(result);
      showToast(L("Taken off the website", "已从官网下线"), "success");
    }, L("Could not unpublish. Try again.", "下线失败，请重试。"));

  const remove = () =>
    run(async () => {
      await blogApi("delete", { token, id: saved!.id });
      setDirty(false);
      showToast(L("Draft deleted", "草稿已删除"), "success");
      router.push("/admin/blog");
    }, L("Could not delete. Try again.", "删除失败，请重试。"));

  const kinds: [BlockKind, string][] = [
    ["text", L("Text", "正文")],
    ["heading", L("Heading", "小标题")],
    ["list", L("Bullet list", "项目列表")],
    ["steps", L("Numbered steps", "编号步骤")],
    ["note", L("Highlighted box", "重点框")],
    ["image", L("Photo", "照片")],
  ];
  const kindLabel = Object.fromEntries(kinds) as Record<BlockKind, string>;

  const field = (key: string) => `${uid}-${key}`;
  const heading = form.title || (isNew ? L("New post", "新建文章") : "");

  return (
    <MainLayout currentPage={L("Blog", "博客")} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
      <Container>
        <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
        {/* visible overflow lets the save bar stick to the window */}
        <MainContent style={{ overflow: "visible", minWidth: 0 }}>
          <Bar style={{ top: 73 }}>
            <BarTitle>
              <Link href="/admin/blog">{L("All posts", "全部文章")}</Link>
              <h1>{heading}</h1>
            </BarTitle>
            {saved && (
              <StatusBadge $status={live ? "active" : "draft"}>{live ? L("Live", "已发布") : L("Draft", "草稿")}</StatusBadge>
            )}
            {dirty && <BarNote role="status">{L("Not saved", "未保存")}</BarNote>}
            <SecondaryButton type="button" aria-pressed={preview} onClick={() => { setPreview(!preview); window.scrollTo({ top: 0 }); }}>
              {preview ? L("Back to writing", "返回编辑") : L("Preview", "预览")}
            </SecondaryButton>
            {live ? (
              <PrimaryButton type="button" disabled={busy || !dirty} onClick={() => save(false)}>
                {busy ? L("Saving...", "保存中...") : L("Update live post", "更新线上文章")}
              </PrimaryButton>
            ) : (
              <>
                <SecondaryButton type="button" disabled={busy || !dirty} onClick={() => save(false)}>
                  {busy ? L("Saving...", "保存中...") : L("Save draft", "保存草稿")}
                </SecondaryButton>
                <PrimaryButton type="button" disabled={busy} onClick={() => setConfirm("publish")}>{L("Publish", "发布")}</PrimaryButton>
              </>
            )}
          </Bar>

          {saveError && <ErrorNote role="alert">{saveError}</ErrorNote>}

          {preview ? (
            <BlogPreview post={post} emptyText={L("Title", "标题")} />
          ) : (
            <>
              <Card>
                <CardTitle>{L("About this post", "基本信息")}</CardTitle>
                <FormGroup role="group" aria-label={L("Type", "类型")}>
                  <Choices>
                    <Choice type="button" $on={form.type === "article"} aria-pressed={form.type === "article"} onClick={() => setType("article")}>{L("Article", "文章")}</Choice>
                    <Choice type="button" $on={form.type === "case-study"} aria-pressed={form.type === "case-study"} onClick={() => setType("case-study")}>{L("Case study", "客户案例")}</Choice>
                  </Choices>
                  <Hint>{form.type === "article" ? L("Advice or news for readers.", "面向读者的建议或资讯。") : L("A real customer's story, with their approval.", "经客户同意的真实案例。")}</Hint>
                </FormGroup>
                <FormGroup>
                  <FormLabel htmlFor={field("title")}>{L("Title", "标题")}</FormLabel>
                  <FormInput id={field("title")} maxLength={160} value={form.title} onChange={(e) => patch({ title: e.target.value })} />
                </FormGroup>
                <FormGroup>
                  <FormLabel htmlFor={field("summary")}>{L("Summary", "摘要")}</FormLabel>
                  <FormTextarea id={field("summary")} rows={2} maxLength={300} value={form.summary} onChange={(e) => patch({ summary: e.target.value })} />
                  <Hint>{L(`One or two sentences. Shown on the blog page, in Google and when the link is shared. ${form.summary.length} of 300 characters.`, `一到两句话，显示在博客列表、Google 搜索和分享链接中。${form.summary.length} / 300 字符。`)}</Hint>
                </FormGroup>
                <Grid>
                  <FormGroup>
                    <FormLabel htmlFor={field("topic")}>{L("Topic", "主题")}</FormLabel>
                    <FormInput id={field("topic")} list={field("topics")} maxLength={40} value={form.category} onChange={(e) => patch({ category: e.target.value })} />
                    <datalist id={field("topics")}>{TOPICS.map((t) => <option key={t} value={t} />)}</datalist>
                    <Hint>{L("Pick one or type your own.", "可选择或自行输入。")}</Hint>
                  </FormGroup>
                  <FormGroup>
                    <FormLabel htmlFor={field("date")}>{L("Date shown", "显示日期")}</FormLabel>
                    <FormInput id={field("date")} type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} />
                    <Hint>{L("Leave empty to use the day you publish.", "留空则使用发布当天的日期。")}</Hint>
                  </FormGroup>
                </Grid>
                <FormGroup>
                  <FormLabel htmlFor={field("slug")}>{L("Web address", "网址")}</FormLabel>
                  <AddressRow>
                    <span>vendpos.com.au/blog/</span>
                    <FormInput
                      id={field("slug")}
                      maxLength={80}
                      value={form.slug}
                      disabled={!!saved?.published_at}
                      placeholder={L("made from the title", "根据标题生成")}
                      onChange={(e) => patch({ slug: e.target.value })}
                    />
                  </AddressRow>
                  <Hint>
                    {saved?.published_at
                      ? L("Fixed once published, so links people already have keep working.", "发布后不可更改，以保证已有链接有效。")
                      : L("Leave empty and it is made from the title when you save.", "留空则在保存时根据标题生成。")}
                  </Hint>
                </FormGroup>
              </Card>

              <Card>
                <CardTitle>{L("Cover photo", "封面照片")}</CardTitle>
                <CoverRow>
                  <div>
                    {form.cover.src && (
                      <Cover $style={form.cover.style}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imageUrl(form.cover.src)} alt="" />
                      </Cover>
                    )}
                    <PhotoPicker
                      token={token!}
                      replace={!!form.cover.src}
                      label={form.cover.src ? L("Choose a different photo", "更换照片") : L("Choose a photo", "选择照片")}
                      busyLabel={L("Uploading...", "上传中...")}
                      onUploaded={(src) => { setForm((f) => ({ ...f, cover: { ...f.cover, src } })); setDirty(true); }}
                    />
                  </div>
                  <div>
                    <FormGroup>
                      <FormLabel htmlFor={field("cover-alt")}>{L("What the photo shows", "照片内容描述")}</FormLabel>
                      <FormInput id={field("cover-alt")} maxLength={200} value={form.cover.alt} onChange={(e) => patch({ cover: { ...form.cover, alt: e.target.value } })} />
                      <Hint>{L("Read aloud to people who cannot see the photo.", "供无法看到照片的读者使用。")}</Hint>
                    </FormGroup>
                    <FormGroup role="group" aria-label={L("Kind of picture", "图片类型")}>
                      <FormLabel as="div">{L("Kind of picture", "图片类型")}</FormLabel>
                      <Choices>
                        {([
                          ["photo", L("Photo", "照片")],
                          ["phone", L("Phone screenshot", "手机截图")],
                          ["screen", L("Computer or tablet screenshot", "电脑或平板截图")],
                        ] as [CoverStyle, string][]).map(([style, label]) => (
                          <Choice key={style} type="button" $on={form.cover.style === style} aria-pressed={form.cover.style === style} onClick={() => patch({ cover: { ...form.cover, style } })}>
                            {label}
                          </Choice>
                        ))}
                      </Choices>
                      <Hint>{L("A photo fills the frame. Screenshots get a dark background and a device edge.", "照片会填满画面，截图则配深色背景和设备边框。")}</Hint>
                    </FormGroup>
                  </div>
                </CoverRow>
              </Card>

              {form.type === "case-study" && (
                <Card>
                  <CardTitle>{L("The customer", "客户信息")}</CardTitle>
                  <Grid>
                    {([
                      ["name", L("Customer name", "客户名称"), ""],
                      ["business", L("Type of business", "业务类型"), L("60-seat café", "60 座咖啡馆")],
                      ["location", L("Location", "地点"), L("Newtown, NSW", "Newtown, NSW")],
                      ["uses", L("VendPOS products used", "使用的 VendPOS 产品"), L("QR ordering, Kitchen display", "QR ordering, Kitchen display")],
                    ] as ["name" | "business" | "location" | "uses", string, string][]).map(([key, label, example]) => (
                      <FormGroup key={key}>
                        <FormLabel htmlFor={field(key)}>{label}</FormLabel>
                        <FormInput id={field(key)} maxLength={key === "uses" ? 400 : 100} placeholder={example && L(`e.g. ${example}`, `例如 ${example}`)} value={form.customer[key]} onChange={(e) => patch({ customer: { ...form.customer, [key]: e.target.value } })} />
                        {key === "uses" && <Hint>{L("Put a comma between products.", "用逗号分隔。")}</Hint>}
                      </FormGroup>
                    ))}
                  </Grid>
                  <FormLabel as="div">{L("Results (optional, up to three)", "成果（可选，最多三项）")}</FormLabel>
                  <Grid $cols={3}>
                    {form.results.map((r, i) => {
                      const edit = (p: Partial<typeof r>) => patch({ results: form.results.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                      return (
                        <FormGroup key={i}>
                          <FormInput aria-label={L(`Result ${i + 1} figure`, `成果 ${i + 1} 数字`)} maxLength={20} placeholder={L("Figure, e.g. 20%", "数字，例如 20%")} value={r.value} onChange={(e) => edit({ value: e.target.value })} />
                          <FormInput style={{ marginTop: "0.5rem" }} aria-label={L(`Result ${i + 1} description`, `成果 ${i + 1} 说明`)} maxLength={120} placeholder={L("What improved, over how long", "改善内容及时间")} value={r.label} onChange={(e) => edit({ label: e.target.value })} />
                        </FormGroup>
                      );
                    })}
                  </Grid>
                  <FormGroup>
                    <FormLabel htmlFor={field("quote")}>{L("Quote (optional)", "客户评价（可选）")}</FormLabel>
                    <FormTextarea id={field("quote")} rows={2} maxLength={500} value={form.quote.text} onChange={(e) => patch({ quote: { ...form.quote, text: e.target.value } })} />
                    <Hint>{L("The customer's own words, without quotation marks.", "客户原话，无需加引号。")}</Hint>
                  </FormGroup>
                  <Grid>
                    <FormGroup>
                      <FormLabel htmlFor={field("quote-name")}>{L("Who said it", "评价人")}</FormLabel>
                      <FormInput id={field("quote-name")} maxLength={100} value={form.quote.name} onChange={(e) => patch({ quote: { ...form.quote, name: e.target.value } })} />
                    </FormGroup>
                    <FormGroup>
                      <FormLabel htmlFor={field("quote-role")}>{L("Their role", "职位")}</FormLabel>
                      <FormInput id={field("quote-role")} maxLength={100} placeholder={L("e.g. Owner", "例如 店主")} value={form.quote.role} onChange={(e) => patch({ quote: { ...form.quote, role: e.target.value } })} />
                    </FormGroup>
                  </Grid>
                  <Approval>
                    <input type="checkbox" checked={form.approved} onChange={(e) => patch({ approved: e.target.checked })} />
                    <span>{L("The customer has approved this story, including their name, the figures, the quote and the photos. Needed before publishing.", "客户已同意发布此案例，包括其名称、数据、评价和照片。发布前必须勾选。")}</span>
                  </Approval>
                </Card>
              )}

              <Card>
                <CardTitle>{L("Article", "正文")}</CardTitle>
                {form.blocks.map((b, i) => (
                  <BlockCard key={b.key}>
                    <BlockHead>
                      <strong>{kindLabel[b.kind]}</strong>
                      <IconButton type="button" disabled={i === 0} aria-label={L("Move up", "上移")} title={L("Move up", "上移")} onClick={() => moveBlock(i, -1)}><Svg d="M12 19V5M6 11l6-6 6 6" /></IconButton>
                      <IconButton type="button" disabled={i === form.blocks.length - 1} aria-label={L("Move down", "下移")} title={L("Move down", "下移")} onClick={() => moveBlock(i, 1)}><Svg d="M12 5v14M6 13l6 6 6-6" /></IconButton>
                      <IconButton type="button" aria-label={L("Remove", "删除")} title={L("Remove", "删除")} onClick={() => setBlocks((bs) => bs.filter((x) => x.key !== b.key))}><Svg d="M6 6l12 12M18 6L6 18" /></IconButton>
                    </BlockHead>
                    {b.kind === "heading" ? (
                      <HeadingInput aria-label={kindLabel.heading} maxLength={160} value={b.text} onChange={(e) => editBlock(b.key, { text: e.target.value })} />
                    ) : b.kind === "image" ? (
                      <CoverRow>
                        <div>
                          {b.src && <BlockPhoto src={imageUrl(b.src)} alt="" />}
                          <PhotoPicker
                            token={token!}
                            replace={!!b.src}
                            label={b.src ? L("Choose a different photo", "更换照片") : L("Choose a photo", "选择照片")}
                            busyLabel={L("Uploading...", "上传中...")}
                            onUploaded={(src) => editBlock(b.key, { src })}
                          />
                        </div>
                        <div>
                          <FormGroup>
                            <FormLabel htmlFor={field(`alt-${b.key}`)}>{L("What the photo shows", "照片内容描述")}</FormLabel>
                            <FormInput id={field(`alt-${b.key}`)} maxLength={200} value={b.alt} onChange={(e) => editBlock(b.key, { alt: e.target.value })} />
                          </FormGroup>
                          <FormGroup>
                            <FormLabel htmlFor={field(`caption-${b.key}`)}>{L("Caption (optional)", "图注（可选）")}</FormLabel>
                            <FormInput id={field(`caption-${b.key}`)} maxLength={300} value={b.caption} onChange={(e) => editBlock(b.key, { caption: e.target.value })} />
                          </FormGroup>
                        </div>
                      </CoverRow>
                    ) : (
                      <>
                        {b.kind === "note" && (
                          <FormInput style={{ marginBottom: "0.5rem" }} aria-label={L("Box label", "重点框标题")} maxLength={100} placeholder={L("Label, e.g. Try this (optional)", "标题，例如 小贴士（可选）")} value={b.title} onChange={(e) => editBlock(b.key, { title: e.target.value })} />
                        )}
                        <GrowingText
                          aria-label={kindLabel[b.kind]}
                          rows={b.kind === "text" ? 5 : 3}
                          placeholder={
                            b.kind === "text" ? L("Write or paste here. Each new line starts a new paragraph.", "在此撰写或粘贴。换行即新段落。")
                              : b.kind === "note" ? "" : L("One item per line", "每行一项")
                          }
                          value={b.text}
                          onChange={(e) => editBlock(b.key, { text: e.target.value })}
                        />
                      </>
                    )}
                  </BlockCard>
                ))}
                <AddRow role="group" aria-label={L("Add to the article", "添加内容")}>
                  <span>{L("Add", "添加")}</span>
                  {kinds.map(([kind, label]) => (
                    <Choice key={kind} type="button" $on={false} onClick={() => setBlocks((bs) => [...bs, newBlock(kind)])}>{label}</Choice>
                  ))}
                </AddRow>
              </Card>

              <Card>
                <CardTitle>{L("Button at the end", "文末按钮")}</CardTitle>
                <Grid>
                  <FormGroup>
                    <FormLabel htmlFor={field("link-to")}>{L("Opens", "打开页面")}</FormLabel>
                    <FormSelect id={field("link-to")} value={form.link.to} onChange={(e) => patch({ link: { ...form.link, to: e.target.value } })}>
                      {/* A page that is no longer in the list is kept rather than silently changed */}
                      {!LINK_PAGES.some(([to]) => to === form.link.to) && <option value={form.link.to}>{form.link.to || L("Choose a page", "选择页面")}</option>}
                      {LINK_PAGES.map(([to, label]) => <option key={to} value={to}>{label}</option>)}
                    </FormSelect>
                  </FormGroup>
                  <FormGroup>
                    <FormLabel htmlFor={field("link-label")}>{L("Button text", "按钮文字")}</FormLabel>
                    <FormInput id={field("link-label")} maxLength={60} value={form.link.label} onChange={(e) => patch({ link: { ...form.link, label: e.target.value } })} />
                  </FormGroup>
                </Grid>
              </Card>

              {saved && (
                <Card>
                  <Choices style={{ alignItems: "center" }}>
                    <BarNote style={{ flex: 1 }}>
                      {L("Last saved", "最后保存")} {new Date(saved.updated_at).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}, {saved.updated_by}
                    </BarNote>
                    {live ? (
                      <>
                        <a href={`${WEBSITE}/blog/${saved.slug}`} target="_blank" rel="noopener noreferrer" style={{ color: "#1e40af", fontSize: "0.875rem", fontWeight: 600, marginRight: "0.75rem" }}>
                          {L("See it on the website", "在官网查看")}
                        </a>
                        <ActionButton type="button" $variant="reject" disabled={busy} onClick={() => setConfirm("unpublish")}>{L("Unpublish", "下线")}</ActionButton>
                      </>
                    ) : (
                      <ActionButton type="button" $variant="delete" disabled={busy} onClick={() => setConfirm("delete")}>{L("Delete draft", "删除草稿")}</ActionButton>
                    )}
                  </Choices>
                </Card>
              )}
            </>
          )}

          <Modal $show={!!confirm} onClick={() => !busy && setConfirm(null)}>
            {confirm && (
              <ModalContent role="dialog" aria-modal="true" aria-labelledby={field("confirm")} style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
                <ModalTitle id={field("confirm")}>
                  {confirm === "publish" ? L("Publish this post?", "发布此文章？") : confirm === "unpublish" ? L("Take this post off the website?", "将此文章从官网下线？") : L("Delete this draft?", "删除此草稿？")}
                </ModalTitle>
                <ModalText>
                  {confirm === "publish" ? L("Anyone can read it on vendpos.com.au within about a minute.", "约一分钟内，所有人都可在 vendpos.com.au 阅读。")
                    : confirm === "unpublish" ? L("It becomes a draft again. Links to it will open the blog page instead.", "文章将恢复为草稿，原链接会打开博客首页。")
                      : L("This cannot be undone.", "此操作无法撤销。")}
                </ModalText>
                <ModalActions>
                  <ModalButton type="button" disabled={busy} onClick={() => setConfirm(null)}>{L("Cancel", "取消")}</ModalButton>
                  <ModalButton
                    type="button"
                    autoFocus
                    disabled={busy}
                    $primary={confirm === "publish"}
                    $danger={confirm !== "publish"}
                    onClick={() => (confirm === "publish" ? save(true) : confirm === "unpublish" ? unpublish() : remove())}
                  >
                    {confirm === "publish" ? L("Publish", "发布") : confirm === "unpublish" ? L("Unpublish", "下线") : L("Delete", "删除")}
                  </ModalButton>
                </ModalActions>
              </ModalContent>
            )}
          </Modal>
        </MainContent>
      </Container>
    </MainLayout>
  );
}
