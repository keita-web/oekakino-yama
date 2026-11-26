
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// =========================================
// 設定
// =========================================

const SUPABASE_URL = Deno.env.get("MY_SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SERVICE_ROLE_KEY");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-player-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

// =========================================
// トークン生成・ハッシュ化
// =========================================

function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const hash = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// =========================================
// 入力チェック
// =========================================

function validName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.trim().length >= 1 &&
    name.trim().length <= 30
  );
}

function validRoomCode(code: unknown): code is string {
  return (
    typeof code === "string" &&
    /^[0-9]{6}$/.test(code)
  );
}

// =========================================
// メイン処理
// =========================================

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error("Supabase environment variables are missing.");
    return response({ error: "SERVER_CONFIGURATION_ERROR" }, 500);
  }

  try {
    const url = new URL(req.url);
    const action = url.pathname.split("/").filter(Boolean).pop();

    const body = await req.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ error: "INVALID_REQUEST_BODY" }, 400);
    }

    const supabase = createClient(
      SUPABASE_URL,
      SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // =====================================
    // 部屋作成
    // =====================================

    if (action === "create-room") {
      const { display_name } = body;

      if (!validName(display_name)) {
        return response({ error: "INVALID_DISPLAY_NAME" }, 400);
      }

      const playerToken = generateToken();
      const tokenHash = await hashToken(playerToken);

      const { data, error } = await supabase.rpc(
        "create_game_room",
        {
          p_display_name: display_name.trim(),
          p_token_hash: tokenHash,
        },
      );

      if (error) {
        console.error("Room creation failed:", error.message);
        return response({ error: "ROOM_CREATION_FAILED" }, 500);
      }

      return response({
        success: true,
        room: data,
        player_token: playerToken,
      });
    }

    // =====================================
    // 部屋参加
    // =====================================

    if (action === "join-room") {
      const { room_code, display_name } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      if (!validName(display_name)) {
        return response({ error: "INVALID_DISPLAY_NAME" }, 400);
      }

      const playerToken = generateToken();
      const tokenHash = await hashToken(playerToken);

      const { data, error } = await supabase.rpc(
        "join_game_room",
        {
          p_room_code: room_code,
          p_display_name: display_name.trim(),
          p_token_hash: tokenHash,
        },
      );

      if (error) {
        const message = error.message ?? "";

        if (message.includes("ROOM_NOT_FOUND")) {
          return response({ error: "ROOM_NOT_FOUND" }, 404);
        }

        if (message.includes("ROOM_ALREADY_STARTED")) {
          return response({ error: "ROOM_ALREADY_STARTED" }, 409);
        }

        if (message.includes("INVALID_DISPLAY_NAME")) {
          return response({ error: "INVALID_DISPLAY_NAME" }, 400);
        }

        console.error("Room joining failed:", message);
        return response({ error: "ROOM_JOIN_FAILED" }, 500);
      }

      return response({
        success: true,
        room: data,
        player_token: playerToken,
      });
    }

    // =====================================
    // 以下はプレイヤートークンによる認証が必要
    // =====================================

    const playerToken = req.headers.get("x-player-token");

    if (
      !playerToken ||
      !/^[0-9a-f]{64}$/i.test(playerToken)
    ) {
      return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
    }

    const tokenHash = await hashToken(playerToken);

    // =====================================
    // 部屋情報・プレイヤー一覧取得
    // =====================================

    if (action === "get-room") {
      const { room_code } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      const { data, error } = await supabase.rpc(
        "get_room_state",
        {
          p_room_code: room_code,
          p_token_hash: tokenHash,
        },
      );

      if (error) {
        const message = error.message ?? "";

        if (message.includes("ROOM_NOT_FOUND")) {
          return response({ error: "ROOM_NOT_FOUND" }, 404);
        }

        if (message.includes("INVALID_PLAYER_TOKEN")) {
          return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        }

        console.error("Room state retrieval failed:", message);
        return response({ error: "ROOM_STATE_FAILED" }, 500);
      }

      return response({
        success: true,
        room_state: data,
      });
    }

    // =====================================
    // プレイヤー名変更
    // =====================================

    if (action === "rename-player") {
      const { room_code, display_name } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      if (!validName(display_name)) {
        return response({ error: "INVALID_DISPLAY_NAME" }, 400);
      }

      const { data, error } = await supabase.rpc(
        "rename_game_player",
        {
          p_room_code: room_code,
          p_token_hash: tokenHash,
          p_display_name: display_name.trim(),
        },
      );

      if (error) {
        const message = error.message ?? "";

        if (message.includes("ROOM_NOT_FOUND")) {
          return response({ error: "ROOM_NOT_FOUND" }, 404);
        }

        if (message.includes("INVALID_PLAYER_TOKEN")) {
          return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        }

        if (message.includes("INVALID_DISPLAY_NAME")) {
          return response({ error: "INVALID_DISPLAY_NAME" }, 400);
        }

        console.error("Player rename failed:", message);
        return response({ error: "PLAYER_RENAME_FAILED" }, 500);
      }

      return response({
        success: true,
        result: data,
      });
    }

    // =====================================
    // ハートビート・在席状態更新
    // =====================================

    if (action === "heartbeat") {
      const { room_code } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      const { data, error } = await supabase.rpc(
        "heartbeat_game_player",
        {
          p_room_code: room_code,
          p_token_hash: tokenHash,
        },
      );

      if (error) {
        const message = error.message ?? "";

        if (message.includes("INVALID_ROOM_OR_PLAYER")) {
          return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        }

        console.error("Heartbeat failed:", message);
        return response({ error: "HEARTBEAT_FAILED" }, 500);
      }

      return response({
        success: true,
        result: data,
      });
    }

    // =====================================
    // 部屋退出
    // =====================================

    if (action === "leave-room") {
      const { room_code } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      const { data, error } = await supabase.rpc(
        "leave_game_room",
        {
          p_room_code: room_code,
          p_token_hash: tokenHash,
        },
      );

      if (error) {
        const message = error.message ?? "";

        if (message.includes("ROOM_NOT_FOUND")) {
          return response({ error: "ROOM_NOT_FOUND" }, 404);
        }

        if (message.includes("INVALID_PLAYER_TOKEN")) {
          return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        }

        console.error("Room leaving failed:", message);
        return response({ error: "ROOM_LEAVE_FAILED" }, 500);
      }

      return response({
        success: true,
        result: data,
      });
    }


    // =====================================
    // ゲーム開始（ホストのみ・サーバー側でカードを配布）
    // =====================================

    if (action === "start-game") {
      const { room_code, mode } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }
      if (!["solo_poker", "hand_poker", "table_poker", "codenames"].includes(mode)) {
        return response({ error: "INVALID_GAME_MODE" }, 400);
      }

      const { data, error } = await supabase.rpc("start_game", {
        p_room_code: room_code,
        p_token_hash: tokenHash,
        p_mode: mode,
      });

      if (error) {
        const message = error.message ?? "";
        const known: Record<string, [string, number]> = {
          ROOM_NOT_FOUND: ["ROOM_NOT_FOUND", 404],
          INVALID_PLAYER_TOKEN: ["INVALID_PLAYER_TOKEN", 401],
          HOST_ONLY: ["HOST_ONLY", 403],
          GAME_ALREADY_STARTED: ["GAME_ALREADY_STARTED", 409],
          NOT_ENOUGH_PLAYERS: ["NOT_ENOUGH_PLAYERS", 409],
          SOLO_REQUIRES_ONE_PLAYER: ["SOLO_REQUIRES_ONE_PLAYER", 409],
          NOT_ENOUGH_CARDS: ["NOT_ENOUGH_CARDS", 409],
          INVALID_GAME_MODE: ["INVALID_GAME_MODE", 400],
        };
        for (const key of Object.keys(known)) {
          if (message.includes(key)) {
            const [code, status] = known[key];
            return response({ error: code }, status);
          }
        }
        console.error("Game start failed:", message);
        return response({ error: "GAME_START_FAILED" }, 500);
      }

      return response({ success: true, result: data });
    }

    // =====================================
    // 次ラウンドへ（モード別にカードを引き継ぐ）
    // =====================================

    if (action === "continue-round") {
      const { room_code } = body;
      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }
      const { data, error } = await supabase.rpc("continue_game_round", {
        p_room_code: room_code,
        p_token_hash: tokenHash,
      });
      if (error) {
        const message = error.message ?? "";
        const known: Record<string, [string, number]> = {
          ROOM_NOT_FOUND: ["ROOM_NOT_FOUND", 404],
          INVALID_PLAYER_TOKEN: ["INVALID_PLAYER_TOKEN", 401],
          HOST_ONLY: ["HOST_ONLY", 403],
          GAME_NOT_STARTED: ["GAME_NOT_STARTED", 409],
          ROUND_NOT_ENDED: ["ROUND_NOT_ENDED", 409],
          NOT_ENOUGH_PLAYERS: ["NOT_ENOUGH_PLAYERS", 409],
          SOLO_REQUIRES_ONE_PLAYER: ["SOLO_REQUIRES_ONE_PLAYER", 409],
          NOT_ENOUGH_CARDS: ["NOT_ENOUGH_CARDS", 409],
        };
        for (const key of Object.keys(known)) {
          if (message.includes(key)) {
            const [code, status] = known[key];
            return response({ error: code }, status);
          }
        }
        console.error("Continue round failed:", message);
        return response({ error: "CONTINUE_ROUND_FAILED" }, 500);
      }
      return response({ success: true, result: data });
    }

    // =====================================
    // ゲーム全体のリセット（勝利数も0に戻す）
    // =====================================

    if (action === "reset-game") {
      const { room_code } = body;
      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }
      const { data, error } = await supabase.rpc("reset_game_rounds", {
        p_room_code: room_code,
        p_token_hash: tokenHash,
      });
      if (error) {
        const message = error.message ?? "";
        if (message.includes("HOST_ONLY")) return response({ error: "HOST_ONLY" }, 403);
        if (message.includes("INVALID_PLAYER_TOKEN")) return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        if (message.includes("ROOM_NOT_FOUND")) return response({ error: "ROOM_NOT_FOUND" }, 404);
        console.error("Game reset failed:", message);
        return response({ error: "GAME_RESET_FAILED" }, 500);
      }
      return response({ success: true, result: data });
    }

    // =====================================
    // ゲーム内操作（交換・役提出・コードネーム手番・勝者選択）
    // =====================================

    if (action === "game-action") {
      const { room_code, game_action, payload = {} } = body;
      if (!validRoomCode(room_code)) return response({ error: "INVALID_ROOM_CODE" }, 400);
      const allowed = ["exchange", "no_exchange", "submit_role", "reveal_roles", "choose_winner", "set_clue", "guess", "pass"];
      if (!allowed.includes(game_action)) return response({ error: "UNKNOWN_GAME_ACTION" }, 400);
      const { data, error } = await supabase.rpc("game_action", {
        p_room_code: room_code,
        p_token_hash: tokenHash,
        p_action: game_action,
        p_payload: payload,
      });
      if (error) {
        const message = error.message ?? "";
        const known: Record<string, [string, number]> = {
          ROOM_NOT_FOUND: ["ROOM_NOT_FOUND", 404], INVALID_PLAYER_TOKEN: ["INVALID_PLAYER_TOKEN", 401],
          HOST_ONLY: ["HOST_ONLY", 403], GAME_NOT_STARTED: ["GAME_NOT_STARTED", 409],
          ROUND_ALREADY_ENDED: ["ROUND_ALREADY_ENDED", 409], INVALID_GAME_PHASE: ["INVALID_GAME_PHASE", 409],
          ALREADY_CONFIRMED: ["ALREADY_CONFIRMED", 409], SELECT_EXACTLY_ONE_CARD: ["SELECT_EXACTLY_ONE_CARD", 400],
          NOT_ENOUGH_CARDS: ["NOT_ENOUGH_CARDS", 409], CARD_NOT_IN_HAND: ["CARD_NOT_IN_HAND", 400],
          ROLE_ALREADY_SUBMITTED: ["ROLE_ALREADY_SUBMITTED", 409], INVALID_ROLE_NAME: ["INVALID_ROLE_NAME", 400],
          SELECT_ONE_TO_FIVE_CARDS: ["SELECT_ONE_TO_FIVE_CARDS", 400], DUPLICATE_CARD: ["DUPLICATE_CARD", 400],
          CARD_NOT_AVAILABLE: ["CARD_NOT_AVAILABLE", 400], INVALID_WINNER: ["INVALID_WINNER", 400],
          NOT_YOUR_TURN: ["NOT_YOUR_TURN", 403], INVALID_CLUE: ["INVALID_CLUE", 400],
          INVALID_CLUE_NUMBER: ["INVALID_CLUE_NUMBER", 400], INVALID_BOARD_INDEX: ["INVALID_BOARD_INDEX", 400],
          CARD_ALREADY_REVEALED: ["CARD_ALREADY_REVEALED", 409], UNKNOWN_GAME_ACTION: ["UNKNOWN_GAME_ACTION", 400],
        };
        for (const key of Object.keys(known)) {
          if (message.includes(key)) { const [code, status] = known[key]; return response({ error: code }, status); }
        }
        console.error("Game action failed:", message);
        return response({ error: "GAME_ACTION_FAILED" }, 500);
      }
      return response({ success: true, result: data });
    }

    // =====================================
    // ゲーム状態取得（各プレイヤーに必要な情報だけ返す）
    // =====================================

    if (action === "get-game-state") {
      const { room_code } = body;

      if (!validRoomCode(room_code)) {
        return response({ error: "INVALID_ROOM_CODE" }, 400);
      }

      const { data, error } = await supabase.rpc("get_game_state", {
        p_room_code: room_code,
        p_token_hash: tokenHash,
      });

      if (error) {
        const message = error.message ?? "";
        if (message.includes("ROOM_NOT_FOUND")) {
          return response({ error: "ROOM_NOT_FOUND" }, 404);
        }
        if (message.includes("INVALID_PLAYER_TOKEN")) {
          return response({ error: "INVALID_PLAYER_TOKEN" }, 401);
        }
        if (message.includes("GAME_NOT_STARTED")) {
          return response({ error: "GAME_NOT_STARTED" }, 409);
        }
        console.error("Game state retrieval failed:", message);
        return response({ error: "GAME_STATE_FAILED" }, 500);
      }

      return response({ success: true, game_state: data });
    }

    return response({ error: "UNKNOWN_ACTION" }, 404);

  } catch (error) {
    console.error("Unexpected error:", error);
    return response({ error: "INTERNAL_SERVER_ERROR" }, 500);
  }
});
