import { openChromeTarget } from "./chrome-ready.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";

/** Executes the built authenticated SPA, including its lazy home-page imports. */
export async function verifyPlayerHome(origin, cookie) {
  const executable = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(value=>value && existsSync(value));
  assert.ok(executable, "Production browser smoke requires Chrome/Chromium; set CHROME_PATH.");
  const profile = await mkdtemp(path.join(tmpdir(), "beholden-browser-"));
  const child = spawn(executable, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { windowsHide:true, stdio:["ignore","ignore","pipe"] });
  let socket, sequence=0;
  const pending=new Map(), errors=[];
  const outsideOrigins = new Set();
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence, timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Browser timed out: ${method}`));},10000);
    pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
  });
  try {
    const target = await openChromeTarget(child, profile);
    socket=new WebSocket(target.webSocketDebuggerUrl);await once(socket,"open");
    socket.on("message",bytes=>{
      const message=JSON.parse(String(bytes));
      if (message.method === "Network.requestWillBeSent") {
        const url = new URL(message.params.request.url);
        if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) outsideOrigins.add(url.origin);
      }
      if(message.method==="Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      const request=pending.get(message.id);if(!request)return;clearTimeout(request.timer);pending.delete(message.id);
      if(message.error)request.reject(new Error(JSON.stringify(message.error)));else request.resolve(message.result);
    });
    await call("Runtime.enable");await call("Network.enable");await call("Page.enable");
    const separator=cookie.indexOf("=");
    await call("Network.setCookie",{name:cookie.slice(0,separator),value:cookie.slice(separator+1),url:origin});
    await call("Page.navigate",{url:`${origin}/player/`});
    let text="";
    for(let attempt=0;attempt<200;attempt++) {
      text=(await call("Runtime.evaluate",{expression:"document.body?.innerText ?? ''",returnByValue:true})).result.value;
      if(errors.length || text.includes("My Characters"))break;await delay(100);
    }
    await delay(250);
    assert.deepEqual([...outsideOrigins], [], "Player home contacted an external origin");
    assert.deepEqual(errors,[],"Built player home raised a JavaScript exception");
    assert.ok(text.includes("My Characters"),`Built player home did not render: ${text}`);
    console.log("Production browser passed: authenticated /player/ home rendered in headless Chrome, no page exceptions.");
  } finally {
    for(const request of pending.values()){clearTimeout(request.timer);request.reject(new Error("Browser closed"));}pending.clear();
    if(socket?.readyState===WebSocket.OPEN) await call("Browser.close").catch(()=>{});
    socket?.terminate();
    if(child.pid && child.exitCode===null && child.signalCode===null){await Promise.race([once(child,"exit"),delay(2000)]);if(child.exitCode===null)child.kill();}
    await rm(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
  }
}
