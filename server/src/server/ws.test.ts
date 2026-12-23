import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { WebSocketServer } from "ws";
import { createBroadcaster, createWsServer } from "./ws.js";

test("WebSocket connection errors have a handler before authorization", () => {
  const httpServer = createServer();
  const wss = createWsServer({ httpServer, authorize: () => false });
  const socket = Object.assign(new EventEmitter(), { close: () => {} });
  try {
    wss.emit("connection", socket, {});
    assert.doesNotThrow(() => socket.emit("error", new Error("Transport error")));
  } finally {
    wss.close();
  }
});

test("a selected adventure and encounter do not hide changes to their siblings", () => {
  const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const socket = {
    readyState: 1,
    OPEN: 1,
    send: (message: string) => sent.push(JSON.parse(message)),
    __beholdenScope: { campaignId: "camp", adventureId: "selected-adv", encounterId: "selected-enc" },
  };
  const broadcast = createBroadcaster({ clients: new Set([socket]) } as unknown as WebSocketServer);

  // List events: the changed row is not the selected one, but the list on screen still changes.
  broadcast("adventures:delta", { campaignId: "camp", action: "upsert", adventureId: "imported-adv" });
  broadcast("encounters:delta", { campaignId: "camp", adventureId: "selected-adv", action: "upsert", encounterId: "new-enc" });
  assert.deepEqual(sent.map((message) => message.type), ["adventures:delta", "encounters:delta"]);

  // Anything outside the campaign or adventure on screen is still filtered out.
  sent.length = 0;
  broadcast("adventures:delta", { campaignId: "other", action: "upsert", adventureId: "imported-adv" });
  broadcast("encounters:delta", { campaignId: "camp", adventureId: "other-adv", action: "upsert", encounterId: "new-enc" });
  broadcast("notes:delta", { campaignId: "camp", adventureId: "other-adv", action: "upsert", noteId: "note" });
  assert.deepEqual(sent, []);
});

test("treasure reaches the selected adventure's list and the open encounter's list", () => {
  const sent: string[] = [];
  const socket = {
    readyState: 1,
    OPEN: 1,
    send: (message: string) => sent.push(JSON.parse(message).payload.treasureId),
    __beholdenScope: { campaignId: "camp", adventureId: "selected-adv", encounterId: "open-enc" },
  };
  const broadcast = createBroadcaster({ clients: new Set([socket]) } as unknown as WebSocketServer);
  const change = (treasureId: string, adventureId: string | null, encounterId: string | null, campaignId = "camp") =>
    broadcast("treasure:delta", { campaignId, adventureId, encounterId, action: "upsert", treasureId });

  change("campaign-level", null, null);
  change("sibling-encounter", "selected-adv", "other-enc");
  change("open-encounter-elsewhere", "other-adv", "open-enc");
  change("unrelated", "other-adv", "other-enc");
  change("unrelated-adventure", "other-adv", null);
  change("other-campaign", null, null, "other");
  assert.deepEqual(sent, ["campaign-level", "sibling-encounter", "open-encounter-elsewhere"]);
});
