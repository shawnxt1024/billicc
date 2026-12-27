import QR from './QR'
import React, {useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {action, keys, move, seek, status} from './core'
import './style.css'
import Home,{createCatalog} from './Home'
import {createRegions} from './Categories'

type Invoke = <T>(cmd:string,args?:object)=>Promise<T>
const invoke = (window as Window & {__TAURI__?:{core:{invoke:Invoke}}}).__TAURI__?.core.invoke
const labels = ['播放样片','扫码登录','遥控器检测','退出应用']
const messages = {
  loading:'正在获取二维码', waiting:'等待扫码', scanned:'等待手机确认',
  expired:'二维码已过期', verified:'登录校验通过', error:'登录失败，请重试'
}
type Phase = keyof typeof messages

function App() {
  const [page,go] = useState('home')
  const [catalog]=useState(()=>createCatalog(page=>invoke!('popular',{page})))
  const [index,focus] = useState(0)
  const [last,setLast] = useState('请按遥控器上的任意键')
  const [phase,setPhase] = useState<Phase>('loading')
  const [cells,setCells] = useState<boolean[][]>([])
  const [nickname,setNickname] = useState('')
  useEffect(()=>{catalog.regions=createRegions()},[nickname,catalog])
  const [real,setReal] = useState(false)
  const [saved,setSaved]=useState(false)
  const [offline,setOffline]=useState(false)
  const [busy,setBusy]=useState(!!invoke)
  const [choice,pick]=useState(0)
  async function restore(){
    setBusy(true)
    try{
      const name=await invoke!<string|null>('restore')
      setNickname(name||'')
      setSaved(!!name)
      setOffline(false)
      setNotice('')
    }catch(e){
      setOffline(e!=='expired')
      setNotice(e==='expired'?'登录已过期，请重新扫码':'无法恢复登录，可进入账号页重试')
    }finally{setBusy(false)}
  }
  useEffect(()=>{
    if(invoke)void invoke<boolean>('web_enabled').then(enabled=>{
      setReal(enabled)
      if(enabled)void restore()
      else setBusy(false)
    }).catch(()=>{setNotice('桌面服务不可用');setBusy(false)})
  },[])
  const options=['返回首页',...(offline?['重试恢复']:saved?[]:['记住登录']),'退出登录']
  async function account(i:number){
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
  const [hint,setHint] = useState('准备播放')
  const video = useRef<HTMLVideoElement>(null)
  const [pos,setPos] = useState(0)
  const [exit,setExit] = useState(false)
  const [notice,setNotice] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  useEffect(()=>button.current?.focus(),[index,page,exit,phase,choice,busy])

  useEffect(()=>{
    if (page !== 'login') return
    let active = true
    let accepted = false
    let timer = 0
    const id = crypto.randomUUID()
    setCells([])
    setNickname('')
    setPhase('loading')
    const fail = ()=>{ if (active) setPhase('error') }
    async function poll() {
      try {
        const [code,name] = await invoke!<[number,string|null]>('poll',{id})
        if (!active) return
        const next = status(code)
        if (next==='verified' && !name) return fail()
        if (next==='verified') {
          accepted=true
          setNickname(name!)
          go('home')
          return
        }
        if (next!=='waiting') setCells([])
        setPhase(next)
        if (next==='waiting'||next==='scanned') timer=window.setTimeout(poll,3000)
      } catch { fail() }
    }
    if (real && invoke) {
      invoke<boolean[][]>('start',{id}).then(matrix=>{
        if (!active) return
        setCells(matrix)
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
      setCells([])
      if (!accepted && real && invoke) void invoke('cancel',{id}).catch(()=>{})
    }
  },[page,round,real])

  function open(i:number) {

    focus(i)
    setNotice('')
    setExit(false)
    if(i===1 && (nickname||offline)){pick(0);go('account');return}
    if (i===2) setLast('请按遥控器上的任意键')
    if (i===0) { setHint('准备播放'); setPos(0) }
    go(['player','login','keys','quit'][i])
  }
  function confirmLogin() {
    if (phase==='expired'||phase==='error') restart(r=>r+1)
    else if (!real && phase==='waiting') setPhase('scanned')
    else if (!real && phase==='scanned') setPhase('verified')
    else go('home')
  }
  function quit() {
    if (exit && invoke) void invoke('quit').catch(()=>setNotice('关闭窗口失败'))
    else {
      if (exit) setNotice('浏览器预览请关闭标签页')
      go('home')
    }
  }
  useEffect(()=>{
    const v=video.current
    if(page!=='player'||!v)return
    // WebView2 cannot reliably seek in a bundled asset without byte ranges.
    let url=''
    const controller=new AbortController()
    if(!window.fetch){v.src='/sample.mp4';return}
    window.fetch('/sample.mp4',{signal:controller.signal}).then(r=>r.blob()).then(blob=>{
      if(controller.signal.aborted)return
      url=URL.createObjectURL(blob)
      v.src=url
    }).catch(()=>{if(!controller.signal.aborted)v.src='/sample.mp4'})
    return ()=>{
      controller.abort()
      if(url)URL.revokeObjectURL(url)
    }
  },[page])
  function control(key:string) {
    const v=video.current
    if (!v) return
    if (key==='ok') {
      if (v.error) v.load()
      if (v.paused) void v.play().catch(()=>setHint('无法播放 · 确认重试'))
      else v.pause()
    }
    if (key==='left'||key==='right') v.currentTime=seek(v.currentTime,key==='left'?-10:10,v.duration)
    if (key==='up'||key==='down') {
      v.volume=Math.min(1,Math.max(0,v.volume+(key==='up'?0.1:-0.1)))
      setHint('音量 '+Math.round(v.volume*100)+'%')
    }
  }
  useEffect(()=>{
    function onKey(e:KeyboardEvent) {
      if (e.altKey||e.ctrlKey||e.metaKey) return
      if (page==='keys') setLast(e.key+'  ·  '+e.code+(e.repeat?'  连按':''))
      if (!Object.hasOwn(keys,e.key)) return
      e.preventDefault()
      if(busy || (real && page==='home'))return
      const k=action(e.key,e.repeat)
      if (!k) return
      if (k==='back') {
        setExit(false)
        go(page==='home'?'quit':'home')
      } else if (page==='home') {
        if (k==='ok') open(index)
        else focus(i=>move(i,labels.length,k))
      } else if(page==='account'){
        if(k==='ok')void account(choice)
        else pick(move(choice,options.length,k))
      } else if (page==='quit') {
        if (k==='ok') quit()
        else setExit(k==='right'||k==='down')
      } else if (page==='player') control(k)
      else if (page==='login' && k==='ok') confirmLogin()
      else if (page==='keys' && k==='ok') setLast('OK · '+e.code)
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  })
  const retry=phase==='error'||phase==='expired'
  if(busy)return <main><article>正在处理账号信息…</article></main>
  return <main>
    <header><strong>Bilicc<span>.</span></strong><small>{notice}</small><small>{real?(nickname|| (offline?'账号待恢复':'游客')):'WINDOWS　/　技术预览'}</small></header>
    {page==='account'&&<article>
      <h2>{nickname||'账号待恢复'}</h2>
      <p>{offline?'暂时无法校验已保存的账号':saved?'已记住登录，重启时自动校验':'仅本次运行有效，共用电脑请勿记住登录'}</p>
      <p>退出登录会清除本机凭据，不撤销平台授权</p>
      {options.map((label,i)=><button key={label} ref={i===choice?button:null} onClick={()=>void account(i)}>{label}</button>)}
    </article>}
    {page==='home' && real && <Home catalog={catalog} open={open} account={nickname||(offline?'待恢复':'')}/>}
    {page==='home' && !real && <>
      <section className="hero">
        <div className="orbit"><i/></div>
        <small>本地样片　 /　 00:30</small>
        <h1>光点轨迹</h1>
        <p>H.264　·　640 × 360　·　25 FPS　·　无声</p>
      </section>
      <nav>{labels.map((label,i)=><button key={label} ref={index===i?button:null}
        className={index===i?'selected':''} onClick={()=>open(i)}>{label}</button>)}</nav>
      <footer>{notice||'方向键选择　　OK 确认　　返回键退出'}</footer>
    </>}
    {page==='keys' && <article><small>遥控器检测</small><h2>{last}</h2>
      <p>按方向键或 OK 查看键值，按返回键结束检测</p>
      <p>Esc ／ Backspace ／ BrowserBack</p></article>}
    {page==='player' && <div className="screen">
      <video autoPlay playsInline ref={video}
        onTimeUpdate={e=>setPos(e.currentTarget.currentTime)}
        onPlaying={()=>setHint('播放中')} onPause={()=>setHint('已暂停')}
        onEnded={()=>setHint('播放结束 · 确认重播')} onError={()=>setHint('解码失败 · 确认重试')}/>
      <footer>{hint}　{Math.floor(pos)} / 30 秒　　OK 播放或暂停　　← → 跳转　　↑ ↓ 音量　　返回退出</footer>
    </div>}
    {page==='login' && <article>
      <small>{real?'B 站扫码 · 实验模式':'模拟登录 · 不会连接 B 站'}</small>
      <h2>{messages[phase]}</h2>
      {real && phase==='verified' && <p>当前账号 · {nickname}</p>}
      {real && phase==='waiting' && <QR cells={cells}/>}
      <p>{real?'手机确认后自动返回首页，可在我的账号中记住登录':'按确认模拟扫码和授权，等待 15 秒可测试过期'}</p>
      <button ref={button} onClick={confirmLogin}>{retry?'刷新':!real&&phase==='waiting'?'模拟扫码':
        !real&&phase==='scanned'?'模拟确认':phase==='verified'?'结束测试':'取消'}</button>
      {!real && invoke && <p>真实扫码需启用 web-login 功能</p>}
    </article>}
    {page==='quit' && <article><h2>退出 Bilicc？</h2>
      <button ref={!exit?button:null} onClick={()=>go('home')}>取消</button>
      <button ref={exit?button:null} onClick={()=>{if(exit) quit(); else setExit(true)}}>退出</button>
      <p>{notice}</p></article>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)






