import type { Server } from "http";
import type WebSocket from "ws";
import { WebSocketServer } from "ws";

import type { BroadcastFn, ServerEventMap, ServerEventType } from "./events.js";
type WsScope = {
  campaignId?: string | null;
  adventureId?: string | null;
  encounterId?: string | null;
};

/** Who is on the other end of a socket, so events can be filtered by more than campaign id. */
export type WsUser = { userId: string; isAdmin: boolean };

/**
 * What `authorize` may return: an identified user, or a plain boolean for callers that only
 * care whether the connection is allowed at all.
 */
export type WsAuthResult = WsUser | boolean | null;

function wsUserOf(result: WsAuthResult): WsUser | null {
  return result && typeof result === "object" ? result : null;
}

// MARK: - Create Ws Server
export function createWsServer(opts: {
  httpServer: Server;
  path?: string;
  onConnectionHello?: (ws: WebSocket) => void;
  authorize?: (req: import('http').IncomingMessage) => WsAuthResult;
  /**
   * Checked during the upgrade handshake, before any session lookup. Browsers attach the session
   * cookie to a WebSocket opened by another same-site page (different port or subdomain), so
   * without this such a page could listen to the user's live campaign events.
   */
  allowOrigin?: (req: import('http').IncomingMessage) => boolean;
}) {
  const { httpServer, path = "/ws", onConnectionHello, authorize, allowOrigin } = opts;
  const wsCompressionRaw = String(process.env.BEHOLDEN_WS_COMPRESSION ?? "true").trim().toLowerCase();
  const wsCompressionEnabled =
    wsCompressionRaw === "1" || wsCompressionRaw === "true" || wsCompressionRaw === "yes";
  const wss = new WebSocketServer({
    server: httpServer,
    path,
    maxPayload: 16 * 1024,
    // Rejecting here answers the handshake with 403, so the socket is never opened.
    ...(allowOrigin ? { verifyClient: (info: { req: import('http').IncomingMessage }) => allowOrigin(info.req) } : {}),
    perMessageDeflate: wsCompressionEnabled
      ? {
          // Avoid compressing tiny frames where compression overhead outweighs gains.
          threshold: 1024,
          clientNoContextTakeover: true,
          serverNoContextTakeover: true,
          concurrencyLimit: 10,
        }
      : false,
  });

  wss.on("connection", (ws, req) => {
    // The WebSocket library closes invalid connections and emits a socket error.
    ws.on("error", () => {});
    (ws as WebSocket & { __beholdenScope?: WsScope }).__beholdenScope = {};
    const initial = authorize ? authorize(req) : true;
    if (authorize && !initial) {
      try { ws.close(1008, "Unauthorized"); } catch {}
      return;
    }
    (ws as WebSocket & { __beholdenUser?: WsUser | null }).__beholdenUser = wsUserOf(initial);
    // Re-reads the token on every check, so a demotion or deletion takes effect on the socket
    // as well as on the next HTTP request.
    const check = () => {
      if (!authorize) return true;
      const result = authorize(req);
      if (result) {
        (ws as WebSocket & { __beholdenUser?: WsUser | null }).__beholdenUser = wsUserOf(result);
        return true;
      }
      ws.close(1008, "Session expired");
      return false;
    };
    (ws as WebSocket & { __authorize?: () => boolean }).__authorize = check;
    const timer = setInterval(check, 1000);
    timer.unref();
    ws.on("close", () => clearInterval(timer));
    ws.on("message", (raw) => {
      if (!check()) return;
      try {
        const text = typeof raw === "string" ? raw : raw.toString("utf8");
        const parsed = JSON.parse(text) as { type?: unknown; payload?: unknown };
        if (parsed.type !== "ws:scope") return;
        const payload = (parsed.payload && typeof parsed.payload === "object") ? parsed.payload as WsScope : {};
        (ws as WebSocket & { __beholdenScope?: WsScope }).__beholdenScope = {
          campaignId: typeof payload.campaignId === "string" && payload.campaignId ? payload.campaignId : null,
          adventureId: typeof payload.adventureId === "string" && payload.adventureId ? payload.adventureId : null,
          encounterId: typeof payload.encounterId === "string" && payload.encounterId ? payload.encounterId : null,
        };
      } catch {
        // ignore malformed frames
      }
    });

    if (onConnectionHello) onConnectionHello(ws);
  });

  return wss;
}

// MARK: - Send Ws Event
export function sendWsEvent<K extends ServerEventType>(ws: WebSocket, type: K, payload: ServerEventMap[K]) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify({ type, payload }));
}

// MARK: - Create Broadcaster
export function createBroadcaster(
  wss: WebSocketServer | null | undefined,
  opts: {
    /**
     * Last word on whether one socket may receive one event. Scope filtering happens first; this
     * is where events that are not for everyone in the campaign (the DM's notes, say) are held back.
     */
    projectPayload?: (user: WsUser | null, type: ServerEventType, payload: ServerEventMap[ServerEventType]) => ServerEventMap[ServerEventType];
    canDeliver?: (user: WsUser | null, type: ServerEventType, payload: ServerEventMap[ServerEventType]) => boolean;
  } = {},
): BroadcastFn {
  const refreshCoalesceWindowRaw = Number(process.env.BEHOLDEN_WS_REFRESH_COALESCE_MS ?? 40);
  const refreshCoalesceWindowMs =
    Number.isFinite(refreshCoalesceWindowRaw) && refreshCoalesceWindowRaw > 0
      ? Math.floor(refreshCoalesceWindowRaw)
      : 0;
  const pendingRefresh = new Map<string, {
    type: ServerEventType;
    payload: ServerEventMap[ServerEventType];
    msg: string;
  }>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const flushPendingRefresh = () => {
    if (!wss || pendingRefresh.size === 0) {
      flushTimer = null;
      pendingRefresh.clear();
      return;
    }
    const messages = Array.from(pendingRefresh.values());
    pendingRefresh.clear();
    flushTimer = null;
    for (const ws of wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      for (const pending of messages) {
        if (!shouldDeliverToScope(ws, pending.type, pending.payload)) continue;
        if (!allowed(ws, pending.type, pending.payload)) continue;
        ws.send(messageFor(ws, pending.type, pending.payload, pending.msg));
      }
    }
  };

  const queueRefresh = (key: string, value: { type: ServerEventType; payload: ServerEventMap[ServerEventType]; msg: string }) => {
    pendingRefresh.set(key, value);
    if (!flushTimer) {
      flushTimer = setTimeout(flushPendingRefresh, refreshCoalesceWindowMs);
    }
  };

  const allowed = (ws: WebSocket, type: ServerEventType, payload: ServerEventMap[ServerEventType]): boolean => {
    if (!opts.canDeliver) return true;
    const user = (ws as WebSocket & { __beholdenUser?: WsUser | null }).__beholdenUser ?? null;
    return opts.canDeliver(user, type, payload);
  };

  const messageFor = (ws: WebSocket, type: ServerEventType, payload: ServerEventMap[ServerEventType], original: string) => {
    if (!opts.projectPayload) return original;
    const user = (ws as WebSocket & { __beholdenUser?: WsUser | null }).__beholdenUser ?? null;
    const projected = opts.projectPayload(user, type, payload);
    return projected === payload ? original : JSON.stringify({ type, payload: projected });
  };

  const broadcast = (<K extends ServerEventType>(type: K, payload: ServerEventMap[K]) => {
    if (!wss) return;
    if (refreshCoalesceWindowMs > 0) {
      const refreshKey = getRefreshCoalesceKey(type, payload);
      if (refreshKey) {
        queueRefresh(refreshKey, {
          type,
          payload: payload as ServerEventMap[ServerEventType],
          msg: JSON.stringify({ type, payload }),
        });
        return;
      }
    }
    const msg = JSON.stringify({ type, payload });
    for (const ws of wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      if (!shouldDeliverToScope(ws, type, payload)) continue;
      if (!allowed(ws, type, payload as ServerEventMap[ServerEventType])) continue;
      ws.send(messageFor(ws, type, payload, msg));
    }
  }) as BroadcastFn;

  return broadcast;
}

function shouldDeliverToScope(
  ws: WebSocket,
  type: ServerEventType,
  payload: ServerEventMap[ServerEventType],
): boolean {
  const authorize = (ws as WebSocket & { __authorize?: () => boolean }).__authorize;
  if (authorize && !authorize()) return false;
  const scope = (ws as WebSocket & { __beholdenScope?: WsScope }).__beholdenScope;
  if (!scope) return true;
  const scopeCampaign = typeof scope.campaignId === "string" && scope.campaignId ? scope.campaignId : null;
  const scopeAdventure = typeof scope.adventureId === "string" && scope.adventureId ? scope.adventureId : null;
  const scopeEncounter = typeof scope.encounterId === "string" && scope.encounterId ? scope.encounterId : null;

  const payloadObj = (payload && typeof payload === "object") ? payload as Record<string, unknown> : null;
  const payloadCampaign = payloadObj && typeof payloadObj.campaignId === "string" ? payloadObj.campaignId : null;
  const payloadAdventure = payloadObj && typeof payloadObj.adventureId === "string" ? payloadObj.adventureId : null;
  const payloadEncounter = payloadObj && typeof payloadObj.encounterId === "string" ? payloadObj.encounterId : null;

  if (scopeCampaign && payloadCampaign && payloadCampaign !== scopeCampaign) return false;
  // These events update a list in which the selected row is only one entry. Their id says which row
  // changed, so comparing it with the selection would hide every new, renamed or deleted sibling:
  // an imported adventure, for example, is never the one already selected.
  if (type === "adventures:delta") return true;
  // Treasure can be on screen in two places: the selected adventure's list, which includes treasure
  // from all of its encounters, and the open encounter's own list. Matching either one is enough.
  if (type === "treasure:delta") {
    return !scopeAdventure || !payloadAdventure || payloadAdventure === scopeAdventure
      || (payloadEncounter !== null && payloadEncounter === scopeEncounter);
  }
  if (scopeAdventure && payloadAdventure && payloadAdventure !== scopeAdventure) return false;
  if (type === "encounters:delta") return true;
  if (scopeEncounter && payloadEncounter && payloadEncounter !== scopeEncounter) return false;
  return true;
}

function getRefreshCoalesceKey(type: ServerEventType, payload: ServerEventMap[ServerEventType]): string | null {
  switch (type) {
    case "adventures:delta": {
      const p = payload as ServerEventMap["adventures:delta"];
      return p.action === "refresh" ? `${type}:${p.campaignId}` : null;
    }
    case "encounters:delta": {
      const p = payload as ServerEventMap["encounters:delta"];
      return p.action === "refresh"
        ? `${type}:${p.campaignId}:${p.adventureId}`
        : null;
    }
    case "notes:delta": {
      const p = payload as ServerEventMap["notes:delta"];
      return p.action === "refresh"
        ? `${type}:${p.campaignId}:${p.adventureId ?? "campaign"}`
        : null;
    }
    case "players:delta":
    case "inpcs:delta":
    case "partyInventory:delta":
    case "bastions:delta": {
      const p = payload as
        | ServerEventMap["players:delta"]
        | ServerEventMap["inpcs:delta"]
        | ServerEventMap["partyInventory:delta"]
        | ServerEventMap["bastions:delta"];
      return p.action === "refresh" ? `${type}:${p.campaignId}` : null;
    }
    case "treasure:delta": {
      const p = payload as ServerEventMap["treasure:delta"];
      return p.action === "refresh"
        ? `${type}:${p.campaignId}:${p.adventureId ?? "campaign"}`
        : null;
    }
    case "encounter:combatantsDelta": {
      const p = payload as ServerEventMap["encounter:combatantsDelta"];
      return p.action === "refresh" ? `${type}:${p.encounterId}` : null;
    }
    default:
      return null;
  }
}
