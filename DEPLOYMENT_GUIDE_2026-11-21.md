# 2026-11-21作業版の反映手順

このZIPはコード作業版です。ZIPを解凍しただけでは本番サービスへ反映されません。

## 1. バックアップ

- Supabaseデータベースをバックアップ。
- 現在公開中の静的ファイルとEdge Functionを保存。
- 既存カード・部屋・対戦履歴を削除しないこと。

## 2. SQLマイグレーション

次の順番で適用します。

1. `supabase/migrations/202611210001_duel_second_ability.sql`
2. `supabase/migrations/202611210002_duel_pool_second_ability.sql`
3. `supabase/migrations/202611210003_card_races_and_taxonomy_delete.sql`

## 3. Edge Function

次を再デプロイします。

- `supabase/functions/duel-api`
- `supabase/functions/admin-images`

## 4. 静的ファイル

プロジェクトの既存配信方式に従い、更新したHTML / CSS / JSを配置します。少なくとも次のファイルに変更があります。

- `index.html`, `app.js`, `duel-ui.js`, `deck-tools.js`
- `admin.html`, `admin.js`, `duel-admin.js`

## 5. 動作確認

- ホストが基本上限3〜7を選べること。
- 祝詞の上限加算がプレイヤーごとに独立すること。
- 2枠目の固有能力がカード面・詳細画面・対戦処理へ反映されること。
- 種族の追加、順序、最大5種、削除時の割り当て解除。
- 属性・ジャンル削除時にカードの分類参照が解除されること。
- 挑発、回避、毒、バリア、逆流、最終兵器の境界条件。

複数能力の五十音順処理と、重複した最終兵器の独立カウントは未完了のため、本番対戦での最終確認前に追加対応が必要です。
