# Transparent Browser

`Transparent-Proxy` の再開発版。Puppeteer ベースの旧 GODMODE プロキシを廃止し、
**タブ付きブラウザ風 UI** + 業界標準の **Ultraviolet** プロキシエンジンへ刷新した。

DaydreamX のような「ブラウザそのもの」の操作感を目指している。

## アーキテクチャ

| レイヤ | 採用技術 |
| --- | --- |
| プロキシエンジン | [Ultraviolet](https://github.com/titaniumnetwork-dev/Ultraviolet)（Service Worker で URL を書き換え） |
| トランスポート | [bare-mux](https://github.com/MercuryWorkshop/bare-mux) + [epoxy](https://github.com/MercuryWorkshop/epoxy-tls)（Wisp/WebSocket） |
| Wisp サーバ | [@mercuryworkshop/wisp-js](https://github.com/MercuryWorkshop/wisp-server-js) |
| バックエンド | Node.js + Express（静的配信 + Wisp の WS アップグレード） |
| フロントエンド | バニラ JS（タブ管理 / アドレスバー / 履歴 / ブックマーク / ショートカット） |

```
ブラウザ
 ├─ index.html (ブラウザ UI: タブ / アドレスバー / iframe)
 ├─ Service Worker (sw.js → Ultraviolet)
 └─ bare-mux → epoxy ──(Wisp over WSS)──▶ Express + wisp-js ──▶ 目的サイト
```

## セットアップ

```bash
npm install
npm start            # http://localhost:8080
```

`PORT` / `HOST` 環境変数で待ち受けを変更可能。

## 実装済みの機能

- ✅ Chrome 風のダーク UI（タブストリップ・ツールバー・アドレスバー・進捗バー）
- ✅ 複数タブ（追加 / 切替 / 閉じる、`Ctrl+T` / `Ctrl+W`）
- ✅ アドレスバー（URL かどうかを判定し、それ以外は Google 検索へ）
- ✅ 戻る / 進む / 再読み込み / ホーム（タブごとの履歴管理、`Alt+←/→`）
- ✅ ブックマーク（localStorage 永続化）
- ✅ ニュータブのショートカット（Google / YouTube / Wikipedia ほか）
- ✅ Ultraviolet エンジンの組み込みと Service Worker 登録
- ✅ Express による静的配信と Wisp サーバの WebSocket アップグレード処理

## 既知の課題（次の作業）

サンドボックスの公開 URL 経由だと、ブラウザ内 epoxy から Wisp(WSS) への接続が確立されず、
Ultraviolet のフェッチが 500 を返す事象を確認している（Node から localhost / 公開 URL への
直接 WS 接続は成功するため、ブラウザ実行コンテキスト固有の問題と推定）。

調査・対応の候補:

1. **Service Worker と page で bare-mux のバージョンが食い違う**（UV 同梱 2.1.6 と page の 2.1.9）。
   UV を再ビルドして bare-mux を揃える、もしくは UV 同梱版に合わせる。
2. **bare HTTP トランスポートをフォールバックに追加**（`bare-server-node` + `bare-as-module3`）。
   WebSocket アップグレードを必要としないため、WS が通らない環境でも動作する見込み。
3. wisp-js の `wisp_version`（既定 v2 / 実接続 v1）の整合を確認する。

ローカル（`localhost`）環境では Wisp 接続まで成立することを確認済み。
本番デプロイ（HTTPS + WS が確実に通る環境）での再検証を推奨。

## ライセンス

元リポジトリのライセンスを継承。
