import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, mkdir, readdir, readFile, stat, copyFile } from "node:fs/promises";
import path from "node:path";
import { startCharacterBrowserSession } from "./character-browser-session.mjs";
const repo=path.resolve(import.meta.dirname,"../.."),test=await startCharacterBrowserSession(repo),results=[];
const text=()=>test.evaluate("document.body.innerText");
async function field(selector,value){await test.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing input '+${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);await new Promise(resolve=>setTimeout(resolve,120))}
async function levelup(id){await test.navigate(`/player/characters/${id}/levelup`);await test.waitFor("document.body.innerText.includes('2. Choices')");}
async function choices(){await test.click("2. Choices");await test.click("Take average",false)}
async function finish(id){await test.click("Review changes");await test.click("Level Up",false);await test.waitFor(`location.pathname === '/player/characters/${id}'`);return test.api(`/api/me/characters/${id}`)}
async function editSave(id){await test.navigate(`/player/characters/${id}/edit`);await test.waitFor("document.body.innerText.includes('Edit Character') && !document.body.innerText.includes('Loading...')");await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Save Changes' && !e.disabled)");await test.click("Save Changes");await test.waitFor(`location.pathname === '/player/characters/${id}'`);return test.api(`/api/me/characters/${id}`)}
async function reduce(id){await levelup(id);await test.click("Reduce a class level");await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Reduce level' && !e.disabled)");await test.click("Reduce level");await test.waitFor(`location.pathname === '/player/characters/${id}'`);return test.api(`/api/me/characters/${id}`)}
async function run(name,action){try{await action();results.push({name,pass:true});console.log(`PASS ${name}`)}catch(error){results.push({name,pass:false,error:error.message});console.log(`FAIL ${name}: ${error.message}\n${(await text()).slice(0,10000)}`)}}
try {
 await run("Create baseline entirely through Chrome controls",async()=>{
  await test.navigate('/player/characters/new');await test.waitFor("document.body.innerText.includes('Choose a Ruleset')");
  await test.click('5.5e Rules',false);await test.click('2. Class');await test.waitFor("document.body.innerText.includes('Warlock')");await test.click('Warlock',false);
  await test.click('3. Species');await test.click('Orc');await test.click('4. Background');await test.click('Soldier',false);
  await test.waitFor("document.body.innerText.includes('Dice Set')");await test.click('Dice Set');await test.click('Constitution');await test.click('Dexterity');
  await test.click('5. Ability Scores');
  for(const [index,value] of ['5','3','1','4','2','0'].entries()){await test.evaluate(`(()=>{const e=[...document.querySelectorAll('select')].filter(e=>e.getClientRects().length)[${index}];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`);await new Promise(resolve=>setTimeout(resolve,80))}
  await test.click('7. Skills');for(const name of ['Deception','History','Dwarvish','Elvish'])await test.click(name);
  await test.click('8. Spells');await test.waitFor("document.body.innerText.includes('Invocation: Armor of Shadows')");for(const name of ['Eldritch Blast','Mage Hand','Invocation: Armor of Shadows'])await test.click(name);
  await test.click('10. Identity');await field('input[placeholder="Thraxil the Destroyer"]','Chrome Warlock baseline');await field('input[placeholder="32"]','32');await field('select:has(option[value="male"])','male');
  await test.click('12. Assign');await test.click('Create Character',false);await test.waitFor("!location.pathname.endsWith('/new')");
 });
 assert.ok(results[0].pass,'Baseline could not be created');
 const baselineId=await test.evaluate("location.pathname.split('/').pop()"),baseline=await test.api(`/api/me/characters/${baselineId}`);
 const baselineFile=path.join(test.directory,'baseline.json');await writeFile(baselineFile,JSON.stringify(baseline));
 const seeded=await promisify(execFile)(process.execPath,['--import','tsx',path.join(repo,'scripts/checks/character-browser-fixtures.mts'),test.origin,baselineFile],{cwd:repo,windowsHide:true});
 const fixtures=JSON.parse(seeded.stdout.trim().split('\n').at(-1));
 await test.call('Network.clearBrowserCache');
 await run('O2: Land survives Level Up without reselection; lowercase land can change in editor',async()=>{
  await levelup(fixtures.land);await choices();assert.match(await text(),/Ready to review and apply/);
  let saved=await finish(fixtures.land);const key='classfeature:level_3_feature_3:prepared-spell-progression:type-of-land';assert.deepEqual(saved.characterData.chosenFeatureChoices[key],['arid']);
  await test.navigate(`/player/characters/${fixtures.land}/edit`);
  // Wait for the saved subclass to populate the editor before leaving the Class step.
  await test.waitFor("document.body.innerText.includes('Arid Land')");
  await test.click('8. Spells');await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='Arid')");await test.click('Arid');await test.click('Polar');await test.click('Save Changes');await test.waitFor(`location.pathname === '/player/characters/${fixtures.land}'`);
  saved=await test.api(`/api/me/characters/${fixtures.land}`);assert.deepEqual(saved.characterData.chosenFeatureChoices[key],['polar']);
 });
 for(const [key,initial] of [['fighter',['Battleaxe','Blowgun','Club']],['barbarian',['Battleaxe','Club']]])await run(`O5: ${key} mastery swap + new pick -> editor save -> reduction restores prior choices`,async()=>{
  await levelup(fixtures[key]);await choices();await test.click('Improve Abilities');await test.click('STR',false);await test.click('STR',false);
  await test.click('Club');await test.click('Dagger');await test.click('Flail');
  let saved=await finish(fixtures[key]);assert.deepEqual(saved.characterData.proficiencies.weaponMasteries,[...initial.filter(name=>name!=='Club'),'Dagger','Flail']);
  saved=await editSave(fixtures[key]);assert.equal(saved.characterData.proficiencies.weaponMasteries.length,initial.length+1);
  saved=await reduce(fixtures[key]);assert.deepEqual(saved.characterData.proficiencies.weaponMasteries.slice().sort(),initial.slice().sort());
 });
 await run('B1: Lessons replacement -> undo -> second reduction keeps Alert in its original slot',async()=>{
  const original=await test.api(`/api/me/characters/${fixtures.warlock5}`),data=structuredClone(original.characterData),owner='class_c_warlock';
  delete data.characterBuild;
  data.classSpellSelections[owner].chosenInvocations=['ct_invocation_lessons_of_the_first_ones','ct_invocation_armor_of_shadows','ct_invocation_eldritch_mind','ct_invocation_devils_sight','ct_invocation_fiendish_vigor'];
  data.chosenFeatOptions={...data.chosenFeatOptions,'invocation:lessons_origin_feat':['f_origin_alert']};data.extraFeatIds=['f_origin_alert'];data.proficiencies.invocations=[];
  const created=await test.api('/api/me/characters',{...original.sheet,...original.live,name:'B1 invocation undo',characterData:data});
  const before=await test.api(`/api/me/characters/${created.id}`);
  await levelup(created.id);await choices();await field('select[aria-label="Replace an invocation (optional)"]','0');await test.click('Invocation: Ascendant Step',false);await finish(created.id);
  let saved=await reduce(created.id);
  const slots=build=>build.records.filter(r=>r.kind==='invocation').map(r=>[r.id,r.source.classLevel]).sort();
  assert.deepEqual(slots(saved.characterData.characterBuild),slots(before.characterData.characterBuild));
  saved=await reduce(created.id);assert.ok(saved.characterData.extraFeatIds.includes('f_origin_alert'));
 });
 await run('B3: sheet Tough grows during Level Up and reduction preserves current HP without an editor save',async()=>{
  const original=await test.api(`/api/me/characters/${fixtures.warlock5}`);
  const created=await test.api('/api/me/characters',{...original.sheet,...original.live,name:'B3 sheet Tough',characterData:original.characterData});
  let before=await test.api(`/api/me/characters/${created.id}`),build=structuredClone(before.characterData.characterBuild);
  build.records.push({id:'acceptance-sheet-tough',kind:'feat',source:{kind:'sheet',ownerId:'sheet'},value:{featId:'f_acceptance_tough',addedAtLevel:5}});
  await test.api(`/api/me/characters/${created.id}`,{expectedCharacterRevision:before.updatedAt,characterData:{characterBuild:build}},'PUT');
  before=await test.api(`/api/me/characters/${created.id}`);
  await levelup(created.id);await choices();await test.click('Review changes');
  const priorMax=before.sheet.hpMax+2*before.sheet.level,nextMax=before.sheet.hpMax+5+Math.floor((before.sheet.conScore-10)/2)+2*(before.sheet.level+1);
  assert.ok((await text()).includes(`${priorMax} \u2192 ${nextMax}`),'Review omitted the existing Tough bonus');
  await test.click('Level Up',false);await test.waitFor(`location.pathname === '/player/characters/${created.id}'`);
  const back=await reduce(created.id);assert.equal(back.live.hpCurrent,before.live.hpCurrent);assert.equal(back.sheet.hpMax,before.sheet.hpMax);
 });
 await run('O9: Warlock 5 -> 4 retains three legal invocations and saves in editor',async()=>{
  let saved=await reduce(fixtures.warlock5);assert.equal(saved.characterData.classSpellSelections.class_c_warlock.chosenInvocations.length,3);assert.ok(!saved.characterData.classSpellSelections.class_c_warlock.chosenInvocations.includes('ct_invocation_ascendant_step'));
  saved=await editSave(fixtures.warlock5);assert.equal(saved.characterData.classSpellSelections.class_c_warlock.chosenInvocations.length,3);
 });
 await run('O7/O11: styled optional replacement -> saved new invocation -> reduction restores original',async()=>{
  const before=await test.api(`/api/me/characters/${fixtures.warlock2}`),original=before.characterData.classSpellSelections.class_c_warlock.chosenInvocations,oldCantrips=before.characterData.classSpellSelections.class_c_warlock.chosenCantrips;
  await levelup(fixtures.warlock2);if((await text()).includes('Fiend Patron'))await test.click('Fiend Patron',false);
  await choices();if((await text()).includes('Choose your subclass.'))await test.click('Fiend Patron',false);assert.ok(await test.evaluate("document.querySelector('button[role=combobox][aria-label=\"Replace an invocation (optional)\"]').getBoundingClientRect().height >= 44"),'Invocation replacement should have a normal touch-sized styled control');await field('select[aria-label="Replace an invocation (optional)"]','0');await test.click('Invocation: Fiendish Vigor',false);await field('select[aria-label="Replace a cantrip (optional)"]','0');await test.click('Minor Illusion',false);
  let saved=await finish(fixtures.warlock2);assert.ok(saved.characterData.classSpellSelections.class_c_warlock.chosenInvocations.includes('ct_invocation_fiendish_vigor'));
  saved=await reduce(fixtures.warlock2);assert.deepEqual(saved.characterData.classSpellSelections.class_c_warlock.chosenInvocations.slice().sort(),original.slice().sort());assert.deepEqual(saved.characterData.classSpellSelections.class_c_warlock.chosenCantrips.slice().sort(),oldCantrips.slice().sort());
 });
 await run('O6: Skill Expert excludes an overlapping skill, then saves, edits and reduces a valid replacement',async()=>{
   const id=fixtures.fighter;await levelup(id);await choices();await test.click('Take a Feat');await test.click('Skill Expert',false);
   await test.waitFor("[...document.querySelectorAll('button')].some(e=>e.innerText==='History')");
   const skillOptions=await test.evaluate("[...document.querySelectorAll('button')].find(e=>e.innerText==='History').parentElement.innerText");assert.ok(!skillOptions.includes('Athletics'),skillOptions);
   await test.click('Strength');await test.click('History');await test.click('Athletics');await test.click('Dagger');
   let saved=await finish(id);assert.deepEqual(saved.characterData.chosenFeatOptions['levelupfeat:4:f_acceptance_skill_expert:skill'],['History']);
   saved=await editSave(id);assert.ok(saved.characterData.proficiencies.skills.some(entry=>entry.name==='History'));
   saved=await reduce(id);assert.ok(!saved.characterData.chosenLevelUpFeats.some(entry=>entry.featId==='f_acceptance_skill_expert'));assert.ok(!saved.characterData.proficiencies.skills.some(entry=>entry.name==='History'));assert.ok(saved.characterData.proficiencies.skills.some(entry=>entry.name==='Athletics'));
 });
 await run('O4: repeated Lessons cannot save incomplete; one completed grant saves and is removed with its invocation',async()=>{
   const id=fixtures.warlock2,before=await test.api(`/api/me/characters/${id}`);
   await test.navigate(`/player/characters/${id}/edit`);await test.waitFor("document.body.innerText.includes('Edit Character') && !document.body.innerText.includes('Loading...')");await test.click('Spells',false);
   await test.click('Invocation: Armor of Shadows');await test.click('Invocation: Eldritch Mind');await test.click('Invocation: Lessons of the First Ones',false);await test.click('+');
   assert.match(await text(),/Complete the feat choices granted by your invocations/);await test.click('Save Changes');
   const unchanged=await test.api(`/api/me/characters/${id}`);assert.deepEqual(unchanged.characterData.characterBuild,before.characterData.characterBuild);
   await test.click('Alert');assert.match(await text(),/Complete the feat choices granted by your invocations/);
   await test.click('Invocation: Lessons of the First Ones',false);await test.click('Invocation: Armor of Shadows');await test.click('Save Changes');await test.waitFor(`location.pathname === '/player/characters/${id}'`);
   const saved=await test.api(`/api/me/characters/${id}`);assert.ok(saved.characterData.extraFeatIds.includes('f_alert'));
   await test.navigate(`/player/characters/${id}/edit`);await test.waitFor("document.body.innerText.includes('Edit Character') && !document.body.innerText.includes('Loading...')");await test.click('Spells',false);await test.click('Invocation: Lessons of the First Ones',false);await test.click('Invocation: Eldritch Mind');await test.click('Save Changes');await test.waitFor(`location.pathname === '/player/characters/${id}'`);
   const removed=await test.api(`/api/me/characters/${id}`);assert.ok(!removed.characterData.extraFeatIds.includes('f_alert'));
 });
 await run('O10: saved 5e Metamagic choices remain selected on Level Up without being chosen again',async()=>{
   const fixture=fixtures.metamagic;await levelup(fixture.id);await choices();await test.click('Improve Abilities');await test.click('STR',false);await test.click('STR',false);assert.match(await text(),/Ready to review and apply/);
   const saved=await finish(fixture.id);assert.deepEqual(saved.characterData.chosenFeatureChoices[fixture.key],fixture.selected);
 });
 await run('O12: secondary Constitution does not trigger repeated HP review on two editor saves',async()=>{
   const before=await test.api(`/api/me/characters/${fixtures.multiclass}`);
   for(let pass=0;pass<2;pass++){
     const after=await editSave(fixtures.multiclass);
     assert.equal(after.sheet.conScore,before.sheet.conScore);assert.equal(after.sheet.hpMax,before.sheet.hpMax);assert.equal(after.live.hpCurrent,before.live.hpCurrent);
   }
 });
 const subclasses=await promisify(execFile)(process.execPath,['--import','tsx',path.join(repo,'scripts/checks/character-browser-subclass-fixtures.mts'),test.origin,baselineFile],{cwd:repo,windowsHide:true});
 for(const fixture of JSON.parse(subclasses.stdout.trim().split('\n').at(-1)))await run(`O3: ${fixture.ruleset} ${fixture.subclass} creator capacity 10 -> 9 before editor`,async()=>{
   const before=await test.api(`/api/me/characters/${fixture.id}`);assert.equal(before.characterData.classSpellSelections[fixture.owner].chosenCantrips.length,3);
   const after=await reduce(fixture.id);assert.equal(after.characterData.classSpellSelections[fixture.owner].chosenCantrips.length,2);
   assert.equal(after.characterData.proficiencies.spells.length,2);
 });
 await run('O8: 156 additional characters load without duplicate rules requests or browser exceptions',async()=>{
   for(let offset=0;offset<156;offset+=12)await Promise.all(Array.from({length:Math.min(12,156-offset)},(_,index)=>test.api('/api/me/characters',{...baseline.sheet,name:`Chrome load ${offset+index}`,characterData:baseline.characterData})));
   for(let repeat=0;repeat<3;repeat++){
   const responseStart=test.responses.length;await test.navigate('/player/');await test.waitFor("document.body.innerText.includes('Chrome load 155')",30000);
   const loaded=await test.evaluate("[...new Set([...document.querySelectorAll('div')].map(e=>e.textContent.trim()).filter(name=>/^Chrome load [0-9]+$/.test(name)))]");
   assert.equal(loaded.length,156,'Not all seeded character cards rendered');
   let stable=0,previous=-1;for(let n=0;n<100 && stable<8;n++){await new Promise(resolve=>setTimeout(resolve,100));if(test.requests.length===previous)stable++;else stable=0;previous=test.requests.length}
   assert.ok(stable>=8,'The home-page requests did not settle');
   const rules=await test.evaluate("window.__beholdenRulesReads");
   assert.ok(rules.length>0,'No rules fetches were observed; deduplication was not exercised');
   assert.ok(test.responses.slice(responseStart).some(row=>row.response.status===200&&/\/api\/(?:compendium\/|spells\/|class-talents\/)/.test(row.response.url)),'No successful rules response was observed');
   const keys=rules.map(request=>`${request.method}:${request.url}:${request.body}`);
   assert.equal(new Set(keys).size,keys.length,`Duplicate rules fetches: ${keys.filter((key,index)=>keys.indexOf(key)!==index)}`);
   console.log(`O8 measured ${rules.length} rules requests for 156 added characters; no repeated query/body keys.`);
   }
 });
 await run('B12/B13: export portrait, interrupt upload, reselect the same file and finish without duplicates',async()=>{
  await test.navigate('/player/');await test.waitFor("document.body.innerText.includes('My Characters')");
  await test.evaluate(`(async()=>{const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;const ctx=canvas.getContext('2d');ctx.fillStyle='rgb(128,32,64)';ctx.fillRect(0,0,16,16);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const form=new FormData();form.append('image',blob,'portrait.png');const result=await fetch('/api/me/characters/${baselineId}/image',{method:'POST',headers:{'X-Beholden-CSRF':localStorage.getItem('beholden_csrf')},body:form});if(!result.ok)throw Error(await result.text());})()`);
  const downloads=path.join(test.directory,'portrait-export');await mkdir(downloads);await test.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await test.navigate('/player/');await test.waitFor("document.body.innerText.includes('Chrome Warlock baseline')");
  const previous=await test.api('/api/me/characters'),ids=new Set(previous.map(c=>c.id));
  await test.evaluate("(()=>{const menu=[...document.querySelectorAll('details')].find(e=>e.querySelector('summary[title=\"Character actions\"]')&&e.parentElement.parentElement.innerText.includes('Chrome Warlock baseline'));if(!menu)throw Error('Character actions not found');menu.querySelector('summary').click();menu.querySelector('button[title=\"Export character\"]').click();})()");
  let filename;for(let i=0;i<60&&!filename;i++){filename=(await readdir(downloads)).find(f=>f.endsWith('.json'));if(!filename)await new Promise(resolve=>setTimeout(resolve,100));}
  assert.ok(filename,'The browser did not download the export');
  // The .json name can appear while Chrome is still finishing the download. Wait until no partial
  // download remains and the size has stopped changing, then import a private copy: Chrome refuses
  // to read a selected file ("could not be read") if it changes after being chosen.
  const downloaded=path.join(downloads,filename);
  let lastSize=0, complete=false;
  for(let i=0;i<50;i++){
    const pending=(await readdir(downloads)).some(f=>f.endsWith('.crdownload'));
    const size=(await stat(downloaded).catch(error=>{
      if(error.code!=='ENOENT')throw error;
      return null;
    }))?.size ?? 0;
    if(!pending&&size>0&&size===lastSize){complete=true;break;}
    lastSize=pending?0:size;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(complete,'Chrome did not finish the character export download');
  const file=path.join(test.directory,'portrait-import.json');await copyFile(downloaded,file);
  const document=JSON.parse(await readFile(file,'utf8'));assert.ok(document.portrait?.base64);
  const dom=await test.call('DOM.getDocument');const input=await test.call('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'input[type=file]'});
  await test.call('Network.setBlockedURLs',{urls:[`${test.origin}/api/me/characters/*/image`]});
  try {
    await test.call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});await test.click('Import');await test.waitFor("document.body.innerText.includes('Retry this file')");
    const partial=(await test.api('/api/me/characters')).filter(c=>!ids.has(c.id));assert.equal(partial.length,1);
    await test.call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[]});await test.call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});
  } finally { await test.call('Network.setBlockedURLs',{urls:[]}); }
  await test.click('Import');await test.waitFor("document.body.innerText.includes('Character imported.')");
  assert.equal((await test.api('/api/me/characters')).filter(c=>!ids.has(c.id)).length,1,'Reselecting the export created a duplicate');
  const imported=(await test.api('/api/me/characters')).find(c=>!ids.has(c.id));assert.ok(imported?.sheet.imageUrl??imported?.imageUrl,'Imported portrait URL missing');
  const imageUrl=imported.sheet?.imageUrl??imported.imageUrl;
  const pixels=await test.evaluate(`(async()=>{const response=await fetch(${JSON.stringify(imageUrl)});const bitmap=await createImageBitmap(await response.blob());const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);return {width:bitmap.width,height:bitmap.height,pixel:[...ctx.getImageData(0,0,1,1).data]};})()`);
  assert.equal(pixels.width,16);assert.equal(pixels.height,16);for(const [index,value] of [128,32,64].entries())assert.ok(Math.abs(pixels.pixel[index]-value)<8,JSON.stringify(pixels));
 });
 await run('B13: image-labelled garbage and truncated PNGs are refused before creating any character',async()=>{
  const downloads=path.join(test.directory,'portrait-export'),name=(await readdir(downloads)).find(f=>f.endsWith('.json')),document=JSON.parse(await readFile(path.join(downloads,name),'utf8'));
  const before=(await test.api('/api/me/characters')).length;
  for(const [label,bytes] of [['garbage',Buffer.from('not an image')],['truncated',Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82])]]){
    const file=path.join(test.directory,`bad-portrait-${label}.json`);await writeFile(file,JSON.stringify({...document,portrait:{mimeType:'image/png',base64:bytes.toString('base64')}}));
    const dom=await test.call('DOM.getDocument'),input=await test.call('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'input[type=file]'});await test.call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});await test.click('Import');await test.waitFor("document.body.innerText.includes('not a readable supported image')");
    assert.equal((await test.api('/api/me/characters')).length,before,`${label} portrait created a character`);
  }
 });
 await run('B7: refreshing a DM campaign URL waits for campaign loading',async()=>{
  const campaign=await test.api('/api/campaigns',{name:'Chrome campaign refresh',ruleset:'5.5e'});
  await test.navigate(`/campaign/${campaign.id}`);
  await test.waitFor("document.body.innerText.includes('ADVENTURES (0)')");
  assert.equal(await test.evaluate("/ENCOUNTERS \\(0\\)|ADVENTURE NOTES \\(0\\)/.test(document.body.innerText)"), false);
  assert.equal(await test.evaluate('location.pathname'),`/campaign/${campaign.id}`);
 });
 await run('B10: Places overview and all four lists fit and align headers/rows at 1300px',async()=>{
  const binder=await test.api('/api/binders',{name:'Chrome Places layout',color:'#22c55e',currentDateText:'1',currentDateSort:1});
  await test.api(`/api/binders/${binder.id}/reference/continents`,{name:'A continent with a long descriptive record name',visibility:'public'});
  await test.call('Emulation.setDeviceMetricsOverride',{width:1300,height:900,deviceScaleFactor:1,mobile:false});
  await test.navigate(`/binder/${binder.id}/places`);await test.waitFor("document.querySelector('div[role=link]') !== null");
  const bounds=await test.evaluate("(()=>{const row=document.querySelector('div[role=link]'),cell=row.lastElementChild;return {row:row.getBoundingClientRect().right,cell:cell.getBoundingClientRect().right,overflow:row.scrollWidth-row.clientWidth}})()");
  assert.ok(bounds.cell<=bounds.row+1,JSON.stringify(bounds));assert.ok(bounds.overflow<=1,JSON.stringify(bounds));
  const routes=['continents','countries','locations','points-of-interest'];
  for(const type of routes){
    const name=`Chrome ${type} layout row`;
    await test.api(`/api/binders/${binder.id}/reference/${type}`,{name,description:'A deliberately long description '.repeat(12),visibility:'public'});
    await test.navigate(`/binder/${binder.id}/${type}`);
    await test.waitFor(`[...document.querySelectorAll('button')].some(b=>getComputedStyle(b).display==='grid'&&b.innerText.includes(${JSON.stringify(name)}))`);
    const layout=await test.evaluate(`(()=>{const row=[...document.querySelectorAll('button')].find(b=>getComputedStyle(b).display==='grid'&&b.innerText.includes(${JSON.stringify(name)})),header=row.parentElement.firstElementChild,rect=e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right});return {row:rect(row),header:rect(header),panel:rect(row.parentElement),headerOverflow:header.scrollWidth-header.clientWidth,rowOverflow:row.scrollWidth-row.clientWidth,headCells:[...header.children].map(rect),cells:[...row.children].map(rect),labelOverflow:header.lastElementChild.scrollWidth-header.lastElementChild.clientWidth};})()`);
    assert.equal(layout.headCells.length,layout.cells.length,type);
    assert.ok(layout.headerOverflow<=1&&layout.rowOverflow<=1&&layout.labelOverflow<=1,`${type}: ${JSON.stringify(layout)}`);
    assert.ok(layout.headCells.at(-1).right<=layout.panel.right+1,type);
    for(let i=0;i<layout.cells.length;i++)assert.ok(Math.abs(layout.cells[i].left-layout.headCells[i].left)<1,`${type} column ${i}: ${JSON.stringify(layout)}`);
  }
 });
 assert.deepEqual(test.exceptions,[],`Browser exceptions: ${test.exceptions}`);
 const failedReadUrls = Object.fromEntries([...new Set(test.responses.filter(row=>row.response.status>=400).map(row=>new URL(row.response.url).pathname))].map(url=>[url,test.responses.filter(row=>row.response.status>=400 && new URL(row.response.url).pathname===url).length]));
 const browserReport = { results, exceptions: test.exceptions, failedReadUrls };
 await mkdir(path.join(repo,'docs/testing'),{recursive:true});
 await writeFile(path.join(repo,'docs/testing/character-browser-acceptance-results.json'),JSON.stringify(browserReport,null,2)+'\n');
 console.log(JSON.stringify({results,exceptions:test.exceptions,failedReadUrls,failedReadCounts:Object.fromEntries([...new Set(test.responses.filter(row=>row.response.status>=400).map(row=>row.response.status))].map(status=>[status,test.responses.filter(row=>row.response.status===status).length]))},null,2));
 if(results.some(result=>!result.pass))process.exitCode=1;
} finally {await test.close()}
