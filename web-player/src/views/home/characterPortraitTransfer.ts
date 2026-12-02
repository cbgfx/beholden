import { CharacterExportPortraitSchema, type CharacterExportPortrait } from '@beholden/shared/domain/characterExport';

/** Embed image bytes, never a server URL that would break on another installation. */
export async function encodeCharacterPortrait(blob: Blob): Promise<CharacterExportPortrait> {
  if (blob.size > 10 * 1024 * 1024) throw new Error('Portrait is too large to include in the character export.');
  const data = await new Promise<string>((resolve,reject) => {
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error??new Error('Could not read portrait.'));reader.readAsDataURL(blob);
  });
  return CharacterExportPortraitSchema.parse({mimeType:blob.type.split(';')[0],base64:data.slice(data.indexOf(',')+1)});
}

export function readCharacterExportPortrait(document: unknown): File | null {
  if (!document || typeof document !== 'object' || !('portrait' in document) || document.portrait === undefined) return null;
  const portrait=CharacterExportPortraitSchema.parse(document.portrait);
  const binary=atob(portrait.base64),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
  const extension=portrait.mimeType.split('/')[1];
  return new File([bytes],`portrait.${extension}`,{type:portrait.mimeType});
}

/** Decode before creating a character: a valid MIME label/base64 string is not an image. */
export async function validateCharacterExportPortrait(document: unknown): Promise<File | null> {
  const file = readCharacterExportPortrait(document);
  if (!file) return null;
  const invalid = () => new Error('The portrait is not a readable supported image. Choose a corrected export before importing.');
  if (file.size > 10 * 1024 * 1024) throw new Error('The portrait exceeds the 10 MiB import limit.');
  const header = new Uint8Array(await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(invalid());
    reader.readAsArrayBuffer(file.slice(0, 12));
  }));
  const matches = (bytes: number[], offset = 0) => bytes.every((byte, index) => header[index + offset] === byte);
  const signatureMatches = file.type === 'image/png' ? matches([137,80,78,71,13,10,26,10])
    : file.type === 'image/jpeg' ? matches([255,216,255])
    : file.type === 'image/gif' ? matches([71,73,70,56]) && (header[4] === 55 || header[4] === 57) && header[5] === 97
    : file.type === 'image/webp' && matches([82,73,70,70]) && matches([87,69,66,80], 8);
  if (!signatureMatches) throw invalid();
  let decoded: { width: number; height: number; close?: () => void } | undefined;
  try {
    if (typeof createImageBitmap === 'function') decoded = await createImageBitmap(file);
    else {
      const url = URL.createObjectURL(file);
      try {
        decoded = await new Promise<{width:number;height:number}>((resolve,reject) => {
          const image = new Image();
          image.onload = () => resolve({width:image.naturalWidth,height:image.naturalHeight});
          image.onerror = () => reject(invalid());
          image.src = url;
        });
      } finally { URL.revokeObjectURL(url); }
    }
    if (decoded.width < 1 || decoded.height < 1 || decoded.width * decoded.height > 50_000_000) throw invalid();
    return file;
  } catch { throw invalid(); }
  finally { decoded?.close?.(); }
}
