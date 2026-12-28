import {progressKey} from './core'

export type Video={id:string,badge?:string,historyCid?:string,progress?:number,viewed?:number,title:string,author:string,description:string,views:number,seconds:number,cover:string|null}
export type Recent=Video&{cid:string,position:number,part:number,updated:number}
type Invoke=<T>(cmd:string,args?:object)=>Promise<T>
export const invoke=(window as Window & {__TAURI__?:{core:{invoke:Invoke}}}).__TAURI__?.core.invoke

export function remember(profile:string,item:Video,cid:string,part:number,seconds:number,position:number){
  try{
    const k=progressKey(profile,item.id,'card')
    if(!position)localStorage.removeItem(k)
    else localStorage.setItem(k,JSON.stringify({...item,cid,position,part,seconds,updated:Date.now()}))
  }catch{/* Playback works even when WebView storage is unavailable. */}
}

export function recent(profile:string,known:Video[]){
  const prefix=progressKey(profile,'','').slice(0,-1)
  const found:Recent[]=[]
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i)!
    if(!k.startsWith(prefix)||!k.endsWith(':last'))continue
    const id=k.slice(prefix.length,-5)
    const cid=localStorage.getItem(k)
    if(!cid||!/^(BV[a-zA-Z0-9]+|ss[0-9]+)$/.test(id))continue
    const position=Number(localStorage.getItem(progressKey(profile,id,cid)))
    if(!Number.isFinite(position)||position<15)continue
    let saved:Recent|undefined
    try{saved=JSON.parse(localStorage.getItem(progressKey(profile,id,'card'))||'null')}catch{}
    const card=saved?.id===id&&saved.cid===cid?saved:known.find(v=>v.id===id)
    found.push({title:id,cover:null,seconds:0,views:0,author:'',description:'',part:0,updated:0,...card,id,cid,position})
  }
  return found.sort((a,b)=>b.updated-a.updated)
}
