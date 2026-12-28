import SeasonFollows from './SeasonFollows'
import Watch from './Watch'
import Settings from './Settings'
import Personal,{feeds} from './Personal'
import React,{useEffect,useRef,useState} from 'react'
import {action,gridMove,move,pageEntry,pageSize,pageCache} from './core'

import {type Video} from './library'
import Browse from './Browse'
import Categories,{createRegions} from './Categories'

const menuItems={
  recommend:feeds.recommend,popular:'热门视频',categories:'分类',search:'搜索',recent:'继续观看',
  following:feeds.following,folders:feeds.folders,
  series:'追番追剧',settings:'设置',keys:'遥控器检测',quit:'退出应用',account:'扫码登录'
}
type Menu=keyof typeof menuItems
const menuKeys=Object.keys(menuItems) as Menu[]
const routes={account:0,keys:1,quit:2}
type Section=Exclude<Menu,keyof typeof routes|'popular'>
export function createCatalog(load:(page:number)=>Promise<Video[]>){
  const known=new Map<string,Video>()
  const cache=pageCache(async (page:number)=>{
    const items=await load(page)
    for(const item of items)known.set(item.id,item)
    while(known.size>160)known.delete(known.keys().next().value!)
    return items
  })
  return {...cache,known,page:1,card:0,menu:'popular' as Menu,first:true,regions:createRegions()}
}
type Props={catalog:ReturnType<typeof createCatalog>,open:(i:number)=>void,account:string}
const duration=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')

export default function Home({catalog,open,account}:Props){
  const [items,setItems]=useState<Video[]>([])
  const [page,setPage]=useState(catalog.page)
  const [round,reload]=useState(0)
  const [state,setState]=useState('正在加载热门视频…')
  const [menu,setMenu]=useState(catalog.menu)
  const [card,select]=useState(-1)
  const [detail,show]=useState(false)
  const active=useRef<HTMLButtonElement>(null)
  const [section,enter]=useState<Section|null>(null)
  const labels={...menuItems,account:account?'我的账号':'扫码登录'}
  const [pending,request]=useState<number|null>(null)
  const [hint,notify]=useState('')
  useEffect(()=>{
    let live=true
    setItems([])
    setState('正在加载热门视频…')
    catalog.load(page).then(list=>{
      if(!live)return
      setItems(list)
      if(list.length&&catalog.first){
        select(0)
        catalog.first=false
      }
      setState(list.length?'':'暂无更多视频')
    }).catch(()=>{if(live)setState('加载失败，请检查网络')})
    return ()=>{live=false}
  },[round])
  useEffect(()=>{
    catalog.menu=menu
    catalog.page=page
    if(card>=0)catalog.card=card
  },[menu,page,card,catalog])
  useEffect(()=>{
    catalog.retain(page)
    if(items.length!==pageSize||page>=100)return
    let live=true
    const covers:HTMLImageElement[]=[]
    catalog.load(page+1).then(list=>{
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
  },[items,page,catalog])
  useEffect(()=>{
    if(pending===null)return
    let live=true
    catalog.load(pending).then(list=>{
      if(!live)return
      if(!list.length){notify('暂无更多视频');return}
      select(pageEntry(card,list.length,pending>page))
      setItems(list)
      setPage(pending)
      setMenu('popular')
    }).catch(()=>{if(live)notify('翻页失败，请再次按方向键重试')})
      .finally(()=>{if(live)request(null)})
    return ()=>{live=false}
  },[pending])
  useEffect(()=>active.current?.focus(),[menu,card,detail,state,page,pending,section])
  function turn(n:number){
    if(pending!==null||n<1||n>100||!items.length)return
    notify('')
    request(n)
  }
  function choose(key:Menu){
    catalog.first=false
    catalog.menu=key
    request(null)
    setMenu(key)
    select(-1)
    enter(null)
    if(key==='popular'){
      if(items.length)select(Math.min(catalog.card,items.length-1))
      else reload(r=>r+1)
    }else if(key==='account'||key==='keys'||key==='quit')open(routes[key])
    else enter(key)
  }
  useEffect(()=>{
    if(section)return
    function press(e:KeyboardEvent){
      const k=action(e.key,e.repeat)
      if(!k||e.altKey||e.ctrlKey||e.metaKey)return
      e.preventDefault()
      catalog.first=false
      notify('')
      if(detail)return
      if(pending!==null){
        if(k==='back'){request(null);select(-1)}
        return
      }
      if(card>=0){
        if(k==='back')select(-1)
        else if(k==='ok')show(true)
        else if(k==='right'&&gridMove(card,items.length,k)===card){
          if(items.length===pageSize&&page<100)turn(page+1)
          else notify('已到最后一页')
        }
        else if(k==='left'&&gridMove(card,items.length,k)===card)turn(page-1)
        else select(gridMove(card,items.length,k))
      }else if(k==='back')open(routes.quit)
      else if(k==='ok')choose(menu)
      else if(k==='right'&&(menu==='recommend'||menu==='categories'||menu==='series'))choose(menu)
      else if(k==='right'&&items.length)choose('popular')
      else if(k==='up'||k==='down')setMenu(menuKeys[move(menuKeys.indexOf(menu),menuKeys.length,k)])
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  const sidebar=<aside>{menuKeys.map(key=><button key={key}
    ref={!section&&card<0&&menu===key?active:null}
    className={section===key?'current':''} onClick={()=>choose(key)}>{labels[key]}</button>)}</aside>
  if(section==='categories')return <Categories memory={catalog.regions} sidebar={sidebar}
    known={Array.from(catalog.known.values())} back={()=>enter(null)}/>
  if(section==='series')return <SeasonFollows sidebar={sidebar} account={account} login={()=>open(routes.account)} back={()=>enter(null)}/>
  if(section==='settings')return <Settings back={()=>enter(null)}/>
  if(section==='recommend'||section==='following'||section==='folders')return <Personal mode={section} account={account} login={()=>open(routes.account)} back={()=>enter(null)}/>
  if(section)return <Browse mode={section} known={Array.from(catalog.known.values())} back={()=>enter(null)}/>
  const item=items[card]
  if(detail&&item)return <Watch item={item} back={()=>show(false)}/>
  return <section className="catalog">
    {sidebar}
    <div>
      <div className="pager"><b>热门视频　/　{page}</b>
        <small role="status">{pending!==null?'正在翻页…':hint}</small>
        <button disabled={pending!==null||page===1} onClick={()=>turn(page-1)}>上一页</button>
        <button disabled={pending!==null||items.length<pageSize||page>=100} onClick={()=>turn(page+1)}>下一页</button>
      </div>
      {state?<article><p>{state}</p><button onClick={()=>reload(r=>r+1)}>重新加载</button></article>:
      <div className="cards">{items.map((v,i)=><button key={v.id} ref={card===i?active:null}
        onClick={()=>{if(pending===null){setMenu('popular');select(i);show(true)}}}>
        <div className="cover">{v.cover&&<img referrerPolicy="no-referrer" src={v.cover} alt="" onError={e=>e.currentTarget.hidden=true}/>}<em>{duration(v.seconds)}</em></div>
        <b>{v.title}</b><small>{v.author} · {v.views.toLocaleString()} 播放</small>
      </button>)}</div>}
    </div>
    <footer>↑ ↓ 选择　　→ 进入列表　　← → 在列表边缘翻页　　OK 查看详情　　返回键回菜单</footer>
  </section>
}
