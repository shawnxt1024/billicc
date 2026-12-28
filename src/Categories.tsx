import React,{useEffect,useRef,useState} from 'react'
import {
  Sparkles,Clapperboard,Mountain,MonitorPlay,MicVocal,Globe,Palette,Gamepad2,AudioWaveform,Music,
  Footprints,Film,PartyPopper,GraduationCap,Cpu,Newspaper,Utensils,Drama,Car,Shirt,
  Trophy,PawPrint,Video as VideoIcon,LayoutGrid,NotebookText,Paintbrush,Bot,House,Tent,Dumbbell,
  Scissors,Plane,Wheat,Baby,HeartPulse,Heart,Coffee,Lightbulb,Check,type LucideIcon
} from 'lucide-react'
import {pageStep,action,clockTime,gridMove,move,pageEntry,pageSize} from './core'
import {invoke,type Video} from './library'
import Watch from './Watch'
import Browse from './Browse'

type Channel=[string,string,LucideIcon,('series'|'more'|'article')?]
const primary:Channel[]=[
  ['anime','番剧',Sparkles,'series'],['movie','电影',Clapperboard,'series'],['guochuang','国创',Mountain,'series'],
  ['tv','电视剧',MonitorPlay,'series'],['variety','综艺',MicVocal,'series'],['documentary','纪录片',Globe,'series'],
  ['douga','动画',Palette],['game','游戏',Gamepad2],['kichiku','鬼畜',AudioWaveform],['music','音乐',Music],
  ['dance','舞蹈',Footprints],['cinephile','影视',Film],['ent','娱乐',PartyPopper],['knowledge','知识',GraduationCap],
  ['tech','科技数码',Cpu],['information','资讯',Newspaper],['food','美食',Utensils],['shortplay','小剧场',Drama],
  ['car','汽车',Car],['fashion','时尚美妆',Shirt],['sports','体育运动',Trophy],['animal','动物',PawPrint],
  ['vlog','vlog',VideoIcon],['more','更多',LayoutGrid,'more'],['article','专栏',NotebookText,'article']
]
const extra:Channel[]=[
  ['painting','绘画',Paintbrush],['ai','人工智能',Bot],['home','家装房产',House],['outdoors','户外',Tent],
  ['gym','健身',Dumbbell],['handmake','手工',Scissors],['travel','旅游出行',Plane],['rural','三农',Wheat],
  ['parenting','亲子',Baby],['health','健康',HeartPulse],['emotion','情感',Heart],
  ['life_joy','生活兴趣',Coffee],['life_experience','生活经验',Lightbulb]
]

function createFeed(key:string,series:boolean){
  const feed={items:[] as Video[],page:0,slot:0,done:false}
  let batch=1
  let pending:Promise<void>|undefined
  async function ensure(count:number){
    while(!feed.done&&feed.items.length<count){
      if(!pending){
        pending=invoke!<Video[]>(series?'seasons':'category',{key,page:batch}).then(list=>{
          const seen=new Set(feed.items.map(v=>v.id))
          const before=feed.items.length
          for(const v of list)if(!seen.has(v.id)){seen.add(v.id);feed.items.push(v)}
          feed.done=feed.items.length===before||batch>=100
          if(feed.items.length>before)batch++
        }).finally(()=>{pending=undefined})
      }
      await pending
    }
  }
  return Object.assign(feed,{ensure})
}

export function createRegions(){
  return {main:0,extra:0,last:'',feeds:new Map<string,ReturnType<typeof createFeed>>()}
}
type Props={memory:ReturnType<typeof createRegions>,sidebar:React.ReactNode,known:Video[],back:()=>void}

export default function Categories({memory,sidebar,known,back}:Props){
  const [more,expand]=useState(false)
  const [index,focus]=useState(memory.main)
  const [entry,open]=useState<Channel>()
  const active=useRef<HTMLButtonElement>(null)
  const options=more?extra:primary
  function leave(){
    if(more){expand(false);focus(memory.main)}
    else back()
  }
  function choose(i:number){
    const target=options[i]
    if(more)memory.extra=i
    else memory.main=i
    if(target[3]==='more'){expand(true);focus(memory.extra);return}
    focus(i)
    memory.last=target[0]
    if(target[3]!=='article'&&!memory.feeds.has(target[0]))memory.feeds.set(target[0],createFeed(target[0],target[3]==='series'))
    open(target)
  }
  useEffect(()=>{if(!entry)active.current?.focus()},[entry,index,more])
  useEffect(()=>{
    if(entry)return
    function press(e:KeyboardEvent){
      if(e.altKey||e.ctrlKey||e.metaKey)return
      const k=action(e.key,e.repeat)
      if(!k)return
      if(k==='back')leave()
      else if(k==='ok')choose(index)
      else{
        const n=gridMove(index,options.length,k,5,true)
        if(more)memory.extra=n
        else memory.main=n
        focus(n)
      }
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  if(entry)return <Directory entry={entry} more={more} sidebar={sidebar} known={known}
    feed={memory.feeds.get(entry[0])} back={()=>open(undefined)}/>
  return <section className="catalog">
    {sidebar}
    <div>
      <div className="pager"><b>{more?'分类 › 更多':'全部分类'}</b>
        <small>{options[index][3]==='series'?'片库 · 选集观看':options[index][3]==='article'?'图文专栏':options[index][3]==='more'?'展开更多分类':'视频分区'}</small>
      </div>
      <div className="channels">{options.map(([id,title,Icon],i)=>
        <button key={id} ref={i===index?active:null} onClick={()=>choose(i)}>
          <Icon aria-hidden="true" strokeWidth={1.8}/>{title}
          {memory.last===id&&<Check className="marked" aria-label="上次选择"/>}
        </button>)}</div>
    </div>
    <footer>方向键选择分类　　OK 进入　　返回{more?'全部分类':'菜单'}</footer>
  </section>
}

type DirectoryProps=Omit<Props,'memory'>&{entry:Channel,more:boolean,feed?:ReturnType<typeof createFeed>}
function Directory({entry,more,feed,sidebar,known,back}:DirectoryProps){
  const [,name,,kind]=entry
  const series=kind==='series'
  const size=series?5:pageSize
  const [page,setPage]=useState(feed?.page||0)
  const [slot,select]=useState(feed?.slot||0)
  const [list,setList]=useState<Video[]>([])
  const [busy,wait]=useState(!!feed)
  const [message,notify]=useState('')
  const [button,pick]=useState(0)
  const [toolbar,top]=useState(false)
  const [detail,show]=useState(false)
  const [search,find]=useState(false)
  const [retryable,retry]=useState(false)
  const [last,end]=useState(false)
  const active=useRef<HTMLButtonElement>(null)
  const serial=useRef(0)
  const tools=['上一页','下一页','切换分类']
  const actions=[...(retryable?['重试']:[]),'返回分类',...(kind==='article'?[]:['搜索相关视频'])]
  function focus(i:number){
    select(i)
    if(feed)feed.slot=i
  }
  async function load(target:number){
    if(!feed||target<0||target===page&&list.length>0)return
    const id=++serial.current
    wait(true)
    notify('')
    try{
      const start=target*size
      await feed.ensure(start+size)
      if(serial.current!==id)return
      const cards=feed.items.slice(start,start+size)
      if(!cards.length){
        if(list.length){notify('已到最后一页');end(true)}
        else{notify('分区暂时没有视频');retry(true)}
        return
      }
      feed.page=target
      setList(cards)
      setPage(target)
      focus(target===page?Math.min(slot,cards.length-1):series?(target>page?0:cards.length-1):pageEntry(slot,cards.length,target>page))
      top(false)
      end(feed.done&&start+cards.length>=feed.items.length)
    }catch(e){
      if(serial.current!==id)return
      retry(true)
      notify(e==='limited'?'请求受限，请稍后重试':e==='expired'?'登录已过期，请重新登录':
        e==='platform'?'平台暂未开放该分区':list.length?'翻页失败，请重试':'加载失败，请检查网络')
    }finally{if(serial.current===id)wait(false)}
  }
  useEffect(()=>{
    if(feed)void load(page)
    return ()=>{serial.current++}
  },[])
  useEffect(()=>{
    if(!feed||!list.length||last||detail)return
    let live=true
    const covers:HTMLImageElement[]=[]
    feed.ensure((page+2)*size).then(()=>{
      if(!live)return
      const start=(page+1)*size
      if(feed.done&&feed.items.length<=start)end(true)
      for(const card of feed.items.slice(start,start+size)){
        if(!card.cover)continue
        const img=new Image()
        img.referrerPolicy='no-referrer'
        img.fetchPriority='low'
        img.src=card.cover
        covers.push(img)
      }
    }).catch(()=>{})
    return ()=>{live=false;covers.length=0}
  },[feed,list,page,last,detail])
  useEffect(()=>{active.current?.focus()},[busy,slot,list,detail,search,toolbar,button,last])
  function run(label:string){
    if(label==='切换分类'||label==='返回分类'){back();return}
    if(busy)return
    if(label==='搜索相关视频'){find(true);return}
    if(label==='重试'&&feed){feed.done=false;pick(0);void load(page);return}
    if(label==='上一页'&&page>0)void load(page-1)
    if(label==='下一页'&&!last)void load(page+1)
  }
  const enabled=tools.filter((_,i)=>i===2||(i===0?page>0:!last))
  const selected=Math.min(button,enabled.length-1)
  useEffect(()=>{
    if(detail||search)return
    function press(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey)return
      const delta=pageStep(e)
      if(delta){if(list.length)run(delta>0?'下一页':'上一页');return}
      const k=action(e.key,e.repeat)
      if(!k)return
      if(k==='back'){
        if(toolbar){top(false);return}
        back()
        return
      }
      if(busy){if(!list.length&&k==='ok')back();return}
      if(!list.length){
        if(k==='ok')run(actions[button])
        else pick(move(button,actions.length,k))
      }else if(toolbar){
        if(k==='ok')run(enabled[selected])
        else if(k==='down')top(false)
        else pick(move(selected,enabled.length,k))
      }else if(k==='ok')show(true)
      else if(k==='up'&&(series||slot<4)){top(true);pick(enabled.length-1)}
      else{
        const n=gridMove(slot,list.length,k,series?5:4,true)
        if(n!==slot)focus(n)
        else if(k==='right')run('下一页')
        else if(k==='left')run('上一页')
      }
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  if(search)return <Browse mode="search" initialQuery={name} known={known} back={()=>find(false)}/>
  if(detail)return <Watch item={list[slot]} back={()=>show(false)}/>
  const explanation=kind==='article'?'专栏是图文内容，当前版本暂不支持阅读。':
    message
  return <section className="catalog">
    {sidebar}
    <div>
      <div className="pager"><b>分类 › {more?'更多 › ':''}{name}{list.length?'　/　'+(page+1):''}</b>
        <small role="status">{busy?'加载中…':list.length?message:''}</small>
        {!!list.length&&tools.map(t=><button key={t} disabled={!enabled.includes(t)}
          ref={toolbar&&t===enabled[selected]?active:null} onClick={()=>run(t)}>{t}</button>)}
      </div>
      {!list.length?<article className="channel-empty">
        <h2>{name}</h2><p>{busy?'正在加载分区视频…':explanation}</p>
        {busy?<button ref={active} onClick={back}>返回分类</button>:actions.map((t,i)=>
          <button key={t} ref={button===i?active:null} onClick={()=>run(t)}>{t}</button>)}
      </article>:<div className={series?"cards posters":"cards"}>{list.map((v,i)=>
        <button key={v.id} ref={!toolbar&&i===slot?active:null} onClick={()=>{if(!busy){focus(i);top(false);show(true)}}}>
          <div className="cover">{v.cover&&<img src={v.cover} alt="" referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}<em>{series?v.badge||name:clockTime(v.seconds)}</em></div>
          <b>{v.title}</b><small>{series?v.author:v.author+" · "+v.views.toLocaleString()+" 播放"}</small>
        </button>)}</div>}
    </div>
    <footer>{list.length?'首行 ↑ 工具栏　　← → 边缘翻页　　OK 查看详情　　':''}返回分类</footer>
  </section>
}
