import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "街のモンスター",
  description:
    "街の片隅にひっそり棲むモンスターたちに、匿名で短い手紙を残したり、誰かの手紙を読んだりできる場所です。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <header className="site-header">
          <a href="#/" className="site-title">
            街のモンスター
          </a>
          <nav>
            <a href="#/explore">探す</a>
            <a href="#/admin">運営者</a>
          </nav>
        </header>
        <main className="container">{children}</main>
        <footer className="site-footer">
          <p>
            ここは、街の特定の場所に小さな言葉が静かに積もっていく場所です。
            フォローも、いいねも、ランキングもありません。
          </p>
        </footer>
      </body>
    </html>
  );
}
