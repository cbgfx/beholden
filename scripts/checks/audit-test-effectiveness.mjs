import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

// Deliberately mutate an isolated source copy. Never edit the working tree or open its data.
const repo = path.resolve(import.meta.dirname, '../..');
const outputArg = process.argv.indexOf('--output');
const reportPath = path.resolve(outputArg < 0 ? path.join(repo, 'docs/testing/test-effectiveness-results.json') : process.argv[outputArg + 1]);
// A run that stops halfway is written here, so that it never replaces the last complete report.
const incompletePath = path.join(repo, '.cache/test-effectiveness-incomplete.json');
let scratch;
const links = [];
const hash = value => createHash('sha256').update(value).digest('hex');
const groups = {
  builds: ['server', 'src/services/characterBuild.test.ts', 'src/services/characterBuildAcceptance.test.ts'],
  progression: ['web-player', 'src/views/level-up/levelUpRoundTrip.test.ts', 'src/views/level-up/LevelUpView.test.tsx', 'src/views/level-up/LevelUpUtils.test.ts'],
  treasure: ['server', 'src/routes/treasure/treasure.test.ts'],
  revisions: ['server', 'src/routes/characters/inventoryConflict.test.ts'],
  binder: ['web-dm', 'src/views/BinderView/ReferenceRecordModal.test.tsx'],
  portraits: ['web-player', 'src/views/home/characterPortraitTransfer.test.tsx'],
  picker: ['web-dm', 'src/components/SearchableSelect.test.tsx'],
  cache: ['web-player', 'src/services/compendiumReadCache.test.ts'],
  conversion: ['server', 'src/services/convertBetaCharacterBuild.test.ts'],
  deathSaves: ['server', 'src/routes/characters/sheetLiveState.test.ts'],
  dmCreation: ['web-dm', 'src/drawers/drawers/RenameDrawer.test.tsx', 'src/tests/integration/encounterCreation.test.tsx'],
  dmRolls: ['web-dm', 'src/views/CombatView/mobileCombatHeaders.test.tsx'],
  dmState: ['web-dm', 'src/store/reducer.test.ts', 'src/tests/integration/encounterCreation.test.tsx'],
  dmTurns: ['web-dm', 'src/views/CombatView/engine/CombatEngine.test.ts'],
  dmPersistence: ['web-dm', 'src/tests/integration/persistenceLifecycle.test.tsx'],
  dmFight: ['web-dm', 'src/views/CombatView/hooks/actions/useCombatFightActions.test.ts'],
  dmMortal: ['web-dm', 'src/views/BinderView/MortalWorkspace.test.tsx'],
  errors: ['server', 'src/tests/integration/serverLifecycleAndErrors.test.ts'],
};
const mutations = [];
const add = (id, target, before, after, group) => mutations.push({ id, target, before, after, group });
add('invocation-slot-undo', 'shared/src/domain/characterBuild.ts', 'const beforeRoots = kind === "invocation" ? previous.records.filter((record) => matches(record) && record.source.ownerId === advancing.id) : removed;', 'const beforeRoots = removed;', 'builds');
add('level-down-ability-score', 'shared/src/domain/characterBuildReduction.ts', '- Math.max(0, Number(bonus) || 0)', '- 0', 'progression');
add('level-down-sheet-feat', 'shared/src/domain/characterBuild.ts', 'const target = owner.level - 1;', 'next.records = next.records.filter(entry => entry.source.kind !== "sheet"); const target = owner.level - 1;', 'builds');
add('invocation-prerequisite-slots', 'shared/src/domain/characterBuildView.ts', 'index = available.findIndex((level) => level >= (record.source.classLevel ?? 1));', 'index = 0;', 'builds');
add('feat-score-cap', 'web-player/src/views/level-up/buildLevelUpPayload.ts', 'Math.min(feat ? abilityMaximums[ability] ?? 20 : 20, (baseScores[ability] ?? 10) + bonus)', '((baseScores[ability] ?? 10) + bonus)', 'progression');
add('feat-current-hp-growth', 'web-player/src/views/level-up/buildLevelUpPayload.ts', '+ recordedFeatHpBonus(nextEffects, nextLevel) - recordedFeatHpBonus(priorHpEffects, nextLevel - 1)', '+ 0', 'progression');
add('boon-fixed-score-cap', 'shared/src/domain/featAbilityCaps.ts', ', 30]', ', 20]', 'progression');
add('named-coin-recognition', 'shared/src/domain/items.ts', 'if (named) {', 'if (false && named) {', 'treasure');
add('party-currency-award', 'server/src/routes/treasure/award.ts', 'balance[code] += amount;', 'balance[code] += 0;', 'treasure');
add('treasure-edition', 'server/src/routes/treasure/award.ts', 'treasureRuleset(db, treasure.campaignId)', '"5.5e"', 'treasure');
add('character-revision-guard', 'server/src/routes/characters/updateRoute.ts', 'if (p.expectedCharacterRevision !== undefined && Number(ex.updatedAt) !== p.expectedCharacterRevision)', 'if (false && p.expectedCharacterRevision !== undefined && Number(ex.updatedAt) !== p.expectedCharacterRevision)', 'revisions');
add('inventory-revision-guard', 'server/src/routes/characters/updateRoute.ts', 'if (touchesInventory && inventoryRevOf(ex.characterData) !== p.expectedInventoryRev)', 'if (false && touchesInventory && inventoryRevOf(ex.characterData) !== p.expectedInventoryRev)', 'revisions');
add('binder-domain-deselection', 'web-dm/src/views/BinderView/useReferenceCreation.ts', 'await removeDeityDomain(binderId, record.id, id);', 'await Promise.resolve();', 'binder');
add('binder-leader-reset', 'web-dm/src/views/BinderView/useReferenceCreation.ts', 'else if (!characterId) draft.characterLeader = undefined;', 'else if (!characterId) {}', 'binder');
add('binder-retry-updated-fields', 'web-dm/src/views/BinderView/useReferenceCreation.ts', 'if (retrying) record = await updateBinderReference(binderId, type, record.id, fields);', 'if (false && retrying) record = await updateBinderReference(binderId, type, record.id, fields);', 'binder');
add('portrait-import-retry', 'web-player/src/views/home/PlayerHomeView.tsx', 'pendingImports.current.get(cleanText) ??', 'undefined ??', 'portraits');
add('portrait-content-validation', 'web-player/src/views/home/characterPortraitTransfer.ts', 'if (!file) return null;', 'if (!file) return null; return file;', 'portraits');
add('portrait-image-dimensions', 'web-player/src/views/home/characterPortraitTransfer.ts', 'decoded.width * decoded.height > 50_000_000', 'false', 'portraits');
add('exact-item-search-priority', 'web-dm/src/components/SearchableSelect.tsx', 'return name === cleanQuery ? 0 : name.startsWith(cleanQuery) ? 1 : 2;', 'return 2;', 'picker');
add('search-first-keystroke', 'web-dm/src/components/SearchableSelect.tsx', 'if (!open) setQuery(selected?.name ?? "");', 'setQuery(selected?.name ?? "");', 'picker');
add('account-cache-isolation', 'web-player/src/services/api.ts', 'if (scope !== sessionScope)', 'if (false)', 'cache');
add('conversion-refuses-overwrite', 'server/src/scripts/convertBetaServerBackup.ts', ' || fs.existsSync(output)', ' || false', 'conversion');

mutations.find(m => m.id==='conversion-refuses-overwrite').also=[['{ flag: "wx" }','{ flag: "w" }']];
add('portrait-upload-recipient', 'web-player/src/views/home/PlayerHomeView.tsx', '/api/me/characters/${attempt.id}/image', '/api/me/characters/wrong-character/image', 'portraits');
add('death-save-write-values', 'server/src/routes/characters/fieldPatchRoutes.ts', '.run(sheetCols.deathSavesSuccess, sheetCols.deathSavesFail, t, charId);', '.run(sheetCols.deathSavesFail, sheetCols.deathSavesSuccess, t, charId);', 'deathSaves');
add('death-save-write-dropped', 'server/src/routes/characters/fieldPatchRoutes.ts', '.run(sheetCols.deathSavesSuccess, sheetCols.deathSavesFail, t, charId);', '.run(0, 0, t, charId);', 'deathSaves');
add('real-server-error-status', 'server/src/server/createServer.ts', 'const requestedStatus = error?.status ?? error?.statusCode;', 'const requestedStatus = 500;', 'errors');
add('dm-encounter-create-dispatch', 'web-dm/src/drawers/drawers/RenameDrawer.tsx', 'dispatch({ type: "upsertEncounter", encounter });', 'void encounter;', 'dmCreation');
add('dm-encounter-adventure-scope', 'web-dm/src/drawers/drawers/RenameDrawer.tsx', ' && adventureScopeRef.current === d.adventureId', '', 'dmCreation');
add('dm-encounter-campaign-scope', 'web-dm/src/drawers/drawers/RenameDrawer.tsx', 'scopeRef.current === encounter.campaignId && ', '', 'dmCreation');
add('dm-roll-live-total', 'web-dm/src/views/CombatView/components/CombatDeltaControls.tsx', '{calculated ?? "\u2014"}', '{"wrong"}', 'dmRolls');
add('dm-roll-damage-total', 'web-dm/src/views/CombatView/components/CombatDeltaControls.tsx', 'if (calculated !== null) props.onApplyDamage(calculated);', 'props.onApplyDamage();', 'dmRolls');
// The damage callback occurs twice (button and Enter); mutate just the button anchor.
mutations.find(m => m.id === 'dm-roll-damage-total').before = 'if (calculated !== null) props.onApplyDamage(calculated);\n            if (!compact)';
mutations.find(m => m.id === 'dm-roll-damage-total').after = 'props.onApplyDamage();\n            if (!compact)';
add('dm-roll-heal-total', 'web-dm/src/views/CombatView/components/CombatDeltaControls.tsx', 'if (calculated !== null) props.onApplyHeal(calculated);', 'props.onApplyHeal();', 'dmRolls');
add('dm-roll-target-reroll', 'web-dm/src/views/CombatView/components/CombatDeltaControls.tsx', '}, [value]);', '}, [value, props.targetId]);', 'dmRolls');
add('dm-state-encounter-insert', 'web-dm/src/store/reducer.ts', 'encounters: [...state.encounters, action.encounter]', 'encounters: state.encounters', 'dmState');
add('dm-turn-downed-player', 'shared/src/domain/combatTurnOrder.ts', 'if (c.baseType === "player") return true;', 'if (c.baseType === "player") return false;', 'dmTurns');
add('dm-persistence-stale-write', 'web-dm/src/views/CombatView/hooks/useServerCombatState.ts', 'if (scope.current === current) apply({ round: next.round, activeCombatantId: next.activeId });', 'apply({ round: next.round, activeCombatantId: next.activeId });', 'dmPersistence');
add('dm-fight-completion-write', 'web-dm/src/views/CombatView/hooks/actions/useCombatFightActions.ts', 'await putEncounter(encounterId, { status: "Complete", combat: { round: 1, activeCombatantId: null } });', 'await Promise.resolve();', 'dmFight');
add('dm-mortal-direct-lookup', 'web-dm/src/views/BinderView/MortalWorkspace.tsx', 'props.recordId ? fetchBinderMortal(props.binderId, props.recordId).then((record) => [record]) : fetchBinderMortals(props.binderId, query)', 'fetchBinderMortals(props.binderId, query)', 'dmMortal');
const workspaceIndex = process.argv.indexOf('--workspace');
const workspace = workspaceIndex < 0 ? null : process.argv[workspaceIndex + 1];
if (workspace && !['shared', 'server', 'web-player', 'web-dm'].includes(workspace)) throw Error('Unknown workspace');
const onlyIndex=process.argv.indexOf('--only');
const requested=onlyIndex<0?null:process.argv[onlyIndex+1].split(',');
if(requested?.some(id=>!mutations.some(m=>m.id===id)))throw Error('Unknown mutation ID');
const selectedMutations=mutations.filter(m => (!requested || requested.includes(m.id)) && (!workspace || groups[m.group][0] === workspace));
if (!selectedMutations.length) throw Error("No mutations selected");
const previous=fs.existsSync(reportPath)?JSON.parse(fs.readFileSync(reportPath,'utf8')):{mutations:[],baselines:[]};

// Every fault must still find the line it changes. Check them all before the first test runs, and
// name every stale one at once.
const stale = [];
for (const mutation of mutations) {
  const filename = path.join(repo, mutation.target);
  let source = fs.existsSync(filename) ? fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n') : '';
  for (const [before, after] of [[mutation.before, mutation.after], ...(mutation.also ?? [])]) {
    const found = source.split(before).length - 1;
    if (found !== 1) stale.push(`${mutation.id}: found ${found} times in ${mutation.target}: ${before}`);
    source = source.replace(before, () => after);
  }
}
if (stale.length) throw Error('These faults no longer match the code. Update them here first:\n' + stale.join('\n'));

function inventoryAssertions() {
  const require=createRequire(import.meta.url);
  const ts=[repo,path.join(repo,'web-player'),path.join(repo,'server')].map(base=>{try{return require(require.resolve('typescript',{paths:[base]}));}catch{return null;}}).find(module=>typeof module?.createSourceFile==='function');
  if(!ts)throw Error('The installed dependencies do not expose a TypeScript parser API for the assertion inventory.');
  const result={files:0,declarations:0,schemaHelperAssertions:0,noAssertion:[],unawaited:[],repeatedExpressionCandidates:[],noProductionImport:[],mockReact:[],focusedOrDisabled:[]};
  function directory(folder) {
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})) {
      const filename=path.join(folder,entry.name);
      if(entry.isDirectory()){directory(filename);continue;}
      if(!/\.test\.tsx?$/.test(entry.name))continue;
      result.files++;
      const source=fs.readFileSync(filename,'utf8'),relative=path.relative(repo,filename).split(path.sep).join('/');
      const tree=ts.createSourceFile(filename,source,ts.ScriptTarget.Latest,true,entry.name.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
      if(!/(?:from\s*|import\s*\()["'](?:\.|@\/|@beholden\/)/.test(source))result.noProductionImport.push(relative);
      if(/(?:vi|jest)\.mock\(["']react["']/.test(source))result.mockReact.push(relative);
      if(/\b(?:it|test|describe)\.(?:only|skip|todo)\b/.test(source))result.focusedOrDisabled.push(relative);
      const location=(node,code)=>({file:relative,line:tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1,code:code?.slice(0,180)});
      function visit(node) {
        if(ts.isExpressionStatement(node)&&!ts.isAwaitExpression(node.expression)) {
          const text=node.expression.getText(tree);
          if(/\bassert\.(?:rejects|doesNotReject)\s*\(|\.(?:rejects|resolves)\./.test(text)&&!text.includes('await '))result.unawaited.push(location(node,text));
        }
        if(ts.isCallExpression(node)) {
          let called=node.expression;
          while(ts.isCallExpression(called))called=called.expression;
          while(ts.isPropertyAccessExpression(called))called=called.expression;
          if(['test','it'].includes(called.getText(tree))) {
            const callback=node.arguments.find(arg=>ts.isArrowFunction(arg)||ts.isFunctionExpression(arg));
            if(callback){result.declarations++;const body=callback.body.getText(tree);if(!/\b(expect|assert)\b/.test(body)){if(/\b(passes|fails)\s*\(/.test(body))result.schemaHelperAssertions++;else result.noAssertion.push(location(node,node.arguments[0]?.getText(tree)));}}
          }
          if(ts.isPropertyAccessExpression(node.expression)) {
            const method=node.expression.name.text;
            if(['equal','strictEqual','deepEqual','deepStrictEqual'].includes(method)&&node.arguments.length>1&&node.arguments[0].getText(tree)===node.arguments[1].getText(tree))result.repeatedExpressionCandidates.push(location(node,node.getText(tree)));
            if(['toEqual','toStrictEqual','toBe'].includes(method)){
              const call=node.expression.expression;
              if(ts.isCallExpression(call)&&call.expression.getText(tree)==='expect'&&call.arguments.length===1&&node.arguments.length===1&&call.arguments[0].getText(tree)===node.arguments[0].getText(tree))result.repeatedExpressionCandidates.push(location(node,node.getText(tree)));
            }
          }
        }
        ts.forEachChild(node,visit);
      }
      visit(tree);
    }
  }
  for(const name of workspace ? [workspace] : ['shared','server','web-player','web-dm'])directory(path.join(repo,name,'src'));
  return result;
}

const originals = new Map([...new Set(selectedMutations.map(m => m.target))].map(target => [target, hash(fs.readFileSync(path.join(repo, target)))]));
const report = { auditVersion: 1, complete: false, nodeVersion: process.version, inventory: inventoryAssertions(), mutations: requested ? previous.mutations.filter(m=>!requested.includes(m.id)) : [], baselines: requested ? previous.baselines : [], originalSourcesUnchanged: false };
scratch=fs.mkdtempSync(path.join(os.tmpdir(), 'beholden-test-audit-'));
function link(target, destination) { fs.mkdirSync(path.dirname(destination), {recursive:true}); fs.symlinkSync(target, destination, 'junction'); links.push(destination); }
function copySources() {
  for (const root of ['shared', 'server', 'web-player', 'web-dm', 'scripts']) {
    const source = path.join(repo, root);
    fs.cpSync(source, path.join(scratch, root), {recursive:true, filter: filename => {
      const parts = path.relative(source, filename).split(path.sep);
      return !parts.some(p => ['node_modules', 'dist', 'data', 'backups', 'logs', '.cache', '.git'].includes(p) || p.startsWith('.env') || /\.(db|sqlite|zip)$/i.test(p));
    }});
  }
  for (const name of ['package.json','package-lock.json','eslint.config.cjs','LICENSE','NOTICE','THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(repo,name),path.join(scratch,name));
  const workspaces = new Map(['shared','server','web-player','web-dm'].map(dir => [JSON.parse(fs.readFileSync(path.join(repo,dir,'package.json'))).name, path.join(scratch,dir)]));
  function linkDependencies(source, destination) {
    if (!fs.existsSync(source)) return;
    for (const entry of fs.readdirSync(source,{withFileTypes:true})) {
      if ((!entry.isDirectory() && !entry.isSymbolicLink()) || (entry.name.startsWith('.') && entry.name!=='.bin')) continue;
      if (entry.name.startsWith('@')) {
        for (const child of fs.readdirSync(path.join(source,entry.name))) {
          const name = `${entry.name}/${child}`;
          link(workspaces.get(name) ?? path.join(source,name),path.join(destination,name));
        }
      } else link(workspaces.get(entry.name) ?? path.join(source,entry.name),path.join(destination,entry.name));
    }
  }
  linkDependencies(path.join(repo,'node_modules'),path.join(scratch,'node_modules'));
  for (const workspace of ['shared','server','web-player','web-dm'])
    linkDependencies(path.join(repo,workspace,'node_modules'),path.join(scratch,workspace,'node_modules'));
}
function run(group) {
  const [workspace,...files] = groups[group];
  const args = workspace === 'server' ? ['--import','tsx','--test',...files] : [path.join(repo,'node_modules/vitest/vitest.mjs'),'run','--configLoader','native',...files];
  const result = spawnSync(process.execPath,args,{cwd:path.join(scratch,workspace),encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,windowsHide:true,env:{...process.env,NODE_ENV:'test',INIT_CWD:scratch}});
  return {status:result.status,output:result.stdout+'\n'+result.stderr,error:result.error?.message};
}
try {
  copySources();
  console.log(`Auditing ${selectedMutations.length} faults in an isolated copy (no real data).`);
  const verified = new Set();
  for (const mutation of selectedMutations) {
    if (!verified.has(mutation.group)) {
      const baseline=run(mutation.group);
      const count=baseline.output.match(/(?:tests\s+(\d+)|Tests\s+(\d+) passed)/);
      report.baselines.push({group:mutation.group,files:groups[mutation.group].slice(1),passed:baseline.status===0,tests:count?Number(count[1]??count[2]):null});
      if (baseline.status!==0) throw new Error(`Baseline failed for ${mutation.group}: ${baseline.output.slice(-5000)}`);
      verified.add(mutation.group);
    }
    const filename=path.join(scratch,mutation.target),original=fs.readFileSync(filename,'utf8').replace(/\r\n/g, '\n');
    if (original.split(mutation.before).length!==2) throw new Error(`Expected one anchor for ${mutation.id}`);
    let result;
    try {
      let changed=original.replace(mutation.before,mutation.after);
      for(const [before,after] of mutation.also??[]){if(changed.split(before).length!==2)throw Error(`Expected one secondary anchor for ${mutation.id}`);changed=changed.replace(before,after);}
      fs.writeFileSync(filename,changed);result=run(mutation.group);
    }
    finally {fs.writeFileSync(filename,original);}
    const assertionFailed = /AssertionError|ERR_ASSERTION/.test(result.output);
    const brokenEnvironment = (!assertionFailed && /Cannot find module|ERR_MODULE_NOT_FOUND|Transform failed|SyntaxError|No test files found/.test(result.output)) || result.status===null;
    const detected=result.status!==0 && assertionFailed && !brokenEnvironment;
    const outcome=detected?'detected':result.status===0?'survived':'inconclusive';
    const failures=result.output.split(/\r?\n/).filter(line=>/FAIL |\u2716 |\u00d7 |AssertionError|ERR_ASSERTION/.test(line)).slice(0,6);
    const old=previous.mutations.find(m=>m.id===mutation.id);
    report.mutations.push({...(old?{initialOutcome:old.initialOutcome??old.outcome}:{}),id:mutation.id,target:mutation.target,group:mutation.group,outcome,failures,...(mutation.id==='conversion-refuses-overwrite'?{initialOutcome:'equivalent',initialNotes:'The first experiment removed only one guard; exclusive file creation still prevented overwrite. The final mutation disables both protections.'}:{}),...result.error?{error:result.error}:{}});
    console.log(`${outcome.toUpperCase()} ${mutation.id}`);
  }
} finally {
  report.sourceHashes=Object.fromEntries(originals);
  report.originalSourcesUnchanged=[...originals].every(([filename,digest])=>hash(fs.readFileSync(path.join(repo,filename)))===digest);
  // Complete means every fault of the whole list is in it, not only the ones asked for this time.
  report.complete=mutations.every(m=>report.mutations.some(entry=>entry.id===m.id));
  const target=report.complete||outputArg>=0?reportPath:incompletePath;
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');
  if(target===incompletePath)console.log(`Not every fault was run. Written to ${target}; the last complete report is kept.`);
  for (const destination of links.reverse()) {try {fs.unlinkSync(destination);} catch {fs.rmdirSync(destination);}}
  if (path.dirname(scratch)!==os.tmpdir() || !path.basename(scratch).startsWith('beholden-test-audit-')) throw Error('Unsafe scratch cleanup path');
  fs.rmSync(scratch,{recursive:true,force:true});
  if (!report.originalSourcesUnchanged) throw Error('Working-tree source changed during the audit.');
}

if(report.mutations.some(m=>m.outcome!=="detected"))process.exitCode=2;
