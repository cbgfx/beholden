import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { createWsServer } from "./ws.js";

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
