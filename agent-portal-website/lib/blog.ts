import axios from "axios";
import { API_CONFIG } from "@/config/api";

/**
 * Website blog: types, calls and the photo helper shared by the Blog screens.
 * The backend (routes/blog.js) describes the stored shape and checks it.
 */

export const WEBSITE = "https://www.vendpos.com.au";

export type PostType = "article" | "case-study";
export type CoverStyle = "photo" | "phone" | "screen";

export type Block =
  | string
  | { h: string }
  | { list: string[]; ordered?: boolean }
  | { note: string; title?: string }
  | { image: { src: string; alt: string; caption?: string } };

export interface PostContent {
  slug: string;
  type: PostType;
  category: string;
  date: string;
  title: string;
  summary: string;
  cover: { src: string; alt: string; style: CoverStyle };
  link: { to: string; label: string };
  body: Block[];
  customer: { name: string; business: string; location: string; uses: string[] } | null;
  results: { value: string; label: string }[];
  quote: { text: string; name: string; role: string } | null;
  customer_approved: boolean;
}

export interface Post extends PostContent {
  id: string;
  status: "draft" | "published";
  published_at?: string;
  updated_at: string;
  updated_by: string;
}

export type PostRow = Omit<Post, "body" | "customer" | "results" | "quote">;

/** Uploaded photos live on the backend; other paths are files on the website. */
export const imageUrl = (src: string) =>
  src.startsWith("/portal/") ? API_CONFIG.BASE_URL.replace(/\/$/, "") + src : src.startsWith("/") ? WEBSITE + src : src;

export const formatPostDate = (date: string) =>
  date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" }) : "";

export async function blogApi<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await axios.post(`/api/blog/${path}`, body);
  return res.data.data as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const blogError = (err: any, fallback: string): string => err?.response?.data?.message || fallback;

const MAX_SIDE = 1800;

/**
 * Photos straight off a phone are many megabytes, so they are shrunk here before
 * they are sent. Saved as JPG because WhatsApp and Facebook previews all read it.
 * Throws when the browser cannot open the file.
 */
export async function preparePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  // See-through parts of a PNG would otherwise turn black
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.86);
}
