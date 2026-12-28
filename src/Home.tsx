import SeasonFollows from './SeasonFollows'
import Watch from './Watch'
import Settings from './Settings'
import Personal,{feeds} from './Personal'
import React,{useEffect,useRef,useState} from 'react'
import {pageStep,action,gridMove,move,pageEntry,pageSize,pageCache} from './core'

import {invoke,type Video} from './library'
import Browse from './Browse'
import Categories,{createRegions} from './Categories'

const menuItems={
  recommend:'为你推荐',popular:'热门视频',categories:'分类',search:'搜索',recent:'继续观看',
  history:feeds.history,folders:feeds.folders,
  series:'追番追剧',settings:'设置',quit:'退出应用',account:'扫码登录'
}
type Menu=keyof typeof menuItems
const menuKeys=Object.keys(menuItems) as Menu[]
const routes={account:0,quit:2}
type Feed='recommend'|'popular'
type Section=Exclude<Menu,keyof typeof routes|Feed>

function recommendations(){
  const videos=new Map<string,Video>()
  let cursor=''
  let done=false
  return async(page:number)=>{
    // The feed returns variable batches after ads and duplicates are removed.
    for(let i=0;i<3&&!done&&videos.size<page*pageSize;i++){
      const batch=await invoke!<{items:Video[],next:string}>('personal',{kind:'recommend',cursor,folder:''})
      for(const item of batch.items)videos.set(item.id,item)
      done=!batch.next||batch.next===cursor
      cursor=batch.next
    }
    return Array.from(videos.values()).slice((page-1)*pageSize,page*pageSize)
  }
}
export function createCatalog(){
  const known=new Map<string,Video>()
  function feed(load:(page:number)=>Promise<Video[]>){
    const cache=pageCache(async (page:number)=>{
      const items=await load(page)
      for(const item of items)known.set(item.id,item)
      while(known.size>160)known.delete(known.keys().next().value!)
      return items
    })
    return {...cache,page:1,card:0}
  }
  return {known,feed:'recommend' as Feed,menu:'recommend' as Menu,first:true,regions:createRegions(),
    recommend:feed(recommendations()),popular:feed(page=>invoke!('popular',{page}))}
}
type Props={catalog:ReturnType<typeof createCatalog>,open:(i:number)=>void,account:string}
const duration=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')

export default function Home({catalog,open,account}:Props){
  const [feed,switchFeed]=useState(catalog.feed)
  const cache=catalog[feed]
  const [items,setItems]=useState<Video[]>([])
  const [page,setPage]=useState(cache.page)
  const [round,reload]=useState(0)
  const [state,setState]=useState('正在加载'+menuItems[feed]+'…')
  const [menu,setMenu]=useState(catalog.menu)
  const [card,select]=useState(-1)
  const [detail,show]=useState(false)
  const active=useRef<HTMLButtonElement>(null)
  const [section,enter]=useState<Section|null>(null)
  const labels={...menuItems,account:account?'我的账号':'扫码登录'}
  const [pending,request]=useState<number|null>(null)
  const [toolbar,top]=useState(false)
  const [hint,notify]=useState('')
  useEffect(()=>{
    let live=true
    setItems([])
    setState('正在加载'+menuItems[feed]+'…')
    cache.load(page).then(list=>{
      if(!live)return
      setItems(list)
      if(list.length&&catalog.first){
        select(Math.min(cache.card,list.length-1))
        catalog.first=false
      }
      setState(list.length?'':'暂无更多视频')
    }).catch(()=>{if(live)setState('加载失败，请检查网络')})
    return ()=>{live=false}
  },[round,feed])
  useEffect(()=>{
    catalog.feed=feed
    catalog.menu=menu
    cache.page=page
    if(card>=0)cache.card=card
  },[menu,page,card,catalog,feed])
  useEffect(()=>{
    cache.retain(page)
    if(items.length!==pageSize||page>=100)return
    let live=true
    const covers:HTMLImageElement[]=[]
    cache.load(page+1).then(list=>{
      if(!live)return
      for(const video of list){
        if(!video.cover)continue
        const image=new Image()
        image.referrerPolicy='no-referrer'
        image.fetchPriority='low'
        image.src=video.cover
        covers.push(image)
      }
    }).catch(()=>{})
    return ()=>{live=false;covers.length=0}
  },[items,page,cache])
  useEffect(()=>{
    if(pending===null)return
    let live=true
    cache.load(pending).then(list=>{
      if(!live)return
      if(!list.length){notify('暂无更多视频');return}
      select(pageEntry(card,list.length,pending>page))
      setItems(list)
      setPage(pending)
      setMenu(feed)
    }).catch(()=>{if(live)notify('翻页失败，请再次按方向键重试')})
      .finally(()=>{if(live)request(null)})
    return ()=>{live=false}
  },[pending])
  useEffect(()=>active.current?.focus(),[menu,card,detail,state,page,pending,section,toolbar])
  function turn(n:number){
    if(pending!==null||n<1||n>100||!items.length)return
    top(false)
    notify('')
    request(n)
  }
  function choose(key:Menu){
    top(false)
    catalog.first=false
    catalog.menu=key
    request(null)
    setMenu(key)
    select(-1)
    enter(null)
    if(key==='popular'||key==='recommend'){
      notify('')
      if(key!==feed){
        catalog.first=true
        setItems([])
        setPage(catalog[key].page)
        switchFeed(key)
      }else if(items.length)select(Math.min(cache.card,items.length-1))
      else {catalog.first=true;reload(r=>r+1)}
    }else if(key==='account'||key==='quit')open(routes[key])
    else enter(key)
  }
  useEffect(()=>{
    if(section)return
    function press(e:KeyboardEvent){
      if(detail)return
      const delta=pageStep(e)
      if(delta){
        if(card>=0&&(delta<0||items.length===pageSize))turn(page+delta)
        return
      }
      const k=action(e.key,e.repeat)
      if(!k||e.altKey||e.ctrlKey||e.metaKey)return
      e.preventDefault()
      catalog.first=false
      notify('')
      if(pending!==null){
        if(k==='back'){request(null);select(-1)}
        return
      }
      if(toolbar){
        if(k==='back'||k==='down')top(false)
        else if(k==='ok')turn(page+1)
        return
      }
      if(card>=0){
        if(k==='up'&&feed==='recommend'&&card<4&&items.length===pageSize&&page<100)top(true)
        else if(k==='back')select(-1)
        else if(k==='ok')show(true)
        else if(k==='right'&&gridMove(card,items.length,k)===card){
          if(items.length===pageSize&&page<100)turn(page+1)
          else notify('已到最后一页')
        }
        else if(k==='left'&&gridMove(card,items.length,k)===card)turn(page-1)
        else select(gridMove(card,items.length,k,4,true))
      }else if(k==='back')open(routes.quit)
      else if(k==='ok')choose(menu)
      else if(k==='right'&&menu!=='quit'&&(menu!=='account'||account))choose(menu)
      else if(k==='up'||k==='down')setMenu(menuKeys[move(menuKeys.indexOf(menu),menuKeys.length,k)])
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  const sidebar=<aside>{menuKeys.map(key=><button key={key}
    ref={!section&&card<0&&menu===key?active:null}
    className={(section??(card>=0?feed:null))===key?'current':''} onClick={()=>choose(key)}>{labels[key]}</button>)}</aside>
  if(section==='categories')return <Categories memory={catalog.regions} sidebar={sidebar}
    known={Array.from(catalog.known.values())} back={()=>enter(null)}/>
  if(section==='series')return <SeasonFollows sidebar={sidebar} account={account} login={()=>open(routes.account)} back={()=>enter(null)}/>
  if(section==='settings')return <Settings back={()=>enter(null)}/>
  if(section==='history'||section==='folders')return <Personal mode={section} account={account} login={()=>open(routes.account)} back={()=>enter(null)}/>
  if(section)return <Browse mode={section} known={Array.from(catalog.known.values())} back={()=>enter(null)}/>
  const item=items[card]
  if(detail&&item)return <Watch item={item} back={()=>show(false)}/>
  return <section className="catalog">
    {sidebar}
    <div>
      <div className="pager"><b>{menuItems[feed]}{feed==='popular'&&'　/　'+page}</b>
        <small role="status">{pending!==null?'正在翻页…':hint}</small>
        {feed==='recommend'?<button ref={toolbar?active:null}
          disabled={pending!==null||items.length<pageSize||page>=100} onClick={()=>turn(page+1)}>刷新</button>:<>
        <button disabled={pending!==null||page===1} onClick={()=>turn(page-1)}>上一页</button>
        <button disabled={pending!==null||items.length<pageSize||page>=100} onClick={()=>turn(page+1)}>下一页</button>
        </>}
      </div>
      {state?<article><p>{state}</p><button onClick={()=>choose(feed)}>重新加载</button></article>:
      <div className="cards">{items.map((v,i)=><button key={v.id} ref={!toolbar&&card===i?active:null}
        onClick={()=>{if(pending===null){top(false);setMenu(feed);select(i);show(true)}}}>
        <div className="cover">{v.cover&&<img referrerPolicy="no-referrer" src={v.cover} alt="" onError={e=>e.currentTarget.hidden=true}/>}<em>{duration(v.seconds)}</em></div>
        <b>{v.title}</b><small>{v.author} · {v.views.toLocaleString()} 播放</small>
      </button>)}</div>}
    </div>
    <footer>{toolbar?'OK 刷新推荐　　↓ 或返回回到列表':(feed==='recommend'?'首行 ↑ 刷新':'↑ ↓ 选择')+'　　→ 进入栏目　　← → 在列表边缘翻页　　OK 查看详情　　返回键回菜单'}</footer>
  </section>
}
