// 単一APIエンドポイント（/api）。
// すべての操作は POST の JSON ボディにある `action` で振り分けます。
// 書き込みはすべてここ（サーバー側）で service role を使って行い、
// 管理系の action は必ずセッション Cookie を検証してから実行します。

import { NextResponse } from "next/server";
import { createHash } from "crypto";
import {
  ADMIN_COOKIE,
  checkPasscode,
  createSessionValue,
  fetchAllForAdmin,
  fetchAllLettersForAdmin,
  fetchLetterCounts,
  fetchLetters,
  fetchMonster,
  fetchPublishedMonsters,
  getServiceClient,
  isAdmin,
  isSupabaseConfigured,
  sessionCookieOptions,
} from "../server";
import { validateMonsterPayload } from "../shared";

export const dynamic = "force-dynamic";

const RATE_LIMIT_MS = 60_000;

function err(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function requireDb() {
  const db = getServiceClient();
  return db;
}

async function handlePostLetter(body: Record<string, unknown>) {
  const db = requireDb();
  if (!db) return err("サーバーが設定されていません。", 500);

  const monsterId = typeof body.monsterId === "string" ? body.monsterId : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const token = typeof body.token === "string" ? body.token : "";

  if (!monsterId || !token) return err("リクエストが不正です。", 400);
  if (text.length === 0) return err("手紙の本文を書いてください。", 400);
  if (text.length > 300) return err("手紙は300文字までです。", 400);

  const { data: monster } = await db
    .from("monsters")
    .select("id")
    .eq("id", monsterId)
    .eq("is_published", true)
    .single();
  if (!monster) return err("そのモンスターは見つかりませんでした。", 404);

  // 連投制限（トークン自体は保存せず、ハッシュのみを保存）
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data: limit } = await db
    .from("post_rate_limits")
    .select("last_post_at")
    .eq("token_hash", tokenHash)
    .single();
  if (limit && Date.now() - new Date(limit.last_post_at).getTime() < RATE_LIMIT_MS) {
    return err("手紙は1分に1通までです。少し待ってから置いてください。", 429);
  }

  const { error: insertError } = await db
    .from("letters")
    .insert({ monster_id: monsterId, body: text });
  if (insertError) return err("手紙を預かれませんでした。", 500);

  await db
    .from("post_rate_limits")
    .upsert({ token_hash: tokenHash, last_post_at: new Date().toISOString() });

  return NextResponse.json({ ok: true, message: "手紙を預かったよ。ここに置いておくね。" });
}

async function handleReportLetter(body: Record<string, unknown>) {
  const db = requireDb();
  if (!db) return err("サーバーが設定されていません。", 500);
  const letterId = typeof body.letterId === "string" ? body.letterId : "";
  if (!letterId) return err("リクエストが不正です。", 400);

  const { data: letter } = await db
    .from("letters")
    .select("reported_count")
    .eq("id", letterId)
    .single();
  if (!letter) return err("手紙が見つかりませんでした。", 404);

  const { error } = await db
    .from("letters")
    .update({ reported_count: (letter.reported_count || 0) + 1 })
    .eq("id", letterId);
  if (error) return err("通報できませんでした。", 500);
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return err("リクエストが不正です。", 400);
  }
  const action = typeof body.action === "string" ? body.action : "";

  switch (action) {
    // ---------- 公開側 ----------
    case "listMonsters": {
      const [monsters, counts] = await Promise.all([
        fetchPublishedMonsters(),
        fetchLetterCounts(),
      ]);
      return NextResponse.json({ monsters, counts, configured: isSupabaseConfigured() });
    }

    case "getMonster": {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return err("リクエストが不正です。", 400);
      const monster = await fetchMonster(id);
      if (!monster) return err("そのモンスターは見つかりませんでした。", 404);
      const letters = await fetchLetters(monster.id);
      return NextResponse.json({ monster, letters });
    }

    case "postLetter":
      return handlePostLetter(body);

    case "reportLetter":
      return handleReportLetter(body);

    // ---------- 管理者認証 ----------
    case "adminLogin": {
      if (!process.env.ADMIN_PASSCODE || !process.env.ADMIN_SESSION_SECRET) {
        return err("管理者認証がサーバーに設定されていません。", 500);
      }
      if (!checkPasscode(body.passcode)) return err("パスコードが違います。", 401);
      const res = NextResponse.json({ ok: true });
      res.cookies.set(ADMIN_COOKIE, createSessionValue(), sessionCookieOptions());
      return res;
    }

    case "adminLogout": {
      const res = NextResponse.json({ ok: true });
      res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
      return res;
    }

    // ---------- 管理系（すべてセッション検証必須） ----------
    case "adminListMonsters": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const { monsters, letters } = await fetchAllForAdmin();
      return NextResponse.json({ monsters, letters });
    }

    case "adminListLetters": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const letters = await fetchAllLettersForAdmin();
      return NextResponse.json({ letters });
    }

    case "adminUpsertMonster": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const db = requireDb();
      if (!db) return err("サーバーが設定されていません。", 500);
      const payload =
        body.monster && typeof body.monster === "object"
          ? (body.monster as Record<string, unknown>)
          : {};
      const v = validateMonsterPayload(payload);
      if ("error" in v) return err(v.error, 400);
      const id = typeof body.id === "string" && body.id ? body.id : null;
      if (id) {
        const { data, error } = await db
          .from("monsters")
          .update(v.value)
          .eq("id", id)
          .select("*")
          .single();
        if (error) return err("更新できませんでした。", 500);
        return NextResponse.json({ ok: true, monster: data });
      }
      const { data, error } = await db.from("monsters").insert(v.value).select("*").single();
      if (error) return err("登録できませんでした。", 500);
      return NextResponse.json({ ok: true, monster: data }, { status: 201 });
    }

    case "adminDeleteMonster": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const db = requireDb();
      if (!db) return err("サーバーが設定されていません。", 500);
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return err("リクエストが不正です。", 400);
      // letters.monster_id は on delete cascade のため、紐づく手紙も一緒に削除されます。
      const { error } = await db.from("monsters").delete().eq("id", id);
      if (error) return err("削除できませんでした。", 500);
      return NextResponse.json({ ok: true });
    }

    case "adminSetLetterStatus": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const db = requireDb();
      if (!db) return err("サーバーが設定されていません。", 500);
      const letterId = typeof body.letterId === "string" ? body.letterId : "";
      if (!letterId || typeof body.is_published !== "boolean") {
        return err("リクエストが不正です。", 400);
      }
      const { error } = await db
        .from("letters")
        .update({ is_published: body.is_published })
        .eq("id", letterId);
      if (error) return err("更新できませんでした。", 500);
      return NextResponse.json({ ok: true });
    }

    case "adminDeleteLetter": {
      if (!isAdmin()) return err("認証が必要です。", 401);
      const db = requireDb();
      if (!db) return err("サーバーが設定されていません。", 500);
      const letterId = typeof body.letterId === "string" ? body.letterId : "";
      if (!letterId) return err("リクエストが不正です。", 400);
      const { error } = await db.from("letters").delete().eq("id", letterId);
      if (error) return err("削除できませんでした。", 500);
      return NextResponse.json({ ok: true });
    }

    default:
      return err("不明な操作です。", 400);
  }
}
