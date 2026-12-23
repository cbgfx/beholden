// All or nothing for a request that makes several related writes.
//
// Saving a character, for example, also updates its Binder entry, ends conditions it was sustaining
// on others and reshuffles the fights it stands in. Done as separate writes, an error half way left
// the first ones saved and the rest not. An atomic route runs its whole handler in one transaction:
//
// - an error, or a refusal (any 4xx/5xx answer), undoes every write it had made;
// - live updates, and anything else passed to `afterCommit`, wait until the writes are saved;
// - so does the reply, so "saved" is never sent for something that then failed to save.
//
// Handlers must be synchronous and answer with `res.json`. For a handler that has to await first
// (an image upload, a password hash), wrap the writes after the await in `db.transaction` instead.

import type { Request, RequestHandler, Response } from "express";
import type { ServerContext } from "./context.js";

/** Work waiting for the current transaction. Requests cannot interleave here: handlers are synchronous. */
let waiting: Array<() => void> | null = null;

/** Runs `work` once the current atomic route has saved, or straight away outside one. */
export function afterCommit(work: () => void): void {
  if (waiting) waiting.push(work);
  else work();
}

/** The same context, with live updates that wait for the route's transaction. */
export function commitAware(ctx: ServerContext): ServerContext {
  return {
    ...ctx,
    broadcast: (type, payload) => afterCommit(() => ctx.broadcast(type, payload)),
  };
}

const BEFORE_COMMIT = Symbol("beforeCommit");
type Hooked = Response & { [BEFORE_COMMIT]?: () => void };

/** Work that must be saved together with the route's own writes, run only when it succeeds. */
export function beforeCommit(res: Response, work: () => void): void {
  (res as Hooked)[BEFORE_COMMIT] = work;
}

/** Thrown to undo the writes of a handler that answered with a refusal. */
const REFUSED = Symbol("refused");

export function atomic(db: ServerContext["db"], handler: (req: Request, res: Response) => unknown): RequestHandler {
  return (req, res) => {
    const work: Array<() => void> = [];
    let reply: { body: unknown } | null = null;
    const sendJson = res.json;
    res.json = ((body: unknown) => { reply = { body }; return res; }) as typeof res.json;
    waiting = work;
    try {
      db.transaction(() => {
        handler(req, res);
        if (res.statusCode >= 400) throw REFUSED;
        (res as Hooked)[BEFORE_COMMIT]?.();
      }).immediate();
    } catch (error) {
      if (error !== REFUSED) throw error;
      work.length = 0;
    } finally {
      waiting = null;
      res.json = sendJson;
    }
    for (const run of work) run();
    if (reply) res.json((reply as { body: unknown }).body);
  };
}
