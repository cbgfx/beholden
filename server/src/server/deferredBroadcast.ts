// Live updates tell other screens "this changed, here it is". Sent from inside a transaction, they
// can announce something that is then rolled back, and a screen would keep showing it. So work done
// in a transaction collects its updates here, and sends them once the transaction has been saved.

import type { BroadcastFn } from "./events.js";

export function deferBroadcasts(broadcast: BroadcastFn): { broadcast: BroadcastFn; flush: () => void } {
  let pending: Array<() => void> = [];
  return {
    broadcast: (type, payload) => { pending.push(() => broadcast(type, payload)); },
    // Call only after the transaction has committed. When it throws instead, nothing is sent.
    flush: () => {
      const ready = pending;
      pending = [];
      for (const send of ready) send();
    },
  };
}
