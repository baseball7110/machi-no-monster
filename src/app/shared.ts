// クライアント・サーバー両方から安全に使える共有コード。
// 秘密情報（APIキーの秘密側、パスコード等）はここには一切置きません。

export type Monster = {
  id: string;
  name: string;
  profile: string;
  image_url: string | null;
  lat: number;
  lng: number;
  place_name: string;
  place_description: string;
  is_published: boolean;
  created_at: string;
};

export type Letter = {
  id: string;
  monster_id: string;
  body: string;
  is_published: boolean;
  reported_count: number;
  created_at: string;
};

export const MITSUKE_STATION = { lat: 37.54018, lng: 138.904722 };
export const TARGET_RADIUS_METERS = 2000;

export function distanceMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)}m`;
  return `${(m / 1000).toFixed(1)}km`;
}

export type MonsterPayloadValue = {
  name: string;
  profile: string;
  image_url: string | null;
  lat: number;
  lng: number;
  place_name: string;
  place_description: string;
  is_published: boolean;
};

export type MonsterPayloadValidation =
  | { error: string }
  | { value: MonsterPayloadValue };

/** 管理画面から受け取ったモンスター情報の検証・整形（APIルート側で使用） */
export function validateMonsterPayload(p: Record<string, unknown>): MonsterPayloadValidation {
  const name = typeof p.name === "string" ? p.name.trim() : "";
  const lat = typeof p.lat === "number" ? p.lat : Number(p.lat);
  const lng = typeof p.lng === "number" ? p.lng : Number(p.lng);
  if (!name) return { error: "名前を入力してください。" } as const;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90)
    return { error: "緯度が不正です。" } as const;
  if (!Number.isFinite(lng) || lng < -180 || lng > 180)
    return { error: "経度が不正です。" } as const;
  return {
    value: {
      name,
      profile: typeof p.profile === "string" ? p.profile : "",
      image_url:
        typeof p.image_url === "string" && p.image_url.trim() ? p.image_url.trim() : null,
      lat,
      lng,
      place_name: typeof p.place_name === "string" ? p.place_name.trim() : "",
      place_description: typeof p.place_description === "string" ? p.place_description : "",
      is_published: p.is_published !== false,
    },
  } as const;
}
