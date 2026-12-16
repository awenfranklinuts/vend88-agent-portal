"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import styled from "styled-components";
import { useAuth, isPortalUser, hasPermission, canSeeAllTeams } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import MainLayout from "@/components/layout/MainLayout";
import AdminSidebar from "@/components/layout/AdminSidebar";
import {
  Container, MainContent, ContentHeaderFlex, HeaderLeft, PageTitle, PageDescription, LoadingText,
  PrimaryButton, SecondaryButton, SearchFilterContainer, SearchInput, FilterSelect,
  TableContainer, TableWrapper, Table, Thead, Th, Tbody, Tr, Td,
  EmptyState, EmptyText, EmptySubtext, StatusBadge,
} from "@/components/ui/AdminPageLayout";
import { blogApi, blogError, formatPostDate, type PostRow } from "@/lib/blog";

/**
 * Website blog: every article and case study, drafts included. Writing happens
 * on /admin/blog/<id> (or /admin/blog/new). Super admins only for now.
 */

const TitleLink = styled(Link)`
  color: #0a3655;
  font-weight: 600;
  text-decoration: none;

  &:hover { text-decoration: underline; }
`;

const Address = styled.div`
  margin-top: 0.125rem;
  font-size: 0.8125rem;
  color: #5c6b7a;
  overflow-wrap: anywhere;
`;

const Nowrap = styled(Td)`
  white-space: nowrap;
`;

export default function BlogPage() {
  const router = useRouter();
  const { token, role, isLoading, adminProfile } = useAuth();
  const { lang } = useLanguage();
  const L = (en: string, zh: string) => (lang === "zh" ? zh : en);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [posts, setPosts] = useState<PostRow[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  const allowed = !!token && isPortalUser(role) && canSeeAllTeams(adminProfile) && hasPermission(adminProfile, "manage_blog");

  useEffect(() => {
    if (isLoading) return;
    if (!token || !isPortalUser(role)) router.push("/login");
    else if (adminProfile && !allowed) router.push("/admin");
  }, [token, role, isLoading, adminProfile, allowed, router]);

  const load = useCallback(() => {
    setError("");
    blogApi<PostRow[]>("list", { token }).then(setPosts, (err) => setError(blogError(err, "Failed to load posts")));
  }, [token]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) return <Container><LoadingText>Loading...</LoadingText></Container>;

  const q = search.trim().toLowerCase();
  const shown = (posts || []).filter(
    (p) => (!status || p.status === status) && (!q || `${p.title} ${p.category} ${p.slug}`.toLowerCase().includes(q))
  );
  const title = L("Blog", "博客");
  const newPost = () => router.push("/admin/blog/new");

  return (
    <MainLayout currentPage={title} onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}>
      <Container>
        <AdminSidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
        <MainContent>
          <ContentHeaderFlex>
            <HeaderLeft>
              <PageTitle>{title}</PageTitle>
              <PageDescription>
                {L("Articles and case studies on vendpos.com.au. Drafts are only visible here.", "vendpos.com.au 上的文章和客户案例。草稿仅在此处可见。")}
              </PageDescription>
            </HeaderLeft>
            <PrimaryButton type="button" onClick={newPost}>{L("New post", "新建文章")}</PrimaryButton>
          </ContentHeaderFlex>

          {error ? (
            <TableContainer>
              <EmptyState role="alert">
                <EmptyText>{error}</EmptyText>
                <SecondaryButton type="button" onClick={load}>{L("Try again", "重试")}</SecondaryButton>
              </EmptyState>
            </TableContainer>
          ) : !posts ? (
            <LoadingText>{L("Loading...", "加载中...")}</LoadingText>
          ) : posts.length === 0 ? (
            <TableContainer>
              <EmptyState>
                <EmptyText>{L("No posts yet", "暂无文章")}</EmptyText>
                <EmptySubtext>{L("Select New post to write the first one.", "点击“新建文章”撰写第一篇。")}</EmptySubtext>
              </EmptyState>
            </TableContainer>
          ) : (
            <>
              <SearchFilterContainer>
                <SearchInput
                  type="search"
                  aria-label={L("Search posts", "搜索文章")}
                  placeholder={L("Search by title or topic", "按标题或主题搜索")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <FilterSelect aria-label={L("Status", "状态")} value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">{L("All posts", "全部文章")}</option>
                  <option value="published">{L("Live", "已发布")}</option>
                  <option value="draft">{L("Drafts", "草稿")}</option>
                </FilterSelect>
              </SearchFilterContainer>
              <TableContainer>
                {shown.length === 0 ? (
                  <EmptyState><EmptyText>{L("No posts match", "没有匹配的文章")}</EmptyText></EmptyState>
                ) : (
                  <TableWrapper>
                    <Table>
                      <Thead>
                        <tr>
                          <Th>{L("Post", "文章")}</Th>
                          <Th>{L("Type", "类型")}</Th>
                          <Th>{L("Topic", "主题")}</Th>
                          <Th>{L("Status", "状态")}</Th>
                          <Th>{L("Date", "日期")}</Th>
                          <Th>{L("Last saved", "最后保存")}</Th>
                        </tr>
                      </Thead>
                      <Tbody>
                        {shown.map((p) => (
                          <Tr key={p.id}>
                            <Td>
                              <TitleLink href={`/admin/blog/${p.id}`}>{p.title}</TitleLink>
                              <Address>/blog/{p.slug}</Address>
                            </Td>
                            <Nowrap>{p.type === "case-study" ? L("Case study", "客户案例") : L("Article", "文章")}</Nowrap>
                            <Td>{p.category || "-"}</Td>
                            <Nowrap>
                              <StatusBadge $status={p.status === "published" ? "active" : "draft"}>
                                {p.status === "published" ? L("Live", "已发布") : L("Draft", "草稿")}
                              </StatusBadge>
                            </Nowrap>
                            <Nowrap>{formatPostDate(p.date) || "-"}</Nowrap>
                            <Td>
                              {new Date(p.updated_at).toLocaleDateString("en-AU", { dateStyle: "medium" })}
                              <Address>{p.updated_by}</Address>
                            </Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </TableWrapper>
                )}
              </TableContainer>
            </>
          )}
        </MainContent>
      </Container>
    </MainLayout>
  );
}
