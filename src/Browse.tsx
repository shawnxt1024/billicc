import React,{useEffect,useRef,useState} from 'react'
import {pageStep,action,clockTime,gridMove,pageEntry,pageSize} from './core'
import {invoke,recent,type Recent,type Video} from './library'
import Keyboard from './Keyboard'
import Watch from './Watch'
import QR from './QR'

type Props={initialQuery?:string,mode:'search'|'recent',known:Video[],back:()=>void}
type Result={items:Video[],pages:number}
type Card=Video&Partial<Pick<Recent,'position'|'part'|'cid'>>

export default function Browse({mode,known,back,initialQuery=''}:Props){
  const history=mode==='recent'
  const [editing,edit]=useState(!history&&!initialQuery)
  const [query,setQuery]=useState(initialQuery)
  const [items,setItems]=useState<Card[]>([])
  const [page,setPage]=useState(0)
  const [cursor,focus]=useState(0)
  const [more,next]=useState(0)
  const [busy,wait]=useState(history)
  const [notice,notify]=useState('')
  const [detail,show]=useState<Card>()
  const [phone,choosePhone]=useState(false)
  const [cells,setCells]=useState<boolean[][]>()
  const seq=useRef(0)
  const active=useRef<HTMLButtonElement>(null)
  const visible=items.slice(page*pageSize,(page+1)*pageSize)
  const canNext=!!more||items.length>(page+1)*pageSize

  useEffect(()=>{
    if(!history||detail)return
    let live=true
    invoke!<string>('profile').then(profile=>{
      if(!live)return
      const rows=recent(profile,known)
      const n=Math.min(page,Math.max(0,Math.ceil(rows.length/pageSize)-1))
      setItems(rows)
      setPage(n)
      focus(Math.max(0,Math.min(cursor,rows.length-n*pageSize-1)))
      notify(rows.length?'':'暂无可续播的视频')
    }).catch(()=>{if(live)notify('本机进度暂时不可用')})
      .finally(()=>{if(live)wait(false)})
    return ()=>{live=false}
  },[history,detail])
  useEffect(()=>{
    if(!history||detail||busy)return
    let live=true
    const missing=visible.filter(v=>v.title===v.id&&v.id.startsWith("BV"))
    async function fill(){
      for(const row of missing){
        if(!live)return
        try{
          const result=await invoke!<{video?:Video,pages:{cid:string,duration:number}[]}>('parts',{bvid:row.id})
          if(!live||!result.video)continue
          const i=result.pages.findIndex(p=>p.cid===row.cid)
          setItems(old=>old.map(v=>v.id===row.id?{...v,...result.video,seconds:result.pages[i]?.duration||v.seconds,part:i+1}:v))
        }catch{/* Keep the video ID available offline. */}
      }
    }
    void fill()
    return ()=>{live=false}
  },[history,page,busy,detail])
  useEffect(()=>{if(initialQuery)void search(initialQuery);return ()=>{seq.current++}},[])

  function leave(){
    seq.current++
    choosePhone(false)
    if(history||initialQuery)back()
    else{wait(false);edit(true)}
  }
  async function phoneSearch(){
    const id=++seq.current
    choosePhone(true)
    try{
      const matrix=await invoke!<boolean[][]>('search_qr',{keyword:query})
      if(id===seq.current)setCells(matrix)
    }catch{if(id===seq.current)notify('二维码生成失败')}
  }
  async function search(term:string,n=1,advance=false){
    if(busy)return
    const id=++seq.current
    wait(true)
    edit(false)
    notify('')
    setQuery(term)
    if(n===1){setPage(0);setItems([]);focus(0);next(0)}
    try{
      const data=await invoke!<Result>('search',{keyword:term,page:n})
      if(id!==seq.current)return
      const base=n===1?[]:items
      const merged=Array.from(new Map([...base,...data.items].map(v=>[v.id,v])).values())
      setItems(merged)
      next(n<data.pages&&data.items.length?n+1:0)
      if(!merged.length)notify('没有找到相关视频')
      if(advance&&merged.length>(page+1)*pageSize){
        setPage(page+1)
        focus(pageEntry(cursor,merged.length-(page+1)*pageSize,true))
      }
    }catch(e){
      if(id!==seq.current)return
      if(n>1){notify('加载失败，向右重试');return}
      const local=new Map(known.map(v=>[v.id,v]))
      try{
        const profile=await invoke!<string>('profile')
        if(id!==seq.current)return
        for(const v of recent(profile,known))local.set(v.id,v)
      }catch{/* Cached public cards remain searchable. */}
      if(id!==seq.current)return
      const tokens=term.toLowerCase().split(/\s+/)
      const matches=[...local.values()].filter(v=>tokens.every(t=>(v.title+' '+v.author+' '+v.id).toLowerCase().includes(t)))
      setItems(matches)
      notify((e==='limited'?'平台限制搜索':'在线搜索不可用')+' · 本地匹配 '+matches.length+' 条')
    }finally{if(id===seq.current)wait(false)}
  }
  function turn(delta:number){
    if(busy||page+delta<0)return
    const count=items.length-(page+delta)*pageSize
    if(delta>0&&more&&count<pageSize){void search(query,more,true);return}
    if(count<=0)return
    focus(pageEntry(cursor,Math.min(count,pageSize),delta>0))
    setPage(page+delta)
  }
  useEffect(()=>{
    if(!editing&&!detail)active.current?.focus()
  },[editing,detail,cursor,page,busy,items,phone,cells])
  useEffect(()=>{
    if(editing||detail)return
    function press(e:KeyboardEvent){
      const delta=pageStep(e)
      if(delta){
        if(!cells&&!busy&&visible.length){choosePhone(false);turn(delta)}
        return
      }
      const k=action(e.key,e.repeat)
      if(!k||e.altKey||e.ctrlKey||e.metaKey)return
      e.preventDefault()
      if(cells){if(k==='ok'||k==='back')setCells(undefined);return}
      if(k==='back'){if(phone){seq.current++;choosePhone(false)}else leave();return}
      if(busy)return
      if(phone){
        if(k==='ok')void phoneSearch()
        else if(k==='down'||k==='right'){seq.current++;choosePhone(false)}
        return
      }
      if(!history&&k==='up'&&cursor<4){choosePhone(true);return}
      if(!visible.length){if(k==='ok')leave();return}
      if(k==='ok'){show(visible[cursor]);return}
      const i=gridMove(cursor,visible.length,k,4,true)
      if(i!==cursor)focus(i)
      else if(k==='right')turn(1)
      else if(k==='left')turn(-1)
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  if(editing)return <Keyboard initial={query} submit={term=>void search(term)} back={back}/>
  if(detail)return <Watch item={detail} back={()=>show(undefined)}/>
  if(cells)return <article className="phone">
    <h2>手机扫码搜索</h2><p>{query}</p>
    <QR cells={cells} label="B 站搜索页二维码"/>
    <div><button ref={active} onClick={()=>setCells(undefined)}>返回结果</button></div>
  </article>
  return <section className="browse">
    <div className="pager">
      <b>{history?'继续观看':initialQuery?'搜索结果 · '+query:query}　/　{page+1}</b>
      <small role="status">{busy?'正在加载…':notice}</small>
      <button disabled={busy||!page} onClick={()=>turn(-1)}>上一页</button>
      <button disabled={busy||!canNext} onClick={()=>turn(1)}>下一页</button>
      {!history&&<button disabled={busy} ref={phone?active:null} onClick={phoneSearch}>手机扫码搜索</button>}
      <button ref={!visible.length&&!phone?active:null} onClick={leave}>{initialQuery?'返回分类':history?'返回菜单':'修改搜索'}</button>
    </div>
    <div className="cards">{visible.map((v,i)=><button key={v.id} ref={!phone&&cursor===i?active:null}
      onClick={()=>{if(!busy){choosePhone(false);focus(i);show(v)}}}>
      <div className="cover">{v.cover&&<img referrerPolicy="no-referrer" src={v.cover} alt="" onError={e=>e.currentTarget.hidden=true}/>}
        <em>{v.position?'续播 '+clockTime(v.position):clockTime(v.seconds)}</em>
        {!!v.position&&v.seconds>0&&<progress max={v.seconds} value={v.position}/>}
      </div>
      <b>{v.title}</b><small>{v.part?(v.id.startsWith('ss')?'第'+v.part+'集':'P'+v.part)+' · ':''}{v.author}</small>
    </button>)}</div>
    <footer>{phone?'OK 显示二维码　　↓ 或返回回到结果':<>{!history&&'首行 ↑ 手机扫码搜索　　'}← → 边缘翻页　　OK 进入详情　　返回{initialQuery?'分类':history?'菜单':'修改关键词'}</>}</footer>
  </section>
}
