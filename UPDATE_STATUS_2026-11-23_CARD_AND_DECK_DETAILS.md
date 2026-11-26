# 2026-11-23 カード詳細・デッキ詳細の閲覧機能

## 追加内容
- 一般利用画面の共有デッキ内の各カードに「カード詳細」ボタンを追加。
- 一般利用画面の共有デッキ欄に登録デッキごとの「デッキ詳細」ボタンを追加。
- 管理者画面の「デッキの作成・管理」に、各デッキの「デッキ詳細」ボタンを追加。
- デッキ詳細ではカード画像・名前・割り当て枚数を表示し、各カードの「カード詳細」からカード情報を確認可能。
- デッキ合計枚数はカードごとの quantity を合算して表示。
- 閲覧のみの機能で、Supabaseのデータや既存の対戦処理は変更しない。

## 変更ファイル
- `index.html`
- `admin.html`
- `app.js`
- `admin.js`
- `deck-view.js`（新規）
- `style.css`
- `tests/deck-ui.test.mjs`

## データ取得
一般利用画面では、既存の公開読み取り権限を使って `card_decks` と `card_deck_assignments` を読み込む。カード詳細用の種族名は `card_races` から取得する。

## 確認状況
- `node --check` による `app.js`、`admin.js`、`deck-view.js`、テストファイルの構文確認：成功。
- `npm test`：実行環境の `node_modules` が不完全で、`@electric-sql/pglite` が欠落しているため開始できず。利用者PCで `npm.cmd ci` 後に再実行が必要。
- Supabase側のスキーマ・Edge Function変更は不要。
