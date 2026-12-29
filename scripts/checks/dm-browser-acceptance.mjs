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
  await run("DM adds reinforcements during round 3 and rolls only their initiative without resetting combat", async () => {
    const route = `/campaign/${campaign.id}/combat/${encounter.id}`;
    await test.api(`/api/encounters/${encounter.id}/combatState`, { round: 3, activeCombatantId: actor.id }, "PUT");
    await test.navigate(route);
    await test.waitFor("!!document.querySelector('button[aria-label=\"Add monsters\"]')");
    const before = await test.api(`/api/encounters/${encounter.id}/combatants`);
    const hpBefore = (await test.api(`/api/campaigns/${campaign.id}/players/${player.id}`)).live.hpCurrent;
    await clickSelector('button[aria-label="Add monsters"]');
    await test.waitFor("!!document.querySelector('input[placeholder=\"Search monsters...\"]')");
    await field('input[placeholder="Search monsters..."]', "Goblin");
    await test.waitFor("[...document.querySelectorAll('[role=dialog] [role=button][aria-label]')].some(e=>e.getAttribute('aria-label').includes('Goblin'))");
    const name = await test.evaluate("[...document.querySelectorAll('[role=dialog] [role=button][aria-label]')].find(e=>e.getAttribute('aria-label').includes('Goblin')).getAttribute('aria-label')");
    const row = `[role="dialog"] [role="button"][aria-label=${JSON.stringify(name)}]`;
    await clickSelector(`${row} button[title="Increase"]`);
    await clickSelector(`${row} > div:last-child > button`);
    await test.waitFor(`(async()=> (await (await fetch('/api/encounters/${encounter.id}/combatants')).json()).length === ${before.length + 2})()`);
    await clickSelector('button[title="Close"]');
    await test.waitFor("!document.querySelector('[role=dialog]') && !!document.querySelector('button[title=\"Roll Initiative\"]')");
    assert.equal(await test.evaluate("location.pathname"), route);
    const during = await test.api(`/api/encounters/${encounter.id}/combatState`);
    assert.deepEqual(during, { round: 3, activeCombatantId: actor.id, complete: false });
    await clickSelector('button[title="Roll Initiative"]');
    await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Next (n)' && !e.disabled)");
    assert.equal(await test.evaluate("/Rolled initiative for|Asked .* to roll/.test(document.body.innerText)"), false);
    const after = await test.api(`/api/encounters/${encounter.id}/combatants`);
    const added = after.filter(row => !before.some(old => old.id === row.id));
    assert.equal(added.length, 2);
    for (const row of added) assert.ok(Number.isFinite(row.live.initiative), JSON.stringify(row));
    assert.equal(after.find(row => row.id === actor.id).live.initiative, 15);
    assert.deepEqual(await test.api(`/api/encounters/${encounter.id}/combatState`), during);
    assert.equal((await test.api(`/api/campaigns/${campaign.id}/players/${player.id}`)).live.hpCurrent, hpBefore);
    assert.equal((await test.api(`/api/encounters/${encounter.id}`)).status, "In Progress");
    assert.equal(await test.evaluate("document.querySelector('button[title=\"Roll Initiative\"]') === null && [...document.querySelectorAll('button')].some(e=>e.innerText==='Next (n)' && !e.disabled)"), true);
  });
  await run("DM removes an active combatant from Initiative and Undo restores the roster and turn", async () => {
    await test.waitFor("!!document.querySelector('button[aria-label=\"Remove Browser Fighter from combat\"]')");
    const before = await test.api(`/api/encounters/${encounter.id}/combatState`);
    await clickSelector('button[aria-label="Remove Browser Fighter from combat"]');
    await test.waitFor("!document.querySelector('button[aria-label=\"Remove Browser Fighter from combat\"]')");
    assert.equal((await test.api(`/api/encounters/${encounter.id}/combatants`)).some(row => row.id === actor.id), false);
    assert.ok(await test.api(`/api/campaigns/${campaign.id}/players/${player.id}`));
    await test.waitFor("!!document.querySelector('button[title=\"Undo last action\"]:not(:disabled)')");
    await clickSelector('button[title="Undo last action"]');
    await test.waitFor("!!document.querySelector('button[aria-label=\"Remove Browser Fighter from combat\"]')");
    assert.equal((await test.api(`/api/encounters/${encounter.id}/combatants`)).some(row => row.id === actor.id), true);
    assert.deepEqual(await test.api(`/api/encounters/${encounter.id}/combatState`), before);
  });
  await run("Concentration pass keeps effects; failure removes linked effects and Undo restores them", async () => {
    const base = `/api/encounters/${encounter.id}/combatants`;
    await test.api(`${base}/${actor.id}`, { hpDelta: { kind: "heal", amount: 30 }, conditions: [{ key: "concentration" }] }, "PUT");
    const roster = await test.api(base);
    const caster = roster.find(row => row.id === actor.id);
    const concentrationId = caster.live.conditions.find(condition => condition.key === 'concentration').concentrationId;
    const dependent = roster.find(row => row.id !== actor.id);
    await test.api(`${base}/${dependent.id}`, { conditions: [{ key: "hexed", casterId: actor.id, concentrationId, hexAbility: "wis" }] }, "PUT");
    await test.navigate(`/campaign/${campaign.id}/combat/${encounter.id}`);
    await test.waitFor("[...document.querySelectorAll('[role=button]')].some(e=>e.innerText.includes('Browser Fighter'))");
    await test.evaluate("[...document.querySelectorAll('[role=button]')].find(e=>e.innerText.includes('Browser Fighter')).click()");
    for (const verdict of ['Passed', 'Failed']) {
      await test.waitFor("!!document.querySelector('input[placeholder=\"2d6+3, (8+4)/2, 4x5\"]:not(:disabled)')");
      await field('input[placeholder="2d6+3, (8+4)/2, 4x5"]', '2');
      await clickSelector('button[title="Apply damage"]');
      await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Passed')");
      await test.click(verdict);
      await test.waitFor("![...document.querySelectorAll('button')].some(e=>e.innerText==='Passed')");
      const saved = await test.api(base);
      assert.equal(saved.find(row=>row.id===actor.id).live.conditions.some(c=>c.key==='concentration'), verdict === 'Passed');
      assert.equal(saved.find(row=>row.id===dependent.id).live.conditions.some(c=>c.key==='hexed'), verdict === 'Passed');
    }
    await test.waitFor("!!document.querySelector('button[title=\"Undo last action\"]:not(:disabled)')");
    await clickSelector('button[title="Undo last action"]');
    await test.waitFor(`(async()=> (await (await fetch('${base}')).json()).find(row=>row.id==='${actor.id}').live.conditions.some(c=>c.key==='concentration'))()`);
    assert.ok((await test.api(base)).find(row=>row.id===dependent.id).live.conditions.some(c=>c.key==='hexed'));
  });
  await run("Ending combat persists Complete and clears the turn on the actual server", async () => {
    await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText.trim()==='End')");
    await test.click("End");
    await test.waitFor(`location.pathname === '/campaign/${campaign.id}'`);
    const saved = await test.api(`/api/encounters/${encounter.id}`);
    assert.equal(saved.status, "Complete");
    const combatStatePath = `/api/encounters/${encounter.id}/combatState`;
    assert.deepEqual(await test.api(combatStatePath), { round: 1, activeCombatantId: null, complete: true });
    await test.navigate(`/campaign/${campaign.id}/combat/${encounter.id}`);
    await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Reset Fight')");
    assert.equal(await test.evaluate("!!document.querySelector('.dm-combat [role=alert]')"), false);
    assert.equal(await test.evaluate("[...document.querySelectorAll('button')].some(e=>['Next (n)', 'Prev (p)'].includes(e.innerText) && !e.disabled)"), false);
    assert.deepEqual(await test.api(combatStatePath), { round: 1, activeCombatantId: null, complete: true });
    await test.click("Reset Fight");
    await test.waitFor("!!document.querySelector('button[title=\"Roll Initiative\"]')");
    assert.deepEqual(await test.api(combatStatePath), { round: 1, activeCombatantId: null, complete: false });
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
  await run("Binder Notes and DM Notes save through the real editor and persist after reload", async () => {
    const mortalId = await test.evaluate("location.pathname.split('/').pop()");
    for (const [label, fieldName] of [["notes", "notes"], ["dm notes", "dmNotes"]]) {
      await clickSelector(`button[title="Edit ${label}"]`);
      await test.waitFor("!!document.querySelector('[contenteditable=true]')");
      const text = `Browser saved ${label} with backstory`;
      await test.evaluate(`(()=>{const editor=document.querySelector('[contenteditable=true]');editor.innerHTML='<details open><summary>Backstory</summary><p>'+${JSON.stringify(text)}+'</p></details>';editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));})()`);
      await test.click("Save");
      await test.waitFor("!document.querySelector('[contenteditable=true]')");
      const saved = await test.api(`/api/binders/${binder.id}/mortals/${mortalId}`);
      assert.ok(saved[fieldName]?.includes(text), JSON.stringify(saved));
    }
    await test.navigate(`/binder/${binder.id}/mortals/${mortalId}`);
    await test.waitFor("document.body.innerText.includes('Browser saved notes with backstory') && document.body.innerText.includes('Browser saved dm notes with backstory')");
  });
  await run("Failed Binder save keeps the draft across reload and retries successfully", async () => {
    const route = await test.evaluate("location.pathname");
    const mortalId = route.split('/').pop();
    await clickSelector('button[title="Edit notes"]');
    await test.waitFor("!!document.querySelector('[contenteditable=true]')");
    await test.evaluate(`(()=>{const original=window.fetch;window.fetch=(input,init)=>String(input).includes('/mortals/${mortalId}') && init?.method==='PATCH' ? Promise.resolve(new Response(JSON.stringify({message:'Browser simulated save failure'}),{status:503,headers:{'Content-Type':'application/json'}})) : original(input,init);const editor=document.querySelector('[contenteditable=true]');editor.innerHTML='<p>Recovered unsaved browser draft</p>';editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));})()`);
    await test.click("Save");
    await test.waitFor("document.body.innerText.includes('Retry save') && !!document.querySelector('[contenteditable=true]')");
    await test.navigate(route);
    await test.waitFor("document.querySelector('[contenteditable=true]')?.innerText.includes('Recovered unsaved browser draft')");
    await test.click("Save");
    await test.waitFor("!document.querySelector('[contenteditable=true]')");
    assert.ok((await test.api(`/api/binders/${binder.id}/mortals/${mortalId}`)).notes.includes('Recovered unsaved browser draft'));
  });
  assert.deepEqual(test.exceptions, [], "DM browser raised a JavaScript exception");
  if (results.some(result => !result.pass)) process.exitCode = 1;
} finally {
  await mkdir(path.join(repo, "docs/testing"), { recursive: true });
  await writeFile(path.join(repo, "docs/testing/dm-browser-acceptance-results.json"), JSON.stringify({ results, exceptions: test.exceptions }, null, 2) + "\n");
  await test.close();
}
