import React, {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {action, keys, limitDirectionRepeats, move, status} from './core'
import './style.css'
import Personal,{feeds} from './Personal'
import SeasonFollows from './SeasonFollows'
import {Radio,Star,History,Tv} from 'lucide-react'
import {RemoteTest} from './Settings'
import Account from './Account'
import Home,{createCatalog} from './Home'

type Invoke = <T>(cmd:string,args?:object)=>Promise<T>
const invoke = (window as Window & {__TAURI__?:{core:{invoke:Invoke}}}).__TAURI__?.core.invoke
const links=[['following',feeds.following,Radio],['folders',feeds.folders,Star],['history',feeds.history,History],['series','追番追剧',Tv]] as const
const labels = ['扫码登录','遥控器检测','退出应用']
const messages = {
  loading:'正在获取二维码', waiting:'等待扫码', scanned:'等待手机确认',
  expired:'二维码已过期', verified:'登录校验通过', error:'登录失败，请重试'
}
type Phase = keyof typeof messages

function App() {
  useEffect(()=>{
    let last=document.activeElement
    function rememberFocus(e:FocusEvent){
      if(e.target instanceof HTMLElement&&e.target!==document.body)last=e.target
    }
    function restoreFocus(){
      if(document.visibilityState==='hidden'||document.activeElement!==document.body)return
      if(last instanceof HTMLElement&&last.isConnected&&!last.matches(':disabled'))last.focus({preventScroll:true})
    }
    document.addEventListener('focusin',rememberFocus)
    document.addEventListener('visibilitychange',restoreFocus)
    window.addEventListener('focus',restoreFocus)
    return ()=>{
      document.removeEventListener('focusin',rememberFocus)
      document.removeEventListener('visibilitychange',restoreFocus)
      window.removeEventListener('focus',restoreFocus)
    }
  },[])
  useEffect(limitDirectionRepeats,[])
  useEffect(()=>{
    let tabbed=false
    function activateTab(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
      if(e.key==='Tab'){tabbed=true;return}
      if(tabbed&&e.key==='Enter'&&e.target instanceof HTMLButtonElement&&e.target===document.activeElement){
        e.preventDefault()
        e.stopImmediatePropagation()
        if(!e.repeat)e.target.click()
      }
      if(Object.hasOwn(keys,e.key))tabbed=false
    }
    window.addEventListener('keydown',activateTab,true)
    return ()=>window.removeEventListener('keydown',activateTab,true)
  },[])
  const [page,go] = useState('home')
  const [index,focus] = useState(0)
  const [phase,setPhase] = useState<Phase>('loading')
  const [nickname,setNickname] = useState('')
  const catalog=React.useMemo(()=>createCatalog(),[nickname])
  const [real,setReal] = useState(false)
  const [saved,setSaved]=useState(false)
  const [offline,setOffline]=useState(false)
  const [busy,setBusy]=useState(!!invoke)
  const [shortcut,visit]=useState<typeof links[number][0]>()
  const lastLink=useRef(0)
  const [link,highlight]=useState<number|null>(0)
  const [choice,pick]=useState(0)
  async function restore(initial=false){
    setBusy(true)
    try{
      const name=await invoke!<string|null>('restore')
      setNickname(name||'')
      setSaved(!!name)
      setOffline(false)
      setNotice('')
      if(initial&&!name&&await invoke!<boolean>('login_on_launch').catch(()=>false))go('login')
    }catch(e){
      setOffline(e!=='expired')
      setNotice(e==='expired'?'登录已过期，请重新扫码':'无法恢复登录，可进入账号页重试')
    }finally{setBusy(false)}
  }
  useEffect(()=>{
    if(invoke)void invoke<boolean>('web_enabled').then(enabled=>{
      setReal(enabled)
      if(enabled)void restore(true)
      else setBusy(false)
    }).catch(()=>{setNotice('桌面服务不可用');setBusy(false)})
  },[])
  const options=['返回首页',...(offline?['重试恢复']:saved?[]:['记住登录']),'退出登录']
  async function account(i:number,confirmed=false){
    if(options[i]==='退出登录'&&!confirmed){
      pick(i)
      highlight(null)
      setExit(false)
      go('signout')
      return
    }
    if(i===0){go('home');return}
    if(options[i]==='重试恢复'){pick(0);await restore();go('home');return}
    setBusy(true)
    try{
      if(options[i]==='记住登录'){
        await invoke!('remember')
        setSaved(true)
        setNotice('已为当前 Windows 用户保存登录')
      }else{
        await invoke!('logout')
        setNickname('')
        setOffline(false)
        setSaved(false)
        setNotice('已退出本机账号')
        go('home')
      }
    }catch{
      if(options[i]==='记住登录')setNotice('加密保存失败，仅本次登录有效')
      else{setNickname('');setOffline(true);setNotice('本机凭据清除失败，请重试退出')}
    }finally{pick(0);setBusy(false)}
  }
  const [round,restart] = useState(0)
  const [exit,setExit] = useState(false)
  const [notice,setNotice] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  useEffect(()=>button.current?.focus(),[index,page,exit,phase,choice,busy,link,shortcut])

  useEffect(()=>{
    if (page !== 'login') return
    let active = true
    let accepted = false
    let timer = 0
    const id = crypto.randomUUID()

    setNickname('')
    setPhase('loading')
    const fail = ()=>{ if(active){void invoke?.('cancel',{id}).catch(()=>{});setPhase('error')} }
    async function poll() {
      try {
        const [code,name] = await invoke!<[number,string|null]>('poll',{id})
        if (!active) return
        if(code===1){go('home');return}
        const next = status(code)
        if (next==='verified' && !name) return fail()
        if (next==='verified') {
          accepted=true
          setBusy(true)
          try{
            await invoke!('remember')
            setSaved(true)
          }catch{
            setSaved(false)
            setNotice('加密保存失败，可在我的账号中重试')
          }finally{setBusy(false)}
          setNickname(name!)
          go('home')
          return
        }
        setPhase(next)
        if (next==='waiting'||next==='scanned') timer=window.setTimeout(poll,3000)
      } catch { fail() }
    }
    if (real && invoke) {
      invoke<void>('start',{id}).then(()=>{
        if (!active) return
        setPhase('waiting')
        timer=window.setTimeout(poll,3000)
      }).catch(fail)
    } else {
      setPhase('waiting')
      timer=window.setTimeout(()=>setPhase(p=>p==='verified'?p:'expired'),15000)
    }
    return ()=>{
      active=false
      window.clearTimeout(timer)

      if (!accepted && real && invoke) void invoke('cancel',{id}).catch(()=>{})
    }
  },[page,round,real])

  function open(i:number) {

    focus(i)
    setNotice('')
    setExit(false)
    if(i===0 && (nickname||offline)){highlight(offline?null:0);pick(0);go('account');return}
    go(['login','keys','quit'][i])
  }
  function confirmLogin() {
    if (phase==='expired'||phase==='error') restart(r=>r+1)
    else if (!real && phase==='waiting') setPhase('scanned')
    else if (!real && phase==='scanned') setPhase('verified')
    else go('home')
  }
  function dismiss(){
    setExit(false)
    go(page==='signout'?'account':'home')
  }
  function quit() {
    if(page==='signout'){
      if(exit){setExit(false);go('account');void account(choice,true)}
      else dismiss()
      return
    }
    if (exit && invoke) void invoke('quit').catch(()=>setNotice('关闭窗口失败'))
    else {
      if (exit) setNotice('浏览器预览请关闭标签页')
      go('home')
    }
  }
  useEffect(()=>{
    function onKey(e:KeyboardEvent) {
      if (e.altKey||e.ctrlKey||e.metaKey) return
      if (!Object.hasOwn(keys,e.key)) return
      e.preventDefault()
      if(shortcut || busy || (real && page==='home'))return
      const k=action(e.key,e.repeat)
      if (!k) return
      if (k==='back') {
        setExit(false)
        if(page==='home')go('quit')
        else dismiss()
      } else if (page==='home') {
        if (k==='ok') open(index)
        else focus(i=>move(i,labels.length,k))
      } else if(page==='account'){
        if(link!==null){
          if(k==='ok')visit(links[link][0])
          else if(k==='down'){lastLink.current=link;pick(0);highlight(null)}
          else if(k!=='up')highlight(move(link,links.length,k))
        }else if(k==='up'&&!offline)highlight(lastLink.current)
        else if(k==='ok')void account(choice)
        else pick(move(choice,options.length,k))
      } else if (page==='quit'||page==='signout') {
        if (k==='ok') quit()
        else setExit(k==='right'||k==='down')
      } else if (page==='login' && k==='ok') confirmLogin()
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  })
  const retry=phase==='error'||phase==='expired'
  if(busy)return <main><article>正在处理账号信息…</article></main>
  const navigation={account:nickname,login:()=>visit(undefined),back:()=>visit(undefined),returnLabel:'我的账号'}
  return <main>
    <header><strong>Bilicc<span>.</span></strong><small>{notice}</small><small>{real?(nickname|| (offline?'账号待恢复':'游客')):'WINDOWS　/　技术预览'}</small></header>
    {shortcut&&(shortcut==='series'?<SeasonFollows sidebar={null} {...navigation}/>:<Personal mode={shortcut} {...navigation}/>)}
    {page==='account'&&!shortcut&&<Account nickname={nickname} offline={offline} saved={saved} shortcuts={
      links.map(([id,label,Icon],i)=><button key={id} disabled={offline} ref={link===i?button:null}
        onClick={()=>{highlight(i);visit(id)}}><Icon aria-hidden="true"/>{label}</button>)
    }>
      {options.map((label,i)=><button key={label} ref={link===null&&i===choice?button:null} onClick={()=>void account(i)}>{label}</button>)}
    </Account>}
    {page==='home' && real && <Home catalog={catalog} open={open} account={nickname||(offline?'待恢复':'')}/>}
    {page==='home' && !real && <>
      <section className="hero">
        <div className="orbit"><i/></div>
        <small>Windows 技术预览</small>
        <h1>Bilicc</h1>
        <p>启用 web-login 后可使用片库与追番追剧</p>
      </section>
      <nav>{labels.map((label,i)=><button key={label} ref={index===i?button:null}
        className={index===i?'selected':''} onClick={()=>open(i)}>{label}</button>)}</nav>
      <footer>{notice||'方向键选择　　OK 确认　　返回键退出'}</footer>
    </>}
    {page==='keys' && <RemoteTest back={()=>go('home')}/>}
    {page==='login' && <article>
      <small>{real?'B 站官方网页登录':'模拟登录 · 不会连接 B 站'}</small>
      <h2>{real&&phase==='waiting'?'请在 B 站官方窗口扫码登录':real&&phase==='loading'?'正在打开官方登录页':messages[phase]}</h2>
      {real && phase==='verified' && <p>当前账号 · {nickname}</p>}

      <p>{real?'登录后自动返回，按 Esc 取消。共用电脑请在使用后退出账号':'按确认模拟扫码和授权，等待 15 秒可测试过期'}</p>
      <button ref={button} onClick={confirmLogin}>{retry?'刷新':!real&&phase==='waiting'?'模拟扫码':
        !real&&phase==='scanned'?'模拟确认':phase==='verified'?'结束测试':'取消'}</button>
      {!real && invoke && <p>真实扫码需启用 web-login 功能</p>}
    </article>}
    {(page==='quit'||page==='signout') && <article><h2>{page==='signout'?'退出当前账号？':'退出 Bilicc？'}</h2>
      {page==='signout'&&<p>将清除本机登录信息，保留播放进度。下次登录需要重新扫码。</p>}
      <button ref={!exit?button:null} onClick={dismiss}>取消</button>
      <button ref={exit?button:null} onClick={()=>{if(exit)quit();else setExit(true)}}>{page==='signout'?'确认退出登录':'退出'}</button>
      <p>{notice}</p></article>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
