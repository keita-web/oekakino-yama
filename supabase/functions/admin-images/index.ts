import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-token",
  "Access-Control-Allow-Methods": "POST, PUT, PATCH, DELETE, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const validColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
const validName = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 30;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const expected = Deno.env.get("ADMIN_TOKEN");
  const supplied = req.headers.get("x-admin-token");
  if (!expected || !supplied || supplied !== expected) return json({ error: "管理者キーが正しくありません。" }, 403);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "サーバー設定が不足しています。" }, 500);
  const supabase = createClient(url, serviceKey);

  try {
    if (req.method === "POST") {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.type.startsWith("image/")) return json({ error: "画像ファイルを選択してください。" }, 400);
      if (file.size > 15 * 1024 * 1024) return json({ error: "1枚あたり15MB以下の画像を選択してください。" }, 400);
      const ext = (file.name.split(".").pop() || "img").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "img";
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("deck-images").upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) return json({ error: uploadError.message }, 400);
      const { error: insertError } = await supabase.from("cards").insert({ name: file.name, storage_path: path });
      if (insertError) {
        await supabase.storage.from("deck-images").remove([path]);
        return json({ error: insertError.message }, 400);
      }
      return json({ ok: true });
    }

    if (req.method === "PUT") {
      const body = await req.json();
      if (body.kind === "card_order") {
        if (typeof body.group_code !== "string" || !Array.isArray(body.ordered_ids) ||
            body.ordered_ids.length > 1000 ||
            !body.ordered_ids.every((id: unknown) => typeof id === "string") ||
            new Set(body.ordered_ids).size !== body.ordered_ids.length) {
          return json({ error: "並び順の情報が不正です。" }, 400);
        }
        for (let i = 0; i < body.ordered_ids.length; i++) {
          const { error } = await supabase.from("cards")
            .update({ sort_order: i + 1 })
            .eq("id", body.ordered_ids[i])
            .eq("group_code", body.group_code);
          if (error) return json({ error: error.message }, 400);
        }
        return json({ ok: true });
      }
      if (body.kind === "card") {
        if (typeof body.id !== "string" || typeof body.group_code !== "string") return json({ error: "カード情報が不正です。" }, 400);
        const { data: current, error: currentError } = await supabase.from("cards")
          .select("group_code").eq("id", body.id).single();
        if (currentError || !current) return json({ error: "カードが見つかりません。" }, 404);

        if (body.display_name !== undefined &&
            body.display_name !== null &&
            (typeof body.display_name !== "string" || body.display_name.trim().length > 80)) {
          return json({ error: "表示名は80文字以内で入力してください。" }, 400);
        }

        const values: Record<string, unknown> = {
          group_code: body.group_code,
          attribute_id: body.attribute_id || null,
          genre_id: body.genre_id || null,
        };
        if (body.display_name !== undefined) {
          values.display_name = typeof body.display_name === "string"
            ? body.display_name.trim() || null
            : null;
        }
        if (current.group_code !== body.group_code) {
          const { data: lastCards, error: orderError } = await supabase.from("cards")
            .select("sort_order").eq("group_code", body.group_code)
            .order("sort_order", { ascending: false }).limit(1);
          if (orderError) return json({ error: orderError.message }, 400);
          values.sort_order = (lastCards?.[0]?.sort_order ?? 0) + 1;
        }
        const { error } = await supabase.from("cards").update(values).eq("id", body.id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      if (body.kind === "group") {
        if (typeof body.id !== "string" || !validColor(body.color)) return json({ error: "グループ情報が不正です。" }, 400);
        const { error } = await supabase.from("card_groups").update({ color: body.color }).eq("id", body.id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      if (body.kind === "attribute" || body.kind === "genre") {
        if (!validName(body.name) || !validColor(body.color)) return json({ error: "名称または色が不正です。" }, 400);
        const table = body.kind === "attribute" ? "card_attributes" : "card_genres";
        const values = { name: body.name.trim(), color: body.color };
        const query = typeof body.id === "string"
          ? await supabase.from(table).update(values).eq("id", body.id)
          : await supabase.from(table).insert(values);
        if (query.error) return json({ error: query.error.message }, 400);
        return json({ ok: true });
      }
      return json({ error: "更新対象が不正です。" }, 400);
    }

    if (req.method === "PATCH") {
      const body = await req.json();
      const { kind, id } = body;
      if (kind === "restore_card") {
        if (typeof id !== "string") return json({ error: "復元対象が不正です。" }, 400);
        const { data, error } = await supabase.from("cards").update({ deleted_at: null }).eq("id", id).select("id").maybeSingle();
        if (error) return json({ error: "削除を元に戻せませんでした。" }, 400);
        if (!data) return json({ error: "画像が見つかりません。" }, 404);
        return json({ ok: true, restored_id: id });
      }
      if (kind === "deck") {
        if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 40) return json({ error: "デッキ名は1〜40文字で入力してください。" }, 400);
        const values = { name: body.name.trim(), updated_at: new Date().toISOString() };
        const query = typeof id === "string"
          ? await supabase.from("card_decks").update(values).eq("id", id).select("id").maybeSingle()
          : await supabase.from("card_decks").insert(values).select("id").single();
        if (query.error || !query.data) return json({ error: "デッキを保存できません。同じ名前が登録済みか、対象が存在しない可能性があります。" }, 400);
        return json({ ok: true, id: query.data.id });
      }
      if (kind === "card") {
        if (typeof id !== "string") return json({ error: "カードを指定してください。" }, 400);
        const fields: Record<string, string | null> = {};
        if ("display_name" in body) {
          if (body.display_name !== null && (typeof body.display_name !== "string" || body.display_name.trim().length > 40)) return json({ error: "画像の名前は40文字以内で入力してください。" }, 400);
          fields.display_name = typeof body.display_name === "string" ? body.display_name.trim() || null : null;
        }
        for (const key of ["group_id", "attribute_id", "genre_id"]) {
          if (!(key in body) || (body[key] !== null && typeof body[key] !== "string")) return json({ error: "分類の指定が不正です。" }, 400);
          fields[key] = body[key];
        }
        if ("race_ids" in body) {
          if (!Array.isArray(body.race_ids) || body.race_ids.length > 5 || body.race_ids.some((value: unknown) => typeof value !== "string") || new Set(body.race_ids).size !== body.race_ids.length) return json({ error: "種族は重複なしで最大5種類まで設定できます。" }, 400);
        }
        if ("deck_ids" in body) {
          if (!Array.isArray(body.deck_ids) || body.deck_ids.length > 100 || body.deck_ids.some((value: unknown) => typeof value !== "string") || new Set(body.deck_ids).size !== body.deck_ids.length) return json({ error: "デッキの割り当て情報が不正です。" }, 400);
        }
        if ("deck_quantities" in body) {
          if (!body.deck_quantities || typeof body.deck_quantities !== "object" || Array.isArray(body.deck_quantities)) return json({ error: "デッキの枚数設定が不正です。" }, 400);
          const entries = Object.entries(body.deck_quantities);
          if (entries.length > 100 || entries.some(([deckId, quantity]) => typeof deckId !== "string" || !Number.isInteger(quantity) || Number(quantity) < 1 || Number(quantity) > 99)) return json({ error: "デッキごとの登録枚数は1〜99枚で指定してください。" }, 400);
          if ("deck_ids" in body && (entries.length !== body.deck_ids.length || entries.some(([deckId]) => !body.deck_ids.includes(deckId)))) return json({ error: "デッキの割り当てと枚数設定が一致しません。" }, 400);
        }
        const { data, error } = await supabase.from("cards").update(fields).eq("id", id).select("id").single();
        if (error || !data) return json({ error: "分類を保存できません。対象カードと分類を確認してください。" }, 400);
        if ("race_ids" in body) {
          const { error: deleteError } = await supabase.from("card_race_assignments").delete().eq("card_id", id);
          if (deleteError) return json({ error: "種族設定を更新できませんでした。" }, 400);
          if (body.race_ids.length) {
            const { error: insertError } = await supabase.from("card_race_assignments").insert(body.race_ids.map((race_id: string) => ({ card_id: id, race_id })));
            if (insertError) return json({ error: "種族設定を保存できません。種族一覧を確認してください。" }, 400);
          }
        }
        if ("deck_ids" in body || "deck_quantities" in body) {
          const { error: deleteError } = await supabase.from("card_deck_assignments").delete().eq("card_id", id);
          if (deleteError) return json({ error: "デッキ割り当てを更新できませんでした。" }, 400);
          const deckIds: string[] = Array.isArray(body.deck_ids) ? body.deck_ids : Object.keys(body.deck_quantities || {});
          if (deckIds.length) {
            const rows = deckIds.map((deck_id: string) => ({ card_id: id, deck_id, quantity: Number(body.deck_quantities?.[deck_id] ?? 1) }));
            const { error: insertError } = await supabase.from("card_deck_assignments").insert(rows);
            if (insertError) return json({ error: "デッキ割り当てを保存できません。デッキ一覧と枚数設定を確認してください。" }, 400);
          }
        }
        return json({ ok: true });
      }
      const tables: Record<string, string> = { group: "card_groups", attribute: "card_attributes", genre: "card_genres", race: "card_races" };
      if (typeof kind !== "string" || !Object.hasOwn(tables, kind)) return json({ error: "分類の種類が不正です。" }, 400);
      if (typeof body.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.color)) return json({ error: "カラーを指定してください。" }, 400);
      const values: Record<string, string | number> = { color: body.color };
      if (kind !== "group") {
        if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 40) return json({ error: "名前は1〜40文字で入力してください。" }, 400);
        values.name = body.name.trim();
        if (kind === "race") {
          const order = body.sort_order ?? 0;
          if (!Number.isInteger(order) || order < 0 || order > 9999) return json({ error: "種族の表示順は0〜9999で指定してください。" }, 400);
          values.sort_order = order;
        }
      } else if (typeof id !== "string") return json({ error: "グループを指定してください。" }, 400);
      if (id !== undefined && typeof id !== "string") return json({ error: "分類の指定が不正です。" }, 400);
      const query = id ? supabase.from(tables[kind]).update(values).eq("id", id) : supabase.from(tables[kind]).insert(values);
      const { error } = await query.select("id").single();
      if (error) return json({ error: "保存できません。同じ名前が登録済みか、対象が存在しない可能性があります。" }, 400);
      return json({ ok: true });
    }

    if (req.method === "DELETE") {
      const body = await req.json();
      if (body.kind === "deck") {
        if (typeof body.id !== "string") return json({ error: "削除対象のデッキを指定してください。" }, 400);
        const { error } = await supabase.from("card_decks").delete().eq("id", body.id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      if (body.kind === "attribute" || body.kind === "genre" || body.kind === "race") {
        if (typeof body.id !== "string") return json({ error: "削除対象が不正です。" }, 400);
        const table = body.kind === "attribute" ? "card_attributes" : body.kind === "genre" ? "card_genres" : "card_races";
        const { error } = await supabase.from(table).delete().eq("id", body.id);
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }
      const { id } = body;
      if (typeof id !== "string") return json({ error: "削除対象が不正です。" }, 400);
      // One database mutation determines success. Keep the image for active game
      // snapshots and allow an immediate undo instead of partial Storage failures.
      const { data, error } = await supabase.from("cards").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("id").maybeSingle();
      if (error) return json({ error: "削除できませんでした。もう一度お試しください。" }, 400);
      if (!data) return json({ error: "画像が見つかりません。" }, 404);
      return json({ ok: true, deleted_id: id });
    }
    return json({ error: "この操作には対応していません。" }, 405);
  } catch (_error) {
    return json({ error: "サーバーでエラーが発生しました。" }, 500);
  }
});
