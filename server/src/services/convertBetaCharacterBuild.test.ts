import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { unzipSync, zipSync } from "fflate";
import { convertBetaCharacterBuild } from "./convertBetaCharacterBuild.js";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";

function setup(filename = ":memory:") {
  const db = new Database(filename);
  db.exec("CREATE TABLE compendium_classes (id TEXT,ruleset TEXT,name TEXT,data_json TEXT); CREATE TABLE compendium_feats (id TEXT,ruleset TEXT,name TEXT,data_json TEXT); CREATE TABLE compendium_class_talents (id TEXT,ruleset TEXT,name TEXT,kind TEXT,data_json TEXT)");
  db.prepare("INSERT INTO compendium_classes VALUES ('barbarian','5e','Barbarian',?)").run(JSON.stringify({ id: "barbarian", name: "Barbarian", levels: [] }));
  return db;
}
const character = () => ({ name: "Beta", ruleset: "5e", level: 3, hpMax: 19, hpCurrent: 9,
  characterData: { age: 30, gender: "male", classes: [{ id: "barbarian", classId: "barbarian", className: "Barbarian", level: 3 }],
    inventory: [{ id: "sword", name: "Sword" }], playerNotes: "Keep this", proficiencies: { armor: [{ name: "Light Armor", source: "Barbarian" }] } } });

test("offline conversion keeps live data and exact totals without inventing old rolls or acquisition order", () => {
  const db = setup();
  try {
    const input = character(), before = JSON.stringify(input);
    const result = convertBetaCharacterBuild(db, input);
    assert.equal(result.ok, true, JSON.stringify(result)); if (!result.ok) return;
    assert.equal(JSON.stringify(input), before);
    assert.equal(result.character.hpMax, 19); assert.equal(result.character.hpCurrent, 9);
    const stored = result.character.characterData;
    assert.deepEqual(stored.inventory, input.characterData.inventory); assert.equal(stored.playerNotes, "Keep this");
    assert.equal("proficiencies" in stored, false); assert.equal("classes" in stored, false);
    assert.deepEqual(stored.characterBuild.hpHistory.map((entry: any) => [entry.hpMethod, entry.hitDieResult, entry.baseHpMaxAfter]), [["manual", null, 19]]);
    assert.ok(stored.characterBuild.records.every((record: any) => !record.acquiredAt));
    assert.equal(projectCharacterBuild(stored).proficiencies.armor[0].classEntryId, "barbarian");
    assert.ok(result.warnings.length);
  } finally { db.close(); }
});

test("unidentified grants and missing option choices require rebuilding or explicit overrides", () => {
  const db = setup();
  try {
    const input = character(); input.characterData.proficiencies.armor[0]!.source = "Unknown";
    const result = convertBetaCharacterBuild(db, input);
    assert.equal(result.ok, false); if (!result.ok) assert.match(result.issues.join(" "), /Confirm the source/);
    const fixed = convertBetaCharacterBuild(db, input, { proficiencies: { armor: [{ name: "Light Armor", source: "Barbarian", classEntryId: "barbarian", sourceKey: "class:barbarian" }] } });
    assert.equal(fixed.ok, true, JSON.stringify(fixed));
  } finally { db.close(); }
});

test("species trait labels and uniquely owned weapon masteries convert, while ambiguous masteries require a choice",()=>{
  const db=setup();
  try {
    db.exec("CREATE TABLE compendium_races (id TEXT,ruleset TEXT,name TEXT,data_json TEXT)");
    db.prepare("INSERT INTO compendium_races VALUES ('dwarf','5e','Dwarf',?)").run(JSON.stringify({traits:[{name:"Languages"},{name:"Dwarven Combat Training"}]}));
    const mastery={id:"mastery",name:"Weapon Mastery",choices:[{kind:"weapon_mastery",known:{1:2}}]};
    db.prepare("UPDATE compendium_classes SET data_json=?").run(JSON.stringify({id:"barbarian",name:"Barbarian",levels:[{level:1,features:[mastery]}]}));
    const input={...character(),characterData:{...character().characterData,raceId:"dwarf",proficiencies:{languages:[{name:"Dwarvish",source:"Languages"}],weapons:[{name:"Battleaxe",source:"Dwarven Combat Training"}],weaponMasteries:["Rapier"]}}};
    const converted=convertBetaCharacterBuild(db,input);assert.equal(converted.ok,true,JSON.stringify(converted));if(!converted.ok)return;
    const read=projectCharacterBuild(converted.character.characterData);
    assert.equal(read.proficiencies.languages[0].sourceKind,"species");assert.equal(read.proficiencies.weapons[0].sourceKind,"species");assert.deepEqual(read.proficiencies.weaponMasteries,["Rapier"]);
    db.prepare("INSERT INTO compendium_classes VALUES ('fighter','5e','Fighter',?)").run(JSON.stringify({id:"fighter",name:"Fighter",levels:[{level:1,features:[mastery]}]}));
    const ambiguous=convertBetaCharacterBuild(db,{...input,characterData:{...input.characterData,classes:[{...input.characterData.classes[0],level:2},{id:"fighter",classId:"fighter",className:"Fighter",level:1}]}});
    assert.equal(ambiguous.ok,false);
  } finally {db.close();}
});

test("CLI writes a separate ZIP, preserves assets and originals, and writes nothing on partial failure", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "beholden-build-convert-"));
  const database = path.join(directory, "compendium.sqlite"), input = path.join(directory, "original.zip"), output = path.join(directory, "converted.zip");
  const db = setup(database); db.close();
  const asset = new Uint8Array([0, 255, 13, 42]);
  const pack = (bad = false) => zipSync({ "hero/character.json": Buffer.from(JSON.stringify({ version: 2, character: character() })), "hero/image.png": asset,
    ...(bad ? { "bad.json": Buffer.from(JSON.stringify({ character: { ...character(), characterData: { ...character().characterData, chosenOptionals: ["Unknown style"] } } })) } : {}) });
  const run = (destination: string) => spawnSync(process.execPath, ["--import", "tsx", fileURLToPath(new URL("../scripts/convertBetaCharacters.ts", import.meta.url)), "--input", path.basename(input), "--output", path.basename(destination), "--compendium-db", path.basename(database)], { encoding: "utf8", env:{...process.env,INIT_CWD:directory} });
  const hash = (filename: string) => createHash("sha256").update(fs.readFileSync(filename)).digest("hex");
  try {
    fs.writeFileSync(input, pack()); const beforeInput = hash(input), beforeDatabase = hash(database);
    const converted = run(output); assert.equal(converted.status, 0, converted.stdout + converted.stderr);
    assert.equal(hash(input), beforeInput); assert.equal(hash(database), beforeDatabase);
    const files = unzipSync(fs.readFileSync(output)); assert.deepEqual(files["hero/image.png"], asset);
    assert.equal(JSON.parse(Buffer.from(files["hero/character.json"]!).toString()).character.characterData.characterBuild.version, 1);
    const outputHash = hash(output), overwrite = run(output); assert.notEqual(overwrite.status, 0); assert.equal(hash(output), outputHash);
    fs.writeFileSync(input, pack(true)); const failedOutput = path.join(directory, "failed.zip");
    const failed = run(failedOutput); assert.equal(failed.status, 2, failed.stdout + failed.stderr); assert.equal(fs.existsSync(failedOutput), false);
    assert.equal(hash(database), beforeDatabase);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test("offline conversion ties feat grants to advancement feats, not independent sheet grants", () => {
  const db = setup();
  try {
    db.prepare("UPDATE compendium_classes SET data_json=?").run(JSON.stringify({ id: 'barbarian', name: 'Barbarian', levels: [{ level: 4, abilityScoreImprovement: true }] }));
    db.prepare("INSERT INTO compendium_feats VALUES ('fey','5e','Fey Touched',?)").run(JSON.stringify({ id: 'fey', name: 'Fey Touched', mechanics: {} }));
    const input = { ...character(), level: 4, characterData: { ...character().characterData,
      classes: [{ id: 'barbarian', classId: 'barbarian', className: 'Barbarian', level: 4 }],
      chosenLevelUpFeats: [{ level: 4, classLevel: 4, classEntryId: 'barbarian', type: 'feat', featId: 'fey', abilityBonuses: {} }],
      proficiencies: { spells: [{ name: 'Misty Step', source: 'Fey Touched' }] } } };
    const result = convertBetaCharacterBuild(db, input);
    assert.equal(result.ok, true, JSON.stringify(result)); if (!result.ok) return;
    const records = result.character.characterData.characterBuild.records;
    const spell = records.find((r: any) => r.kind === 'proficiency' && r.value?.category === 'spells' && r.value.entry?.name === 'Misty Step');
    assert.ok(spell?.parentId);
    assert.equal(spell.source.kind, 'class');
    assert.equal(spell.source.classLevel, 4);
  } finally { db.close(); }
});

test("full-server ZIP conversion preserves all other rows, assets and originals and refuses partial output", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'beholden-full-backup-test-'));
  const database = path.join(directory, 'source.db'), input = path.join(directory, 'backup.zip'), output = path.join(directory, 'backup-converted.zip');
  const db = setup(database);
  db.exec(`CREATE TABLE user_characters (id TEXT PRIMARY KEY, user_id TEXT, name TEXT, ruleset TEXT, class_name TEXT, level INTEGER, hp_max INTEGER, hp_current INTEGER, con_score INTEGER, character_data_json TEXT);
    CREATE TABLE retained (id TEXT, notes TEXT); INSERT INTO retained VALUES ('campaign', 'Keep linked records');`);
  const hero = character();
  db.prepare('INSERT INTO user_characters VALUES (?,?,?,?,?,?,?,?,?,?)').run('hero','owner',hero.name,'5e','Barbarian',3,19,9,10,JSON.stringify(hero.characterData));
  db.close();
  const asset = new Uint8Array([0, 255, 7, 11]);
  const pack = () => fs.writeFileSync(input, zipSync({ 'beholden.db': fs.readFileSync(database), 'character-images/hero.png': asset }));
  const run = () => spawnSync(process.execPath, ['--import','tsx',fileURLToPath(new URL('../scripts/convertBetaServerBackup.ts',import.meta.url)),'--input',path.basename(input)], {encoding:'utf8',env:{...process.env,INIT_CWD:directory}});
  try {
    pack(); const original = fs.readFileSync(input);
    const result = run(); assert.equal(result.status,0,result.stdout+result.stderr);
    assert.deepEqual(fs.readFileSync(input),original);
    const files = unzipSync(fs.readFileSync(output)); assert.deepEqual(files['character-images/hero.png'],asset);
    const restoredPath=path.join(directory,'restored.db'); fs.writeFileSync(restoredPath,files['beholden.db']!);
    const restored = new Database(restoredPath);
    try {
      assert.deepEqual(restored.prepare('SELECT * FROM retained').all(),[{id:'campaign',notes:'Keep linked records'}]);
      const row=restored.prepare('SELECT * FROM user_characters').get() as any;
      assert.equal(row.id,'hero'); assert.equal(row.user_id,'owner'); assert.equal(row.hp_current,9);
      assert.equal(JSON.parse(row.character_data_json).characterBuild.version,1);
    } finally { restored.close(); }
    const written=fs.readFileSync(output); assert.notEqual(run().status,0); assert.deepEqual(fs.readFileSync(output),written);
    fs.unlinkSync(output);
    const broken=new Database(database); broken.prepare('UPDATE user_characters SET character_data_json=?').run(JSON.stringify({...hero.characterData,proficiencies:{armor:[{name:'Light Armor',source:'Unknown'}]}}));broken.close();pack();
    const refused=run();assert.equal(refused.status,2,refused.stdout+refused.stderr);assert.equal(fs.existsSync(output),false);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});

