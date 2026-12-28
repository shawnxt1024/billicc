import React,{useEffect,useRef,useState} from 'react'
import {pageStep,action,clockTime,gridMove,pageEntry,pageSize} from './core'
import {invoke,type Video} from './library'
import Watch from './Watch'

export const feeds={following:'关注动态',folders:'我的收藏',history:'历史记录'}
type Mode=keyof typeof feeds
type Folder={id:string,title:string,count:number}
type Batch={items:Video[],folders:Folder[],next:string}
type Props={mode:Mode,account:string,login:()=>void,back:()=>void,returnLabel?:string}

export default function Personal({mode,account,login,back,returnLabel='菜单'}:Props){
  const [folders,list]=useState<Folder[]>([])
  const [folder,enter]=useState<Folder>()
  const [items,setItems]=useState<Video[]>([])
  const [cursor,setCursor]=useState('')
  const [page,setPage]=useState(0)
  const [slot,select]=useState(0)
  const [toolbar,top]=useState(false)
  const [detail,show]=useState<Video>()
  const [busy,wait]=useState(false)
  const [note,say]=useState('')
  const [error,fail]=useState(false)
  const active=useRef<HTMLButtonElement>(null)
  const sequence=useRef(0)
  const saved=useRef([0,0])
  const directory=mode==='folders'&&!folder
  const entries=directory?folders:items
  const visible=entries.slice(page*pageSize,(page+1)*pageSize)
  const more=entries.length>(page+1)*pageSize||!!cursor
  const guest=!account||account==='待恢复'
  const title=folder?.title||feeds[mode]

  function entryKey(v:Video|Folder){
    return mode==='history'&&'historyCid' in v?v.id+':'+v.historyCid:v.id
  }
  async function load(append=false){
    const id=++sequence.current
    wait(true)
    say('')
    fail(false)
    top(false)
    try{
      const result=await invoke!<Batch>('personal',{kind:folder?'favorites':mode,cursor:append?cursor:'',folder:folder?.id||''})
      if(id!==sequence.current)return
      const merged=Array.from(new Map([...(append?items:[]),...result.items].map(v=>[entryKey(v),v])).values())
      if(directory)list(result.folders)
      else setItems(merged)
      setCursor(result.next)
      const count=directory?result.folders.length:merged.length
      if(!append){setPage(0);select(0)}
      else if(count>(page+1)*pageSize){
        select(pageEntry(slot,count-(page+1)*pageSize,true))
        setPage(page+1)
      }
      if(!count)say(result.next?'本批没有可播放视频':mode==='history'?'暂无观看历史':'暂无内容')
      else if(append&&count===items.length)say(result.next?'未找到新视频，继续向右加载':'已到最后一页')
    }catch(e){
      if(id!==sequence.current)return
      fail(true)
      say(e==='expired'||e==='login'?'登录已失效，请重新登录':e==='limited'?'平台暂时限制访问':'加载失败，请稍后重试')
    }finally{if(id===sequence.current)wait(false)}
  }
  useEffect(()=>{
    if(!guest)void load()
    return ()=>{sequence.current++}
  },[])
  function leave(){
    sequence.current++
    if(!folder){back();return}
    enter(undefined)
    setItems([])
    setCursor('')
    setPage(saved.current[0])
    select(saved.current[1])
    top(false)
    wait(false)
    fail(false)
    say('')
  }
  function choose(i:number){
    if(busy)return
    top(false)
    select(i)
    if(directory){
      saved.current=[page,i]
      const chosen=folders[page*pageSize+i]
      enter(chosen)
      setPage(0)
      select(0)
      setCursor('')
      say('')
    }else show(items[page*pageSize+i])
  }
  useEffect(()=>{
    if(folder)void load()
  },[folder])
  function turn(delta:number){
    if(busy||page+delta<0)return
    const count=entries.length-(page+delta)*pageSize
    if(delta===1&&cursor&&count<pageSize){void load(true);return}
    if(count<=0)return
    top(false)
    setPage(page+delta)
    select(pageEntry(slot,Math.min(count,pageSize),delta>0))
  }
  const empty=!visible.length
  const button=guest?(account?'恢复账号':'扫码登录'):empty&&cursor?'继续加载':error?'重试':'刷新'
  function run(){
    if(guest){login();return}
    if(!busy)void load(!!cursor&&(empty||error))
  }
  useEffect(()=>{active.current?.focus()},[busy,page,slot,toolbar,detail,folder,empty])
  useEffect(()=>{
    if(detail)return
    function press(e:KeyboardEvent){
      if(e.altKey||e.ctrlKey||e.metaKey)return
      const delta=pageStep(e)
      if(delta){if(!empty)turn(delta);return}
      const k=action(e.key,e.repeat)
      if(!k)return
      if(k==='back'){if(toolbar)top(false);else leave();return}
      if(busy)return
      if(empty||toolbar){
        if(k==='ok')run()
        else if(k==='down')top(false)
        return
      }
      if(k==='ok'){choose(slot);return}
      if(k==='up'&&slot<4){top(true);return}
      const i=gridMove(slot,visible.length,k,4,true)
      if(i!==slot)select(i)
      else if(k==='left')turn(-1)
      else if(k==='right')turn(1)
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  if(detail)return <Watch item={detail} back={()=>show(undefined)}/>
  return <section className="browse">
    <div className="pager">
      <b>{title}　/　{page+1}</b>
      <small role="status">{busy?'正在加载…':note}</small>
      {!empty&&<>
        <button disabled={busy||!page} onClick={()=>turn(-1)}>上一页</button>
        <button disabled={busy||!more} onClick={()=>turn(1)}>下一页</button>
        <button disabled={busy} ref={toolbar?active:null} onClick={run}>{button}</button>
      </>}
      <button onClick={leave}>{folder?'返回收藏夹':'返回'+returnLabel}</button>
    </div>
    {empty?<article>
      <h2>{guest?'登录后查看'+title:busy?'正在加载…':note}</h2>
      {!busy&&<button ref={active} onClick={run}>{button}</button>}
    </article>:<div className="cards">{visible.map((v,i)=><button key={entryKey(v)}
      ref={!toolbar&&slot===i?active:null} onClick={()=>choose(i)}>
      {'count' in v?<div className="folder"><small>收藏夹　/　{v.count} 项</small><b>{v.title}</b></div>:<>
        <div className="cover">{v.cover&&<img src={v.cover} alt="" referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}<em>{clockTime(v.seconds)}</em></div>
        <b>{v.title}</b><small>{mode==='history'?[v.viewed?new Date(v.viewed*1000).toLocaleDateString('zh-CN'):'',v.badge].filter(Boolean).join(' · '):v.author+' · '+v.views.toLocaleString()+' 播放'}</small>
      </>}
    </button>)}</div>}
    <footer>{toolbar?'OK 刷新　　↓ 或返回回到列表':<>首行 ↑ 工具栏　　← → 边缘翻页　　OK 确认　　返回{folder?'收藏夹':returnLabel}</>}</footer>
  </section>
}
