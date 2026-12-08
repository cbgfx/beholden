import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { startCharacterBrowserSession } from "./character-browser-session.mjs";

const repo = path.resolve(import.meta.dirname, "../..");
const test = await startCharacterBrowserSession(repo);
const results = [];
async function run(name, action) {
  try { await action(); results.push({ name, pass: true }); console.log(`PASS ${name}`); }
  catch (error) {
    const snapshot = JSON.parse(await test.snapshot());
    results.push({ name, pass: false, error: error.message, snapshot });
    console.log(`FAIL ${name}: ${error.message}`);
  }
}
async function clickSelector(selector) {
  const point = await test.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await test.call("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
  await test.call("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
}
async function field(selector, value) {
  await test.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
try {
  await test.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const binder = await test.api("/api/binders", { name: "Browser DM Binder", currentDateText: "Year 1", currentDateSort: 1 });
  const campaign = await test.api("/api/campaigns", { name: "Browser DM Campaign", ruleset: "5.5e" });
  await test.api(`/api/campaigns/${campaign.id}/binder`, { binderId: binder.id }, "PUT");
  const adventure = await test.api(`/api/campaigns/${campaign.id}/adventures`, { name: "Browser DM Adventure" });
  let encounter;
  await run("DM creates an encounter through the drawer and sees it immediately without reloading", async () => {
    await test.navigate(`/campaign/${campaign.id}`);
    await test.waitFor("document.body.innerText.includes('Browser DM Adventure')");
    await test.evaluate("[...document.querySelectorAll('.dm-interactive-row')].find(e=>e.innerText.includes('Browser DM Adventure')).click()");
    await test.waitFor("!!document.querySelector('button[title=\"Add encounter\"]:not(:disabled)')");
    await clickSelector('button[title="Add encounter"]');
    await test.waitFor("!!document.querySelector('input[placeholder=\"Name\"]')");
    await field('input[placeholder="Name"]', "Browser bridge ambush");
    await test.click("Save");
    await test.waitFor("!document.querySelector('input[placeholder=\"Name\"]') && document.body.innerText.includes('Browser bridge ambush')");
    const rows = await test.api(`/api/adventures/${adventure.id}/encounters`);
    assert.equal(rows.length, 1); encounter = rows[0]; assert.equal(encounter.name, "Browser bridge ambush");
    assert.equal(await test.evaluate("location.pathname"), `/campaign/${campaign.id}`);
    assert.equal(await test.evaluate(`document.querySelector('a[href="/binder/${binder.id}"]')?.innerText`), "Binder");
  });
  // Keep later checks independent if creation fails, so one failure does not hide others.
  encounter ??= await test.api(`/api/adventures/${adventure.id}/encounters`, { name: "Browser combat fallback" });
  const player = await test.api(`/api/campaigns/${campaign.id}/players`, { characterName: "Browser Fighter", playerName: "Browser Tester", class: "Fighter", species: "Human", level: 3, hpMax: 30, hpCurrent: 30, ac: 16 });
  await test.api(`/api/encounters/${encounter.id}/combatants/addPlayer`, { playerId: player.id });
  const actors = await test.api(`/api/encounters/${encounter.id}/combatants`);
  const actor = actors.find(row => (row.identity?.baseId ?? row.baseId) === player.id) ?? actors[0];
  await test.api(`/api/encounters/${encounter.id}/combatants/${actor.id}`, { initiative: 15 }, "PUT");
  await run("DM live roll applies the displayed total to real HP and healing uses the same calculation", async () => {
    await test.navigate(`/campaign/${campaign.id}/combat/${encounter.id}`);
    await test.waitFor("[...document.querySelectorAll('[role=button]')].some(e=>e.innerText.includes('Browser Fighter'))");
    await test.evaluate("[...document.querySelectorAll('[role=button]')].find(e=>e.innerText.includes('Browser Fighter')).click()");
    await test.waitFor("!!document.querySelector('input[placeholder=\"2d6+3, (8+4)/2, 4x5\"]:not(:disabled)')");
    await field('input[placeholder="2d6+3, (8+4)/2, 4x5"]', "2d6+3");
    await test.waitFor("!!document.querySelector('output[aria-label=\"Calculated roll\"]')");
    const rolled = Number(await test.evaluate("document.querySelector('output[aria-label=\"Calculated roll\"]').textContent"));
    assert.ok(rolled >= 5 && rolled <= 15);
    await clickSelector('button[title="Apply damage"]');
    await test.waitFor("document.querySelector('input[placeholder=\"2d6+3, (8+4)/2, 4x5\"]').value === ''");
    let saved = await test.api(`/api/campaigns/${campaign.id}/players/${player.id}`);
    assert.equal(saved.live.hpCurrent, 30 - rolled);
    await field('input[placeholder="2d6+3, (8+4)/2, 4x5"]', "(8+4)/2");
    await test.waitFor("document.querySelector('output[aria-label=\"Calculated roll\"]')?.textContent === '6'");
    await clickSelector('button[title="Apply heal"]');
    await test.waitFor("document.querySelector('input[placeholder=\"2d6+3, (8+4)/2, 4x5\"]').value === ''");
    saved = await test.api(`/api/campaigns/${campaign.id}/players/${player.id}`);
    assert.equal(saved.live.hpCurrent, Math.min(30, 30 - rolled + 6));
  });
  await run("Ending combat persists Complete and clears the turn on the actual server", async () => {
    await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText.trim()==='End')");
    await test.click("End");
    await test.waitFor(`location.pathname === '/campaign/${campaign.id}'`);
    const saved = await test.api(`/api/encounters/${encounter.id}`);
    assert.equal(saved.status, "Complete");
    assert.deepEqual(await test.api(`/api/encounters/${encounter.id}/combatState`), { round: 1, activeCombatantId: null });
  });
  await run("Binder opens a PC despite an unrelated saved Mortal search", async () => {
    const mortal = await test.api(`/api/binders/${binder.id}/mortals`, { name: "Browser Binder PC", mortalType: "player_character", gender: "female" });
    await test.evaluate(`localStorage.setItem('binder:${binder.id}:mortals-filters',JSON.stringify({query:'unrelated saved search'}))`);
    await test.navigate(`/binder/${binder.id}/players`);
    await test.waitFor("document.body.innerText.includes('Browser Binder PC')");
    await test.click("Browser Binder PC", false);
    await test.waitFor(`location.pathname === '/binder/${binder.id}/mortals/${mortal.id}' && document.body.innerText.includes('Browser Binder PC')`);
    assert.equal(await test.evaluate("document.body.innerText.includes('Mortal not found.')"), false);
  });
  assert.deepEqual(test.exceptions, [], "DM browser raised a JavaScript exception");
  if (results.some(result => !result.pass)) process.exitCode = 1;
} finally {
  await mkdir(path.join(repo, "docs/testing"), { recursive: true });
  await writeFile(path.join(repo, "docs/testing/dm-browser-acceptance-results.json"), JSON.stringify({ results, exceptions: test.exceptions }, null, 2) + "\n");
  await test.close();
}
