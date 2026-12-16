"use client";

import styled from "styled-components";
import { formatPostDate, imageUrl, type Block, type CoverStyle, type PostContent } from "@/lib/blog";

/**
 * The post as visitors will see it. The measurements and colours are copied
 * from the website's src/pages/Blog.css; change both together.
 */

const Page = styled.article`
  background: white;
  border-radius: 16px;
  box-shadow: 0 4px 16px rgba(30, 64, 175, 0.08);
  padding: 3rem 1.5rem;
  color: #11151f;
  font-size: 1.075rem;
  line-height: 1.75;
  overflow-wrap: anywhere;

  > * {
    max-width: 44rem;
    margin-left: auto;
    margin-right: auto;
  }
`;

const Head = styled.header`
  line-height: 1.5;

  h1 {
    font-size: clamp(2rem, 4.5vw, 2.9rem);
    line-height: 1.12;
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 1rem;
  }

  > p {
    font-size: 1.2rem;
    color: #5a6072;
    margin: 0 0 1.25rem;
  }
`;

const Meta = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: 0.86rem;
  color: #5a6072;

  strong {
    font-weight: 600;
    color: #11151f;
  }
`;

export const Cover = styled.div<{ $style: CoverStyle }>`
  overflow: hidden;
  aspect-ratio: 16 / ${p => (p.$style === "phone" ? 8 : 10)};
  border-radius: 20px;
  background: radial-gradient(ellipse 90% 80% at 50% 0%, rgba(36, 47, 92, 0.55), transparent 75%), #0b0f22;

  img { display: block; }

  ${p =>
    p.$style === "phone"
      ? `
    display: flex; align-items: flex-start; justify-content: center; padding-top: 8%;
    img { width: 36%; height: auto; border: 5px solid #262d47; border-bottom: 0; border-radius: 26px 26px 0 0; }`
      : p.$style === "screen"
        ? `
    padding: 7% 0 0 7%;
    img { width: 150%; max-width: none; border: 5px solid #262d47; border-radius: 16px; }`
        : `
    img { width: 100%; height: 100%; object-fit: cover; }`}
`;

const Body = styled.div`
  margin-top: 2.5rem;

  > p, > ul, > ol { margin: 0 0 1.25rem; }
  > h2 { font-size: 1.45rem; font-weight: 600; line-height: 1.25; margin: 2.5rem 0 0.75rem; }
  > ul, > ol { display: grid; gap: 0.5rem; padding-left: 1.4rem; }
  > ul { list-style: disc; }
  > ol { list-style: decimal; }
  li::marker { font-weight: 600; color: #ff5a1f; }

  > figure { margin: 2rem 0; }
  > figure img { display: block; width: 100%; height: auto; border-radius: 20px; }
  > figure figcaption { margin-top: 0.6rem; font-size: 0.9rem; color: #5a6072; }
`;

const Note = styled.aside`
  margin: 2rem 0;
  padding: 1.25rem 1.5rem;
  border-radius: 14px;
  background: rgba(255, 90, 31, 0.1);

  strong { display: block; font-weight: 600; }
  p { margin: 0; }
`;

const EndButton = styled.span`
  display: inline-block;
  margin-top: 1.25rem;
  padding: 0.75rem 1.4rem;
  border-radius: 8px;
  background: #ff5a1f;
  color: white;
  font-size: 1rem;
  font-weight: 500;
  line-height: 1.4;
`;

const Facts = styled.dl`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem 2rem;
  margin: 0 0 2.25rem;
  line-height: 1.5;

  dt { font-size: 0.86rem; color: #5a6072; }
  dd { margin: 0; font-weight: 600; }
`;

const Results = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: 1.5rem 2rem;
  margin-bottom: 2.25rem;
  padding: 1.75rem;
  border-radius: 20px;
  background: #0f1427;
  color: rgba(255, 255, 255, 0.78);
  font-size: 0.95rem;
  line-height: 1.5;

  strong { display: block; font-size: 2rem; font-weight: 600; line-height: 1.2; letter-spacing: -0.02em; color: white; }
`;

const Quote = styled.blockquote`
  margin: 0 0 3rem;
  font-size: 1.4rem;
  font-weight: 500;
  line-height: 1.4;
  letter-spacing: -0.01em;

  footer { margin-top: 1rem; font-size: 0.95rem; font-weight: 400; letter-spacing: 0; color: #5a6072; }
  strong { display: block; font-weight: 600; color: #11151f; }
`;

const Empty = styled.span`
  color: #9ca3af;
`;

function BlockView({ block }: { block: Block }) {
  if (typeof block === "string") return <p>{block}</p>;
  if ("h" in block) return <h2>{block.h}</h2>;
  if ("note" in block) {
    return (
      <Note>
        {block.title && <strong>{block.title}</strong>}
        <p>{block.note}</p>
      </Note>
    );
  }
  if ("image" in block) {
    return (
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(block.image.src)} alt={block.image.alt} />
        {block.image.caption && <figcaption>{block.image.caption}</figcaption>}
      </figure>
    );
  }
  const List = block.ordered ? "ol" : "ul";
  return <List>{block.list.map((item, i) => <li key={i}>{item}</li>)}</List>;
}

export default function BlogPreview({ post, emptyText }: { post: PostContent; emptyText: string }) {
  const { customer, quote } = post;
  return (
    <Page>
      <Head>
        <h1>{post.title || <Empty>{emptyText}</Empty>}</h1>
        {post.summary && <p>{post.summary}</p>}
        <Meta>
          <strong>{post.type === "case-study" ? "Case study" : "Article"}</strong>
          {post.category && <span>{post.category}</span>}
          {post.date && <span>{formatPostDate(post.date)}</span>}
        </Meta>
        {post.cover.src && (
          <Cover $style={post.cover.style} style={{ marginTop: "2rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(post.cover.src)} alt={post.cover.alt} />
          </Cover>
        )}
      </Head>
      <Body>
        {customer && (
          <Facts>
            <div><dt>Customer</dt><dd>{customer.name}</dd></div>
            <div><dt>Business</dt><dd>{customer.business}</dd></div>
            <div><dt>Location</dt><dd>{customer.location}</dd></div>
            <div><dt>Uses</dt><dd>{customer.uses.join(", ")}</dd></div>
          </Facts>
        )}
        {post.results.length > 0 && (
          <Results>
            {post.results.map((r, i) => <div key={i}><strong>{r.value}</strong>{r.label}</div>)}
          </Results>
        )}
        {quote?.text && (
          <Quote>
            “{quote.text}”
            <footer><strong>{quote.name}</strong>{quote.role}</footer>
          </Quote>
        )}
        {post.body.map((block, i) => <BlockView key={i} block={block} />)}
        {post.link.label && <EndButton>{post.link.label}</EndButton>}
      </Body>
    </Page>
  );
}
