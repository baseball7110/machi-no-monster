"use client";

// 画面全体をこの1ファイルで描画します。
// 画面遷移はハッシュ（#/explore、#/monster/<id>、#/admin）で切り替えます。
// データは単一APIエンドポイント（/api）へ action を送って取得します。
// サーバー専用コード（server.ts）はここからは import しません。

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import {
  MITSUKE_STATION,
  TARGET_RADIUS_METERS,
  distanceMeters,
  formatDistance,
  type Letter,
  type Monster,
} from "./shared";

// ---------- API ヘルパー ----------

async function api(payload: Record<string, unknown>) {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

// ---------- ハッシュルーティング ----------

type Route =
  | { view: "home" }
  | { view: "explore" }
  | { view: "monster"; id: string }
  | { view: "sankaku" }
  | { view: "admin" };

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, "");
  if (h === "explore") return { view: "explore" };
  if (h === "sankaku") return { view: "sankaku" };
  if (h === "admin") return { view: "admin" };
  if (h.startsWith("monster/")) return { view: "monster", id: decodeURIComponent(h.slice(8)) };
  return { view: "home" };
}

function monsterHref(id: string) {
  return `#/monster/${id}`;
}

// ---------- モンスターのアバター ----------

const PALETTES = ["#dfe9dc", "#e8e2d2", "#dde6ee", "#eee0dd", "#e6dfef", "#dcebe8"];

function colorFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

function MonsterAvatar({
  name,
  imageUrl,
  size = 96,
}: {
  name: string;
  imageUrl?: string | null;
  size?: number;
}) {
  if (imageUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={imageUrl}
        alt={name}
        width={size}
        height={size}
        style={{ width: size, height: size, objectFit: "cover", borderRadius: "50%" }}
      />
    );
  }
  const bg = colorFor(name);
  const initial = name.slice(0, 1);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={name}>
      <circle cx="50" cy="54" r="40" fill={bg} />
      <circle cx="38" cy="48" r="4" fill="#4a4a44" />
      <circle cx="62" cy="48" r="4" fill="#4a4a44" />
      <path d="M40 66 Q50 72 60 66" stroke="#4a4a44" strokeWidth="3" fill="none" strokeLinecap="round" />
      <text x="50" y="26" textAnchor="middle" fontSize="15" fill="#6b6b62">
        {initial}
      </text>
    </svg>
  );
}

// ---------- 地図（Leaflet + OpenStreetMap） ----------

/**
 * タイル読み込みに失敗した場合は、地点一覧へのフォールバック案内を表示します。
 * 現在地は端末内でのみ表示し、サーバーへは送信しません。
 */
function MonsterMap({ monsters, height = 340 }: { monsters: Monster[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tileFailed, setTileFailed] = useState(false);
  const [located, setLocated] = useState(false);

  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !ref.current || (ref.current as unknown as { _leaflet_id?: number })._leaflet_id) return;
      map = L.map(ref.current).setView([MITSUKE_STATION.lat, MITSUKE_STATION.lng], 14);
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      });
      let errors = 0;
      tiles.on("tileerror", () => {
        errors += 1;
        if (errors >= 4) setTileFailed(true);
      });
      tiles.addTo(map);
      L.circle([MITSUKE_STATION.lat, MITSUKE_STATION.lng], {
        radius: TARGET_RADIUS_METERS,
        color: "#8a9a85",
        weight: 1,
        fillColor: "#b9c8b2",
        fillOpacity: 0.12,
      }).addTo(map);
      L.marker([MITSUKE_STATION.lat, MITSUKE_STATION.lng]).addTo(map).bindPopup("見附駅");
      for (const m of monsters) {
        const icon = L.divIcon({
          className: "monster-pin",
          html: `<span>${m.name.slice(0, 1)}</span>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });
        L.marker([m.lat, m.lng], { icon })
          .addTo(map)
          .bindPopup(
            `<strong>${m.name}</strong><br/>${m.place_name}<br/><a href="#/monster/${m.id}">詳細を見る</a>`
          );
      }
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!map || cancelled) return;
            L.circleMarker([pos.coords.latitude, pos.coords.longitude], {
              radius: 7,
              color: "#3a6ea5",
              fillColor: "#3a6ea5",
              fillOpacity: 0.8,
            })
              .addTo(map)
              .bindPopup("現在地");
            setLocated(true);
          },
          () => undefined,
          { timeout: 8000 }
        );
      }
    })();
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [monsters]);

  return (
    <div>
      <div ref={ref} style={{ height, width: "100%", borderRadius: 12, background: "#eef0ec" }} />
      {tileFailed && (
        <p className="note">
          地図を読み込めませんでした。下の地点一覧からも探せます。
        </p>
      )}
      {located && <p className="note">現在地はこの端末の中だけに表示され、保存されません。</p>}
      <ul className="map-fallback-list">
        {monsters.map((m) => (
          <li key={m.id}>
            <a href={monsterHref(m.id)}>
              {m.name}（{m.place_name}）
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- 現在地付近のモンスター ----------

/**
 * 位置情報は端末内でのみ使い、サーバーへ送信・保存は一切しません。
 * 許可しない場合は一覧のまま表示します。
 */
function NearList({ monsters }: { monsters: Monster[] }) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [denied, setDenied] = useState(false);

  const sorted = useMemo(() => {
    if (!pos) return monsters;
    return [...monsters].sort(
      (a, b) =>
        distanceMeters(pos.lat, pos.lng, a.lat, a.lng) -
        distanceMeters(pos.lat, pos.lng, b.lat, b.lng)
    );
  }, [monsters, pos]);

  const locate = () => {
    if (!navigator.geolocation) {
      setDenied(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setDenied(true),
      { timeout: 8000 }
    );
  };

  return (
    <div>
      {!pos && (
        <button type="button" className="subtle-button" onClick={locate}>
          現在地から近い順に並べる
        </button>
      )}
      {denied && <p className="note">位置情報を使わなくても、一覧から探せます。</p>}
      <ul className="simple-list">
        {sorted.map((m) => (
          <li key={m.id}>
            <a href={monsterHref(m.id)}>
              {m.name} — {m.place_name}
              {pos && (
                <span className="muted">
                  {" "}
                  （約{formatDistance(distanceMeters(pos.lat, pos.lng, m.lat, m.lng))}）
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- 手紙一覧・通報 ----------

function ReportButton({ letterId }: { letterId: string }) {
  const [state, setState] = useState<"idle" | "done" | "sending">("idle");
  const report = async () => {
    if (state !== "idle") return;
    if (!window.confirm("この手紙を運営者に通報しますか？")) return;
    setState("sending");
    try {
      const { res } = await api({ action: "reportLetter", letterId });
      setState(res.ok ? "done" : "idle");
    } catch {
      setState("idle");
    }
  };
  return (
    <button type="button" className="text-button" onClick={report} disabled={state !== "idle"}>
      {state === "done" ? "通報しました" : "通報する"}
    </button>
  );
}

function LettersList({ letters }: { letters: Letter[] }) {
  if (letters.length === 0) {
    return <p className="muted">まだ手紙はありません。最初の手紙を置いてみませんか。</p>;
  }
  return (
    <ul className="letters-list">
      {letters.map((l) => (
        <li key={l.id} className="letter-card">
          <p className="letter-body">{l.body}</p>
          <div className="row-between">
            <span className="muted">
              匿名の誰か ・ {new Date(l.created_at).toLocaleDateString("ja-JP")}
            </span>
            <ReportButton letterId={l.id} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------- 手紙投稿フォーム ----------

const TOKEN_KEY = "monster_letter_token";

function getToken(): string {
  let t = localStorage.getItem(TOKEN_KEY);
  if (!t) {
    t =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}

function LetterForm({
  monsterId,
  monsterName,
  onPosted,
}: {
  monsterId: string;
  monsterName: string;
  onPosted: () => void;
}) {
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("sending");
    setMessage("");
    try {
      const { res, data } = await api({
        action: "postLetter",
        monsterId,
        body,
        token: getToken(),
      });
      if (!res.ok) {
        setStatus("error");
        setMessage(data.error || "投稿できませんでした。");
        return;
      }
      setStatus("done");
      setMessage("手紙を預かったよ。ここに置いておくね。");
      setBody("");
      onPosted();
    } catch {
      setStatus("error");
      setMessage("通信に失敗しました。電波の良い場所で、もう一度試してください。");
    }
  };

  return (
    <form onSubmit={submit} className="letter-form">
      <label htmlFor="letter-body">{monsterName}への手紙（最大300文字）</label>
      <textarea
        id="letter-body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={300}
        rows={5}
        required
        placeholder="ここに、小さな言葉を置いていってください。"
      />
      <div className="row-between">
        <span className="muted">{body.length} / 300</span>
        <button type="submit" disabled={status === "sending" || body.trim().length === 0}>
          {status === "sending" ? "預けています…" : "手紙を置く"}
        </button>
      </div>
      <p className="note">
        この手紙は公開されます。氏名・住所・電話番号などの個人情報は書かないでください。
        登録やログインは不要で、投稿者の情報や位置情報は保存されません。
      </p>
      {message && (
        <p role="status" className={status === "error" ? "error-text" : "success-text"}>
          {message}
        </p>
      )}
    </form>
  );
}

// ---------- ホーム ----------

function useMonsterList() {
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [configured, setConfigured] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api({ action: "listMonsters" });
        if (cancelled) return;
        setMonsters((data.monsters as Monster[]) || []);
        setCounts((data.counts as Record<string, number>) || {});
        setConfigured(data.configured !== false);
      } catch {
        // 通信に失敗した場合は空の一覧のまま表示します。
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { monsters, counts, configured, loaded };
}

function HomeView() {
  const { monsters, counts, configured, loaded } = useMonsterList();

  return (
    <div>
      <h1>街のモンスター</h1>
      <p className="lead">
        街の片隅に、誰かが小さなモンスターを置いた。
        そのモンスターは、人間の言葉を集めている。
      </p>
      <p className="lead">
        対象地域は、新潟県見附市・見附駅から半径2km圏内。
        街を歩いてモンスターを見つけたら、短い手紙を置いていくことができます。
        他の誰かが残した手紙を読むこともできます。
      </p>
      {!configured && (
        <p className="note">
          ※ データベースがまだ設定されていません。READMEの手順で Supabase を接続してください。
        </p>
      )}

      <h2>出現地点の地図</h2>
      <MonsterMap monsters={monsters} />
      <p>
        <a href="#/explore">街を歩いて探す →</a>
      </p>

      <h2>現在地付近のモンスター</h2>
      <NearList monsters={monsters} />

      <h2>モンスターの一覧</h2>
      <div className="monster-grid">
        {monsters.map((m) => (
          <a key={m.id} href={monsterHref(m.id)} className="monster-card">
            <MonsterAvatar name={m.name} imageUrl={m.image_url} size={64} />
            <span>
              <span className="card-name">{m.name}</span>
              <br />
              <span className="card-place">
                {m.place_name} ・ 手紙 {counts[m.id] || 0}通
              </span>
            </span>
          </a>
        ))}
      </div>
      {loaded && monsters.length === 0 && (
        <p className="muted">まだモンスターがいません。運営者が管理画面から登録できます。</p>
      )}
      {!loaded && <p className="muted">読み込んでいます…</p>}

      <h2>サイトへのご意見・ご要望</h2>
      <a href="#/sankaku" className="sankaku-card">
        <SankakuAvatar size={64} />
        <span>
          <span className="card-name">サンカク</span>
          <br />
          <span className="card-place">このサイトへの要望や感想は、どこからでも送れます</span>
        </span>
      </a>
    </div>
  );
}

// ---------- 探索 ----------

function ExploreView() {
  const { monsters } = useMonsterList();
  return (
    <div>
      <h1>街を歩いて探す</h1>
      <p className="lead">
        新潟県見附市・見附駅から半径2km圏内の地図です。
        地点を選ぶと、その場所のモンスターのページへ進めます。
        GPSを許可しない場合でも、下の一覧から閲覧できます。
      </p>
      <MonsterMap monsters={monsters} height={440} />
      <h2>地点の一覧</h2>
      <NearList monsters={monsters} />
    </div>
  );
}

// ---------- モンスター詳細 ----------

// 手紙の読み書きができる範囲（モンスターの場所からこの距離以内）
const LETTER_RANGE_METERS = 50;

function MonsterDetailView({ id }: { id: string }) {
  const [monster, setMonster] = useState<Monster | null>(null);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "notfound">("loading");
  // 現在地チェック: checking=確認中 / within=範囲内 / far=範囲外 / blocked=位置情報を取得できない
  const [access, setAccess] = useState<"checking" | "within" | "far" | "blocked">("checking");
  const [dist, setDist] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const { res, data } = await api({ action: "getMonster", id });
      if (!res.ok) {
        setState("notfound");
        return;
      }
      setMonster(data.monster as Monster);
      setLetters((data.letters as Letter[]) || []);
      setState("ok");
    } catch {
      setState("notfound");
    }
  }, [id]);

  useEffect(() => {
    setState("loading");
    load();
  }, [load]);

  // 現在地とモンスターの距離を判定する（位置情報は端末内でのみ使い、送信・保存しません）
  const checkLocation = useCallback(() => {
    if (!monster) return;
    if (!navigator.geolocation) {
      setAccess("blocked");
      return;
    }
    setAccess("checking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const d = distanceMeters(pos.coords.latitude, pos.coords.longitude, monster.lat, monster.lng);
        setDist(d);
        setAccess(d <= LETTER_RANGE_METERS ? "within" : "far");
      },
      () => setAccess("blocked"),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, [monster]);

  useEffect(() => {
    if (monster) checkLocation();
  }, [monster, checkLocation]);

  if (state === "loading") return <p className="muted">読み込んでいます…</p>;
  if (state === "notfound" || !monster) {
    return (
      <div>
        <h1>見つかりませんでした</h1>
        <p className="muted">そのモンスターは、もうこの場所にはいないようです。</p>
        <p>
          <a href="#/">ホームへ戻る</a>
        </p>
      </div>
    );
  }

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${monster.lat},${monster.lng}`;

  return (
    <div>
      <div className="detail-head">
        <MonsterAvatar name={monster.name} imageUrl={monster.image_url} size={110} />
        <div>
          <h1>{monster.name}</h1>
          <p className="muted">
            {monster.place_name}
            <br />
            {monster.place_description}
          </p>
        </div>
      </div>

      <p className="profile">{monster.profile}</p>
      <p className="muted">
        {access === "within" && <>手紙 {letters.length}通 ・ </>}
        <a href={mapsUrl} target="_blank" rel="noreferrer">
          この場所への道順
        </a>
      </p>
      {/* 将来の拡張ポイント: ここにAR表示コンポーネントを追加できます（現在は未実装）。 */}

      {access === "within" ? (
        <>
          <h2 id="read">手紙を読む</h2>
          <LettersList letters={letters} />

          <h2 id="write">手紙を書く</h2>
          <LetterForm monsterId={monster.id} monsterName={monster.name} onPosted={load} />
        </>
      ) : (
        <div>
          <h2>手紙は現地で</h2>
          {access === "checking" && <p className="muted">現在地を確認しています…</p>}
          {access === "far" && (
            <p>
              手紙は、{monster.place_name}の近く（{LETTER_RANGE_METERS}m以内）に行くと、読んだり置いたりできます。
              {dist !== null && (
                <>
                  <br />
                  いまはこの場所から約{formatDistance(dist)}のところにいます。
                </>
              )}
            </p>
          )}
          {access === "blocked" && (
            <p>
              手紙の読み書きには現在地の確認が必要です。ブラウザの位置情報を許可してから、下のボタンで再確認してください。
            </p>
          )}
          {access !== "checking" && (
            <p>
              <button type="button" onClick={checkLocation}>
                現在地を確認する
              </button>
            </p>
          )}
          <p className="note">現在地はこの端末の中だけで使われ、サーバーへ送信・保存されることはありません。</p>
        </div>
      )}
    </div>
  );
}

// ---------- 運営者画面 ----------

type MonsterForm = {
  name: string;
  profile: string;
  image_url: string;
  lat: string;
  lng: string;
  place_name: string;
  place_description: string;
  is_published: boolean;
};

const emptyForm: MonsterForm = {
  name: "",
  profile: "",
  image_url: "",
  lat: "",
  lng: "",
  place_name: "",
  place_description: "",
  is_published: true,
};

function toForm(m: Monster): MonsterForm {
  return {
    name: m.name,
    profile: m.profile,
    image_url: m.image_url || "",
    lat: String(m.lat),
    lng: String(m.lng),
    place_name: m.place_name,
    place_description: m.place_description,
    is_published: m.is_published,
  };
}

function AdminView() {
  const [authState, setAuthState] = useState<"loading" | "login" | "panel">("loading");
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [passcode, setPasscode] = useState("");
  const [loginError, setLoginError] = useState("");
  const [sending, setSending] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<MonsterForm>(emptyForm);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const { res, data } = await api({ action: "adminListMonsters" });
      if (!res.ok) {
        setAuthState("login");
        return;
      }
      setMonsters((data.monsters as Monster[]) || []);
      setLetters((data.letters as Letter[]) || []);
      setAuthState("panel");
    } catch {
      setAuthState("login");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setLoginError("");
    try {
      const { res } = await api({ action: "adminLogin", passcode });
      setSending(false);
      if (res.ok) {
        setPasscode("");
        load();
      } else {
        setLoginError("パスコードが違います。");
      }
    } catch {
      setSending(false);
      setLoginError("通信に失敗しました。");
    }
  };

  const logout = async () => {
    await api({ action: "adminLogout" });
    setAuthState("login");
  };

  const set = (k: keyof MonsterForm, v: string | boolean) =>
    setForm((f) => ({ ...f, [k]: v }));

  const payload = () => ({
    name: form.name.trim(),
    profile: form.profile,
    image_url: form.image_url.trim() || null,
    lat: Number(form.lat),
    lng: Number(form.lng),
    place_name: form.place_name.trim(),
    place_description: form.place_description,
    is_published: form.is_published,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const { res, data } = await api({
      action: "adminUpsertMonster",
      id: editingId || undefined,
      monster: payload(),
    });
    if (!res.ok) {
      setMessage(data.error || "保存できませんでした。");
      return;
    }
    setMessage("保存しました。");
    setEditingId(null);
    setForm(emptyForm);
    load();
  };

  const removeMonster = async (m: Monster) => {
    if (!window.confirm(`「${m.name}」を削除しますか？紐づく手紙も削除されます。`)) return;
    const { res } = await api({ action: "adminDeleteMonster", id: m.id });
    if (res.ok) load();
    else setMessage("削除できませんでした。");
  };

  const toggleLetter = async (l: Letter) => {
    const { res } = await api({
      action: "adminSetLetterStatus",
      letterId: l.id,
      is_published: !l.is_published,
    });
    if (res.ok) load();
  };

  const removeLetter = async (l: Letter) => {
    if (!window.confirm("この手紙を削除しますか？")) return;
    const { res } = await api({ action: "adminDeleteLetter", letterId: l.id });
    if (res.ok) load();
  };

  const monsterName = (id: string) => monsters.find((m) => m.id === id)?.name || "(削除済み)";

  if (authState === "loading") {
    return (
      <div>
        <h1>運営者画面</h1>
        <p className="muted">読み込んでいます…</p>
      </div>
    );
  }

  if (authState === "login") {
    return (
      <div>
        <h1>運営者画面</h1>
        <p className="lead">この画面は運営者専用です。パスコードはサーバー側でのみ照合されます。</p>
        <form onSubmit={login} className="letter-form">
          <label htmlFor="admin-passcode">運営者パスコード</label>
          <input
            id="admin-passcode"
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            autoComplete="current-password"
            required
          />
          <button type="submit" disabled={sending}>
            {sending ? "確認しています…" : "ログイン"}
          </button>
          {loginError && <p className="error-text">{loginError}</p>}
        </form>
      </div>
    );
  }

  return (
    <div>
      <h1>運営者画面</h1>
      <div>
        <div className="row-between">
          <h2>モンスター管理</h2>
          <button type="button" className="subtle-button" onClick={logout}>
            ログアウト
          </button>
        </div>

        <ul className="simple-list">
          {monsters.map((m) => (
            <li key={m.id} className="admin-row">
              <span>
                {m.name}（{m.place_name}）{m.is_published ? "" : " ・非公開"}
              </span>
              <span className="row-gap">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setEditingId(m.id);
                    setForm(toForm(m));
                  }}
                >
                  編集
                </button>
                <button type="button" className="text-button danger" onClick={() => removeMonster(m)}>
                  削除
                </button>
              </span>
            </li>
          ))}
        </ul>

        <h3>{editingId ? "モンスターを編集" : "モンスターを新規登録"}</h3>
        <form onSubmit={save} className="letter-form">
          <label>名前<input value={form.name} onChange={(e) => set("name", e.target.value)} required /></label>
          <label>プロフィール<textarea value={form.profile} onChange={(e) => set("profile", e.target.value)} rows={3} /></label>
          <label>画像URL（任意）<input value={form.image_url} onChange={(e) => set("image_url", e.target.value)} placeholder="https://…" /></label>
          <label>出現場所の名前<input value={form.place_name} onChange={(e) => set("place_name", e.target.value)} required /></label>
          <label>出現場所の説明<textarea value={form.place_description} onChange={(e) => set("place_description", e.target.value)} rows={2} /></label>
          <div className="row-gap">
            <label>緯度<input value={form.lat} onChange={(e) => set("lat", e.target.value)} inputMode="decimal" required placeholder="37.54018" /></label>
            <label>経度<input value={form.lng} onChange={(e) => set("lng", e.target.value)} inputMode="decimal" required placeholder="138.904722" /></label>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={form.is_published} onChange={(e) => set("is_published", e.target.checked)} />
            公開する
          </label>
          <div className="row-gap">
            <button type="submit">{editingId ? "更新する" : "登録する"}</button>
            {editingId && (
              <button
                type="button"
                className="subtle-button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm);
                }}
              >
                編集をやめる
              </button>
            )}
          </div>
          {message && <p role="status">{message}</p>}
        </form>

        <h2>手紙の管理</h2>
        <ul className="letters-list">
          {letters.map((l) => (
            <li key={l.id} className="letter-card">
              <p className="letter-body">{l.body}</p>
              <p className="muted">
                {monsterName(l.monster_id)} ・ {new Date(l.created_at).toLocaleDateString("ja-JP")}
                {l.is_published ? "" : " ・非表示"}
                {l.reported_count > 0 ? ` ・通報 ${l.reported_count}件` : ""}
              </p>
              <div className="row-gap">
                <button type="button" className="text-button" onClick={() => toggleLetter(l)}>
                  {l.is_published ? "非表示にする" : "表示に戻す"}
                </button>
                <button type="button" className="text-button danger" onClick={() => removeLetter(l)}>
                  削除する
                </button>
              </div>
            </li>
          ))}
        </ul>
        {letters.length === 0 && <p className="muted">手紙はまだありません。</p>}
      </div>
    </div>
  );
}

// ---------- サンカク（サイトへの要望・感想） ----------

// GoogleフォームのURL。フォーム作成後にここへ貼ります（空の間は「準備中」表示）。
const SANKAKU_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSe91wvOB8NRaPtk4hu3vv20tgBMWbW9klAby0yMhTjFCO1W1g/viewform";

function SankakuAvatar({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="サンカク">
      <path d="M50 12 L90 84 L10 84 Z" fill="#f0dfba" stroke="#b08d3e" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="42" cy="62" r="3.5" fill="#4a4a44" />
      <circle cx="58" cy="62" r="3.5" fill="#4a4a44" />
      <path d="M44 72 Q50 76 56 72" stroke="#4a4a44" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function SankakuView() {
  return (
    <div className="sankaku-page">
      <div className="detail-head">
        <SankakuAvatar size={110} />
        <div>
          <h1>サンカク</h1>
          <p className="muted">サイトの案内役</p>
        </div>
      </div>

      <p className="profile">
        ぼくはサンカク。「参画」のサンカクです。
        モンスターたちと違って、場所にはいません。その代わり、このサイトへの要望や感想を、どこからでも受け取っています。
        「こんなモンスターがいたら」「この場所にも置いてほしい」「ここが分かりにくかった」——そういう声を聞かせてください。
      </p>

      <h2>要望・感想を送る</h2>
      {SANKAKU_FORM_URL ? (
        <>
          <p>
            下のボタンからフォーム（Googleフォーム）が開きます。名前やメールアドレスを書く必要はありません。
          </p>
          <p>
            <a href={SANKAKU_FORM_URL} target="_blank" rel="noreferrer">
              <button type="button">フォームを開く</button>
            </a>
          </p>
        </>
      ) : (
        <p className="muted">フォームは準備中です。もう少しお待ちください。</p>
      )}
      <p className="note">
        いただいた声は運営者が読みます。個別の返信はできませんが、今後の改善に使わせていただきます。
        特定のモンスターへの手紙は、各モンスターのページから置いてください。
      </p>
      <p>
        <a href="#/">ホームへ戻る</a>
      </p>
    </div>
  );
}

// ---------- ルート ----------

export default function Page() {
  const [route, setRoute] = useState<Route>({ view: "home" });

  useEffect(() => {
    setRoute(parseHash());
    const onChange = () => {
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  switch (route.view) {
    case "explore":
      return <ExploreView />;
    case "monster":
      return <MonsterDetailView key={route.id} id={route.id} />;
    case "sankaku":
      return <SankakuView />;
    case "admin":
      return <AdminView />;
    default:
      return <HomeView />;
  }
}
