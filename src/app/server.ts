// サーバー専用コード。APIルート（src/app/api/route.ts）からのみ import します。
// クライアント側の page.tsx からは絶対に import しません。
// service role key や管理者パスコードは NEXT_PUBLIC_ ではない環境変数から読むため、
// クライアントには送られません。

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { Letter, Monster } from "./shared";

// ---------- Supabase クライアント ----------

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function isSupabaseConfigured(): boolean {
  return Boolean(url && anonKey);
}

/** 公開読み取り用（RLSで公開行のみ） */
export function getPublicClient(): SupabaseClient | null {
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, { auth: { persistSession: false } });
}

/**
 * 管理用（service role）。サーバー側でのみ呼び出すこと。
 * このキーは NEXT_PUBLIC_ ではないため、クライアントには絶対に送られません。
 */
export function getServiceClient(): SupabaseClient | null {
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

// ---------- データ取得 ----------

export async function fetchPublishedMonsters(): Promise<Monster[]> {
  const db = getPublicClient();
  if (!db) return [];
  const { data } = await db
    .from("monsters")
    .select("*")
    .eq("is_published", true)
    .order("created_at", { ascending: true });
  return (data as Monster[]) || [];
}

export async function fetchMonster(id: string): Promise<Monster | null> {
  const db = getPublicClient();
  if (!db) return null;
  const { data } = await db
    .from("monsters")
    .select("*")
    .eq("id", id)
    .eq("is_published", true)
    .single();
  return (data as Monster) || null;
}

export async function fetchLetters(monsterId: string): Promise<Letter[]> {
  const db = getPublicClient();
  if (!db) return [];
  const { data } = await db
    .from("letters")
    .select("*")
    .eq("monster_id", monsterId)
    .eq("is_published", true)
    .order("created_at", { ascending: false });
  return (data as Letter[]) || [];
}

export async function fetchLetterCounts(): Promise<Record<string, number>> {
  const db = getPublicClient();
  if (!db) return {};
  const { data } = await db.from("letters").select("monster_id").eq("is_published", true);
  const counts: Record<string, number> = {};
  for (const row of data || []) counts[row.monster_id] = (counts[row.monster_id] || 0) + 1;
  return counts;
}

/** 管理画面用: 非公開も含め全件取得（呼び出し側で管理者認証を確認すること） */
export async function fetchAllForAdmin(): Promise<{ monsters: Monster[]; letters: Letter[] }> {
  const db = getServiceClient();
  if (!db) return { monsters: [], letters: [] };
  const [m, l] = await Promise.all([
    db.from("monsters").select("*").order("created_at", { ascending: true }),
    db.from("letters").select("*").order("created_at", { ascending: false }),
  ]);
  return {
    monsters: (m.data as Monster[]) || [],
    letters: (l.data as Letter[]) || [],
  };
}

export async function fetchAllLettersForAdmin(): Promise<Letter[]> {
  const db = getServiceClient();
  if (!db) return [];
  const { data } = await db
    .from("letters")
    .select("*")
    .order("created_at", { ascending: false });
  return (data as Letter[]) || [];
}

// ---------- 管理者認証（パスコード＋署名付き httpOnly Cookie） ----------

export const ADMIN_COOKIE = "monster_admin_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12時間

function secret(): string {
  return process.env.ADMIN_SESSION_SECRET || "";
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

export function createSessionValue(now = Date.now()): string {
  const expires = String(now + SESSION_TTL_MS);
  return `${expires}.${sign(expires)}`;
}

export function verifySessionValue(value: string | undefined): boolean {
  if (!value || !secret()) return false;
  const [expires, sig] = value.split(".");
  if (!expires || !sig) return false;
  if (Number(expires) < Date.now()) return false;
  const expected = sign(expires);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isAdmin(): boolean {
  return verifySessionValue(cookies().get(ADMIN_COOKIE)?.value);
}

export function checkPasscode(input: unknown): boolean {
  const expected = process.env.ADMIN_PASSCODE || "";
  if (!expected || typeof input !== "string") return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  };
}
