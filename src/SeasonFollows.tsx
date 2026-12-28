import {useEffect,useRef,useState,type ReactNode} from 'react'
import {pageStep,action,move} from './core'
import {invoke,type Video} from './library'
import Watch from './Watch'

const tabs=[{label:'追番',kind:'anime'},{label:'追剧',kind:'drama'}]
type Result={items:Video[],total:number}
type View=Result&{page:number,slot:number}
type Props={sidebar:ReactNode,account:string,login:()=>void,back:()=>void,returnLabel?:string}

export default function SeasonFollows({sidebar,account,login,back,returnLabel='菜单'}:Props){
  const guest=!account||account==='待恢复'
  const [tab,setTab]=useState(0)
  const [toolbar,top]=useState(false)
  const [views,setViews]=useState<(View|undefined)[]>([])
  const [busy,wait]=useState(!guest)
  const [note,say]=useState('')
  const [detail,show]=useState<Video>()
  const active=useRef<HTMLButtonElement>(null)
  const seq=useRef(0)
  const view=views[tab]
  const {items=[],page=1,slot=0,total=0}=view||{}
  const pages=Math.ceil(total/5)
  const {kind,label}=tabs[tab]

  function update(value:View){
    setViews(prev=>{const next=prev.slice();next[tab]=value;return next})
  }
  async function load(target:number){
    const id=++seq.current
    wait(true)
    say('')
    try{
      const data=await invoke!<Result>('season_follows',{kind,page:target})
      if(id!==seq.current)return
      update({...data,page:target,slot:target<page?Math.max(0,data.items.length-1):0})
    }catch(e){
      if(id!==seq.current)return
      say(e==='login'||e==='expired'?'登录已失效，请重新登录':e==='limited'?'请求受限，请稍后重试':'加载失败，请重试')
    }finally{if(id===seq.current)wait(false)}
  }
  useEffect(()=>{
    say('')
    if(!guest&&!view)void load(1)
    else wait(false)
    return ()=>{seq.current++}
  },[tab])
  function switchTo(i:number){
    top(true)
    if(i!==tab)setTab(i)
  }
  function turn(delta:number){
    if(!busy&&page+delta>=1&&page+delta<=pages){top(false);void load(page+delta)}
  }
  function open(i:number){
    if(busy||!view)return
    update({...view,slot:i})
    top(false)
    show(items[i])
  }
  useEffect(()=>active.current?.focus(),[tab,toolbar,busy,slot,page,detail])
  useEffect(()=>{
    if(detail)return
    function press(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey)return
      const delta=pageStep(e)
      if(delta){turn(delta);return}
      const k=action(e.key,e.repeat)
      if(!k)return
      e.preventDefault()
      if(k==='back'){if(toolbar)top(false);else back();return}
      if(toolbar){
        if(k==='left'||k==='right')switchTo(move(tab,tabs.length,k))
        else if(k==='ok'||k==='down')top(false)
        return
      }
      if(k==='up'){top(true);return}
      if(busy)return
      if(!items.length){
        if(k==='ok'){if(guest)login();else void load(1)}
        else if(k==='left'||k==='right')switchTo(move(tab,tabs.length,k))
        return
      }
      if(k==='ok')open(slot)
      else if(view&&(k==='left'||k==='right')){
        const i=move(slot,items.length,k)
        if(i!==slot)update({...view,slot:i})
        else turn(k==='right'?1:-1)
      }
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  if(detail)return <Watch item={detail} back={()=>show(undefined)}/>
  return <section className={sidebar?"catalog subscriptions":"browse subscriptions"}>
    {sidebar}
    <div>
      <div className="pager">
        {tabs.map((t,i)=><button key={t.kind} aria-pressed={tab===i}
          ref={toolbar&&tab===i?active:null} onClick={()=>switchTo(i)}>{t.label}</button>)}
        <b>{view?'共 '+total+' 部':''}</b>
        <small role="status">{busy?'正在加载…':items.length?note:''}</small>
        {pages>1&&<>
          <small>{page} / {pages}</small>
          <button disabled={busy||page===1} onClick={()=>turn(-1)}>上一页</button>
          <button disabled={busy||page>=pages} onClick={()=>turn(1)}>下一页</button>
        </>}
        <button onClick={back}>返回{returnLabel}</button>
      </div>
      {!items.length?<article>
        <h2>{guest?'登录后查看追番追剧':busy?'正在加载…':note||'还没有'+label+'记录'}</h2>
        {!busy&&<button ref={!toolbar?active:null} onClick={()=>guest?login():void load(1)}>
          {guest?(account?'恢复账号':'扫码登录'):note?'重试':'刷新'}
        </button>}
      </article>:<div className="cards posters">{items.map((v,i)=>
        <button key={v.id} ref={!toolbar&&slot===i?active:null} onClick={()=>open(i)}>
          <div className="cover">{v.cover&&<img src={v.cover} alt="" referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}
            <em>{v.badge||label}</em></div>
          <b>{v.title}</b><small>{v.author}</small>
        </button>)}</div>}
    </div>
    <footer>{toolbar?'← → 切换追番或追剧　　↓ 或返回回到列表':'↑ 切换追番或追剧　　← → 边缘翻页　　OK 确认　　返回'+returnLabel}</footer>
  </section>
}
