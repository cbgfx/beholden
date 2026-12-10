// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildCharacterExportV2, CharacterExportV2Schema } from '@beholden/shared/domain/characterExport';
import { encodeCharacterPortrait, readCharacterExportPortrait, validateCharacterExportPortrait } from './characterPortraitTransfer';
import { PlayerHomeView } from './PlayerHomeView';
import { CharacterRow } from './PlayerHomeCharacterRow';
const h=vi.hoisted(()=>({api:vi.fn(),blob:vi.fn(),create:vi.fn(),fetch:vi.fn(),list:vi.fn(),decode:vi.fn()}));
vi.mock('@/services/api',()=>({api:h.api,apiBlob:h.blob,resolveAssetUrl:(s:string)=>s}));
vi.mock('@/services/actorApi',()=>({createMyCharacter:h.create,fetchMyCharacter:h.fetch,fetchMyCharacters:h.list}));
// The edit badge loads the character editor in the background.
vi.mock('@/ui/CharacterRequirementsBadge', () => ({ CharacterRequirementsBadge: () => null }));
vi.mock('@beholden/shared/i18n/useUiTranslation',()=>{const t=(s:string)=>s;return {useUiTranslation:()=>t,useUiMessages:()=>t};});
const hero={id:'hero',name:'Portrait',ruleset:'5e',className:'Fighter',species:'Human',level:1,hpMax:10,hpCurrent:7,ac:12,speed:30,strScore:10,dexScore:10,conScore:10,intScore:10,wisScore:10,chaScore:10,color:null,isActive:true,campaigns:[],characterData:{characterBuild:{version:1,classes:[{id:'fighter',classId:'fighter',className:'Fighter',level:1}],records:[],hpHistory:[],changes:[]}}};
const validPng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNoUHD4DwAD5AHgnw6DgQAAAABJRU5ErkJggg==';
afterEach(()=>vi.unstubAllGlobals());
const read=(blob:Blob)=>new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsText(blob);});
beforeEach(()=>{vi.clearAllMocks();h.decode.mockReset().mockResolvedValue({width:1,height:1,close:vi.fn()});vi.stubGlobal('createImageBitmap',h.decode);h.api.mockResolvedValue([]);h.list.mockResolvedValue([]);h.create.mockResolvedValue({id:'copy'});});
it('B12: portrait bytes survive JSON serialization, and older exports without portraits remain valid',async()=>{
 const portrait=await encodeCharacterPortrait(new Blob(['pixels'],{type:'image/png'}));
 const document={...buildCharacterExportV2(hero),portrait};const restored=readCharacterExportPortrait(CharacterExportV2Schema.parse(JSON.parse(JSON.stringify(document))))!;
 expect(await read(restored)).toBe('pixels');expect(restored.type).toBe('image/png');
 expect(readCharacterExportPortrait(buildCharacterExportV2(hero))).toBeNull();
 expect(()=>readCharacterExportPortrait({portrait:{mimeType:'image/svg+xml',base64:'AAAA'}})).toThrow();
});
it.each([true,false])('B12: the real export button includes a present portrait (%s)',async(withPortrait)=>{
 h.fetch.mockResolvedValue({...hero,imageUrl:withPortrait?'/character-images/hero.png':null});h.blob.mockResolvedValue(new Blob(['pixels'],{type:'image/png'}));
 let exported!:Blob;vi.stubGlobal('URL',class extends URL{static createObjectURL(blob:Blob){exported=blob;return 'blob:test';}static revokeObjectURL(){}});
 const anchor=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{await act(async()=>root.render(<MemoryRouter><CharacterRow ch={hero as never} onOpen={()=>{}} onRefresh={async()=>{}} onError={message=>{throw Error(message);}}/></MemoryRouter>));
 await act(async()=>host.querySelector<HTMLButtonElement>('button[title="Export character"]')!.click());
 await vi.waitFor(()=>expect(exported).toBeInstanceOf(Blob));
 const doc=JSON.parse(await read(exported));expect(Boolean(doc.portrait)).toBe(withPortrait);if(withPortrait)expect(await read(readCharacterExportPortrait(doc)!)).toBe('pixels');
 }finally{await act(async()=>root.unmount());host.remove();anchor.mockRestore();vi.unstubAllGlobals();}
});
it.each([false,true])('B13: retrying a failed portrait upload, including reselecting identical contents (%s), reuses the character',async(reselect)=>{
 const portrait={mimeType:'image/png' as const,base64:validPng};const doc={...buildCharacterExportV2(hero),portrait};
 let uploads=0;h.api.mockImplementation(async(url:string)=>{if(url.endsWith('/image')&&++uploads===1)throw new TypeError('Reply lost');return [];});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{await act(async()=>root.render(<MemoryRouter><PlayerHomeView/></MemoryRouter>));
 const file=new File(['json'],'character.json',{type:'application/json'});Object.defineProperty(file,'text',{value:async()=>JSON.stringify(doc)});
 await act(async()=>{const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{configurable:true,value:[file]});input.dispatchEvent(new Event('change',{bubbles:true}));});
 const submit=()=>act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Import selected character file"]')!.click());
 await submit();await vi.waitFor(()=>expect(host.textContent).toContain('Retry this file'));expect(h.create).toHaveBeenCalledTimes(1);
 if(reselect){const sameContents=new File(['json'],'reselected-copy.json',{type:'application/json',lastModified:123});Object.defineProperty(sameContents,'text',{value:async()=>JSON.stringify(doc)});await act(async()=>{const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{configurable:true,value:[sameContents]});input.dispatchEvent(new Event('change',{bubbles:true}));});}
 await submit();await vi.waitFor(()=>expect(host.textContent).toContain('Character imported.'));expect(h.create).toHaveBeenCalledTimes(1);expect(uploads).toBe(2);
 const portraitWrites=h.api.mock.calls.filter(([,init])=>init?.body instanceof FormData);
 expect(portraitWrites.map(([url])=>url)).toEqual(['/api/me/characters/copy/image','/api/me/characters/copy/image']);
 for(const [,init] of portraitWrites){
   expect(init.method).toBe('POST');
   const image=init.body.get('image') as File;
   expect(image.type).toBe('image/png');
   expect((await encodeCharacterPortrait(image)).base64).toBe(validPng);
 }
 }finally{await act(async()=>root.unmount());host.remove();}
});

it.each(['not-image','corrupt-png'])('B13: refuses %s bytes before creating a character',async(kind)=>{
 if(kind==='corrupt-png')h.decode.mockRejectedValueOnce(new Error('Image decode failed'));
 const portrait={mimeType:'image/png',base64:kind==='not-image'?btoa('Not actually an image'):validPng};const doc={...buildCharacterExportV2(hero),portrait};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{await act(async()=>root.render(<MemoryRouter><PlayerHomeView/></MemoryRouter>));
  const file=new File(['json'],'invalid-image.json',{type:'application/json'});Object.defineProperty(file,'text',{value:async()=>JSON.stringify(doc)});
  await act(async()=>{const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[file]});input.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Import selected character file"]')!.click());
  await vi.waitFor(()=>expect(host.textContent).toContain('not a readable supported image'));
  expect(h.create).not.toHaveBeenCalled();expect(h.api.mock.calls.some(([url])=>url.endsWith('/image'))).toBe(false);expect(host.textContent).not.toContain('Retry this file');
 }finally{await act(async()=>root.unmount());host.remove();}
});
it('B13: validates decoded image dimensions and closes the bitmap',async()=>{
 const close=vi.fn();h.decode.mockResolvedValueOnce({width:10000,height:10000,close});
 await expect(validateCharacterExportPortrait({portrait:{mimeType:'image/png',base64:validPng}})).rejects.toThrow('not a readable supported image');
 expect(close).toHaveBeenCalledOnce();
});
