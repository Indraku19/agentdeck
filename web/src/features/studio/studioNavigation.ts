import { productText } from "../../lib/productLanguage";
export type StudioLocation = { view: string; divisionId?: string; initiativeId?: string; recordId?: string; resultId?: string; sourceMessageId?: string };
export function studioHash(projectId: string, location: StudioLocation) {
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(location))if(key!=='view'&&value)params.set(key,value);
  return `#/projects/${encodeURIComponent(projectId)}/studio/${encodeURIComponent(location.view)}${params.size?'?'+params:''}`;
}
export function parseStudioHash(hash:string): {projectId:string;location:StudioLocation}|null {
  const match=hash.match(/^#\/projects\/([^/]+)\/studio\/([^?]+)(?:\?(.*))?$/);if(!match)return null;
  try{const params=new URLSearchParams(match[3]);return {projectId:decodeURIComponent(match[1]),location:{view:decodeURIComponent(match[2]),...Object.fromEntries(['divisionId','initiativeId','recordId','resultId','sourceMessageId'].filter(k=>params.has(k)).map(k=>[k,params.get(k)!]))}};}catch{return null;}
}
// Keep stored language preferences compatible; product UI is English.
export const studioText = (_language: string) => productText;
