import { openChromeTarget } from "./chrome-ready.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import net from "node:net";
import { createRequire } from "node:module";
const WebSocket = createRequire(import.meta.url)("ws");

/** Disposable production server and real Chrome; no application mocks. */
export async function startCharacterBrowserSession(repo) {
  const executable = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(value=>value && existsSync(value));
  assert.ok(executable,"Character browser acceptance requires Chrome/Chromium; set CHROME_PATH.");
  const directory = await mkdtemp(path.join(tmpdir(), "beholden-acceptance-"));
  const listener=net.createServer(); listener.listen(0,"127.0.0.1"); await once(listener,"listening");
  const port=listener.address().port; await new Promise(resolve=>listener.close(resolve));
  const origin=`http://127.0.0.1:${port}`;
  const env={...process.env,NODE_ENV:"production",HOST:"127.0.0.1",PORT:String(port),BEHOLDEN_DATA_DIR:directory,BEHOLDEN_DB_PATH:path.join(directory,"acceptance.db"),BEHOLDEN_ADMIN_USER:"browser-tester",BEHOLDEN_ADMIN_PASS:"disposable-browser-test"};
  delete env.BEHOLDEN_WEB_DIST; delete env.BEHOLDEN_WEB_PLAYER_DIST;
  const server=spawn(process.execPath,[path.join(repo,"server/dist/runtime/main.js")],{cwd:directory,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  let logs=""; server.stdout.on("data",bytes=>{logs+=bytes}); server.stderr.on("data",bytes=>{logs+=bytes});
  for(let n=0;n<200;n++){if(server.exitCode!==null)throw new Error(logs);try{if((await fetch(`${origin}/api/health`)).ok)break}catch{}await delay(100)}
  const login=await fetch(`${origin}/api/auth/login`,{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({username:"browser-tester",password:"disposable-browser-test"})});
  assert.equal(login.status,200); const auth=await login.json(),cookie=login.headers.get("set-cookie").split(";")[0];
  const chrome=spawn(executable,["--headless=new","--no-sandbox","--disable-gpu","--no-first-run","--no-default-browser-check","--remote-debugging-port=0",`--user-data-dir=${path.join(directory,"chrome")}`,"about:blank"],{windowsHide:true,stdio:["ignore","ignore","pipe"]});
  let socket;
  try {
    const target = await openChromeTarget(chrome, path.join(directory, "chrome"));
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, "open");
  } catch (error) {
    socket?.terminate();
    for (const child of [chrome, server]) {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
      const stopped = once(child, "exit");
      child.kill();
      await Promise.race([stopped, delay(2000)]);
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    throw error;
  }
  let sequence=0; const pending=new Map(),exceptions=[],requests=[],responses=[];
  function call(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`CDP timeout ${method}`))},15000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}))})}
  socket.on("message",bytes=>{const m=JSON.parse(String(bytes)); if(m.method==="Runtime.exceptionThrown")exceptions.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);if(m.method==="Network.requestWillBeSent")requests.push(m.params);if(m.method==="Network.responseReceived")responses.push(m.params);if(m.method==="Page.javascriptDialogOpening")void call("Page.handleJavaScriptDialog",{accept:true});const r=pending.get(m.id);if(!r)return;pending.delete(m.id);clearTimeout(r.timer);if(m.error)r.reject(new Error(JSON.stringify(m.error)));else r.resolve(m.result)});
  // Count app fetch invocations separately from Chrome's network events: one fetch
  // can produce multiple request events, which is not a failure of app coalescing.
  await call("Page.addScriptToEvaluateOnNewDocument", {source: `
    window.__beholdenRulesReads=[];
    const originalFetch=window.fetch;
    window.fetch=function(input,init){
      const url=new URL(typeof input==='string' || input instanceof URL ? String(input) : input.url,location.href);
      if (/^\\/api\\/(?:compendium\\/|spells\\/|class-talents\\/)/.test(url.pathname)) {
        window.__beholdenRulesReads.push({url:url.href,method:init?.method ?? (input instanceof Request ? input.method : 'GET'),body:typeof init?.body==='string' ? init.body : ''});
      }
      return originalFetch.call(this,input,init);
    };
  `});
  await call("Runtime.enable");await call("Page.enable");await call("Network.enable");
  const at=cookie.indexOf("=");await call("Network.setCookie",{name:cookie.slice(0,at),value:cookie.slice(at+1),url:origin});
  async function evaluate(expression){const result=await call("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);return result.result.value}
  async function waitFor(expression,timeout=10000){let result;for(let n=0;n<timeout/100;n++){result=await evaluate(expression);if(result)return result;await delay(100)}throw new Error(`Wait failed ${expression}: ${await evaluate("document.body.innerText.slice(0,12000)")}`)}
  async function navigate(route){await call("Page.navigate",{url:`${origin}${route}`});await waitFor("document.readyState === 'complete'");await delay(250)}
  await navigate("/player/");await evaluate(`localStorage.setItem('beholden_csrf',${JSON.stringify(auth.csrfToken)})`);await waitFor("document.body.innerText.includes('My Characters')");
  async function api(url,body,method=body===undefined?"GET":"POST"){const response=await fetch(`${origin}${url}`,{method,headers:{cookie,origin,"content-type":"application/json","X-Beholden-CSRF":auth.csrfToken},...(body!==undefined?{body:JSON.stringify(body)}:{})});const value=await response.json();if(!response.ok)throw new Error(`${method} ${url}: ${response.status} ${JSON.stringify(value)}`);return value}
  async function snapshot(){return evaluate(`JSON.stringify({url:location.pathname,text:document.body.innerText,controls:[...document.querySelectorAll('input,select,textarea,button')].filter(e=>e.getClientRects().length).map((e,index)=>({index,tag:e.tagName,type:e.type,text:(e.innerText||e.getAttribute('aria-label')||e.placeholder||'').slice(0,120),value:e.value,disabled:e.disabled,options:e.tagName==='SELECT'?[...e.options].map(o=>({value:o.value,text:o.text})):undefined}))})`)}
  async function click(text,exact=true){const rect=await evaluate(`(()=>{const nodes=[...document.querySelectorAll('button,a,summary')].filter(e=>e.getClientRects().length);const e=nodes.find(e=>${exact?"e.innerText.trim()===":"e.innerText.includes("}${JSON.stringify(text)}${exact?"":")"});if(!e)throw Error('No visible control '+${JSON.stringify(text)});if(e.disabled)throw Error('Disabled '+${JSON.stringify(text)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...rect});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...rect});await delay(150)}
  async function fill(index,value){await evaluate(`(()=>{const e=[...document.querySelectorAll('input,select,textarea,button')].filter(e=>e.getClientRects().length)[${index}];if(!e)throw Error('Missing control');const prototype=e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);await delay(150)}
  async function close(){await call("Browser.close").catch(()=>{});socket.terminate();if(chrome.exitCode===null){await Promise.race([once(chrome,"exit"),delay(2000)]);if(chrome.exitCode===null)chrome.kill()}if(server.exitCode===null){const stopped=once(server,"exit");server.kill();await stopped}assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir())+path.sep));await rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100})}
  return {origin,directory,api,call,evaluate,waitFor,navigate,snapshot,click,fill,exceptions,requests,responses,close,server,chrome};
}

