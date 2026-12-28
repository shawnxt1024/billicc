import Danmaku from './Danmaku'
import SeasonDetail from './SeasonDetail'
import {rates,settings} from './preferences'
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {limitDirectionRepeats,pageStep,action,clockTime,move,progressKey,resumeAt,seek} from './core'

import {invoke,remember,type Video} from './library'
export type Part={cid:string,name:string,duration:number,badge?:string,blocked?:string,mediaCid?:string}
type Detail={profile:string,pages:Part[],video?:Video,webPlayback?:boolean}
type Source={web1080?:boolean,url:string,quality:number,choices:number[]}
const qualityName=(q:number)=>({16:'360P',32:'480P',64:'720P',80:'1080P'}[q]||String(q))
const reason=(e:unknown)=>({
  preview:'平台仅提供试看，请返回详情扫码查看',drm:'本客户端不支持受保护的正片，请返回详情扫码查看',limited:'请求受限，请稍后再试',restricted:'当前账号或地区无播放权限',unsupported:'暂不支持此视频格式',expired:'登录过期，请重新登录',
  network:'网络连接失败',platform:'平台未提供播放权限或视频不可用'
}[String(e)]||'请求失败，请重试')

function read(key:string){
  try{return localStorage.getItem(key)}catch{return null}
}
function write(key:string,value:string|null){
  try{
    if(value===null)localStorage.removeItem(key)
    else localStorage.setItem(key,value)
  }catch{/* Storage can be disabled. Playback remains available. */}
}
function useRemote(press:(key:string)=>void,capture=false){
  useLayoutEffect(()=>{
    function handle(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
      const k=action(e.key,e.repeat)
      if(capture&&(k||['Enter','Escape','BrowserBack','Backspace'].includes(e.key)))e.stopImmediatePropagation()
      if(k){e.preventDefault();press(k)}
    }
    window.addEventListener('keydown',handle,capture)
    return ()=>window.removeEventListener('keydown',handle,capture)
  })
}

export default function Watch({item,back}:{item:Video,back:()=>void}){
  const series=item.id.startsWith('ss')||item.id.startsWith('ep')
  const [detail,setDetail]=useState<Detail>()
  const [index,setIndex]=useState(0)
  const [cursor,focus]=useState(0)
  const [error,fail]=useState('')
  const [round,retry]=useState(0)
  const [start,play]=useState<number|null>(null)
  const platformPreferred=useRef(false)
  const button=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    let live=true
    invoke!<Detail>(series?'season':'parts',series?{sid:item.id}:{bvid:item.id}).then(info=>{
      if(!live)return
      const last=item.historyCid||read(progressKey(info.profile,item.id,'last'))
      setIndex(Math.max(0,info.pages.findIndex(p=>p.cid===last)))
      setDetail(info)
    }).catch(e=>{if(live)fail(reason(e))})
    return ()=>{live=false}
  },[item.id,round])
  const part=detail?.pages[index]
  const video=detail?.video||item
  const cloud=part&&item.historyCid===part.cid?item.progress:undefined
  const position=part&&detail?resumeAt(Number(read(progressKey(detail.profile,video.id,part.cid))||cloud||0),part.duration):0
  const labels=part?[position?'续播 '+clockTime(position):'播放',...(position?['从头播放']:[]),'返回列表']:error?['重试','返回列表']:['返回列表']
  function choose(i:number){
    if(i===labels.length-1){back();return}
    if(error){fail('');retry(n=>n+1);return}
    if(part)play(i===0?position:0)
  }
  useEffect(()=>{if(start===null)button.current?.focus()},[start,cursor,detail,error])
  useRemote(k=>{
    if(start!==null||series&&detail)return
    if(k==='back')back()
    else if(k==='ok')choose(cursor)
    else if(k==='up'||k==='down'){
      if(detail){setIndex(move(index,detail.pages.length,k));focus(0)}
    }else focus(move(cursor,labels.length,k))
  })
  useEffect(()=>{
    if(series||start!==null||!detail)return
    function flip(e:KeyboardEvent){
      const delta=pageStep(e)
      if(delta&&detail?.pages[index+delta]){setIndex(index+delta);focus(0)}
    }
    window.addEventListener('keydown',flip)
    return ()=>window.removeEventListener('keydown',flip)
  },[series,start,detail,index])
  if(start!==null&&detail&&part)return <Player key={part.cid} item={detail.video||item} detail={detail} preferPlatform={platformPreferred}
    index={index} start={start} leave={()=>{play(null);focus(0)}} change={i=>{
      const p=detail.pages[i]
      setIndex(i)
      play(resumeAt(Number(read(progressKey(detail.profile,video.id,p.cid))),p.duration))
    }}/>
  if(series&&detail)return <SeasonDetail video={detail.video||item} episodes={detail.pages} index={index}
    select={setIndex} position={position} play={play} back={back}/>
  return <article className="info watch">
    <small>{item.id}　·　{video.author}　·　{item.badge&&item.historyCid?item.badge:video.views.toLocaleString()+' 次播放'}</small>
    <h2>{video.title}</h2>
    <p>{video.description||'暂无简介'}</p>
    {part&&detail?<div className="part">
      {detail.pages.length>1&&<button disabled={!index} onClick={()=>{setIndex(index-1);focus(0)}}>上一 P</button>}
      <b>P{index+1} / {detail.pages.length}　{part.name}　{clockTime(part.duration)}</b>
      {detail.pages.length>1&&<button disabled={index===detail.pages.length-1} onClick={()=>{setIndex(index+1);focus(0)}}>下一 P</button>}
    </div>:<p role="status">{error||'正在获取详情…'}</p>}
    {labels.map((label,i)=><button key={i} ref={cursor===i?button:null} onClick={()=>choose(i)}>{label}</button>)}
    <footer>↑ ↓ 或 PgUp / PgDn 切换分 P　　← → 选择操作　　OK 确认　　返回键回到列表</footer>
  </article>
}

export type PlatformMedia={
  comments:boolean,setComments:(enabled:boolean)=>boolean,
  element:HTMLVideoElement,prefs:ReturnType<typeof settings>,
  paused?:boolean,qualities:()=>Source,select:(quality:number)=>void,
  label:(quality:number)=>string
}
type PlayerProps={platform?:PlatformMedia,preferPlatform?:{current:boolean},item:Video,detail:Detail,index:number,start:number,leave:()=>void,change:(i:number)=>void}

export function Player({platform,preferPlatform,item,detail,index,start,leave,change}:PlayerProps){
  const series=item.id.startsWith('ss')
  const partLabel=(i:number)=>series?'第 '+(i+1)+' 集':'P'+(i+1)
  const [prefs]=useState(()=>platform?.prefs??settings())
  const part=detail.pages[index]
  const key=progressKey(detail.profile,item.id,part.cid)
  const video=useRef<HTMLVideoElement>(platform?.element??null)
  const [source,setSource]=useState<Source|undefined>(()=>platform?.qualities())
  const [error,fail]=useState('')
  const [message,say]=useState('')
  const [waiting,wait]=useState(true)
  const [paused,pause]=useState(true)
  const [ended,finish]=useState(false)
  const [returning,chooseReturn]=useState(false)
  useLayoutEffect(()=>platform?limitDirectionRepeats():undefined,[platform])
  const [pos,update]=useState(start)
  const [duration,length]=useState(part.duration)
  const [comments,setComments]=useState(()=>platform?.comments??(read('bilicc.danmaku')==='on'))
  const [menu,focus]=useState(-1)
  const [adjust,setAdjust]=useState(false)
  const [option,pick]=useState(0)
  const [volume,level]=useState(prefs.volume)
  const [rate,speed]=useState(prefs.rate)
  const [preview,show]=useState<number|null>(null)
  const [busy,loading]=useState(false)
  const sequence=useRef(0)
  const target=useRef(start)
  const autoplay=useRef(true)
  const lastSave=useRef(0)
  const ready=useRef(false)
  const previous=useRef<Source|null>(null)
  const selected=useRef<HTMLButtonElement>(null)

  function save(v=video.current){
    if(platform||!v||!ready.current||!Number.isFinite(v.duration))return
    write(progressKey(detail.profile,item.id,'last'),part.cid)
    const t=resumeAt(v.currentTime,v.duration)
    write(key,t&&!v.ended?String(t):null)
    remember(detail.profile,item,part.cid,index+1,v.duration,v.ended?0:t)
    lastSave.current=v.currentTime
  }
  function close(){
    save()
    leave()
  }
  const opening=useRef(false)
  async function official(fallback?:Source){
    if(opening.current)return
    opening.current=true
    const id=++sequence.current
    const native=video.current
    if(fallback&&ready.current&&native){
      target.current=native.currentTime
      autoplay.current=!native.paused
      save(native)
      native.pause()
    }
    function restoreMP4(){
      if(!fallback)return
      ready.current=false
      previous.current=null
      wait(true)
      setSource({...fallback,web1080:false,choices:fallback.choices.filter(q=>q!==80)})
      say('高清加载失败，已切回 '+qualityName(fallback.quality))
    }
    wait(false)
    loading(true)
    fail('')
    try{
      const result=await invoke!<{time:number,duration:number,next:number,dm?:number}|null>(fallback?'official_video':'official_episode',{
        ...(fallback?{bvid:item.id,page:index+1}:{episode:part.cid}),tv:{index,comments,step:prefs.step,volume,rate,duration:part.duration,
          paused:fallback&&!autoplay.current,
          start:ready.current?video.current?.currentTime:start,title:item.title,parts:detail.pages.map(p=>({name:p.name,blocked:!!p.blocked})),
        }
      })
      if(id!==sequence.current)return
      if(fallback&&result?.next===-2){
        if(result.time>0&&result.time<part.duration)target.current=result.time
        restoreMP4()
        return
      }
      if(result?.dm===0||result?.dm===1)write('bilicc.danmaku',result.dm?'on':'off')
      if(result&&result.duration>0&&result.duration<86400&&result.time>=0&&result.time<=result.duration){
        if(series&&preferPlatform)preferPlatform.current=true
        ready.current=false
        const t=resumeAt(result.time,result.duration)
        write(progressKey(detail.profile,item.id,'last'),part.cid)
        write(key,t?String(t):null)
        remember(detail.profile,item,part.cid,index+1,result.duration,t)
        if(result.next!==index&&detail.pages[result.next]&&!detail.pages[result.next].blocked){
          change(result.next)
          return
        }
      }
      close()
    }catch(e){
      if(id===sequence.current&&fallback){restoreMP4();return}
      if(id===sequence.current)fail(e==='expired'?'网页登录状态已变更，请在我的账号中重新登录':'官方播放页打开失败，请返回详情扫码观看')
    }finally{opening.current=false;if(id===sequence.current)loading(false)}
  }
  async function load(q:number){
    if(platform){platform.select(q);return}
    if(opening.current)return
    if(!series&&q===80&&source?.web1080&&!error){void official(source);return}
    const id=++sequence.current
    loading(true)
    say('')
    try{
      if(part.blocked)throw 'restricted'
      if(series&&detail.webPlayback){void official();return}
      const next=series?await invoke!<Source>('episode_stream',{sid:item.id,episode:part.cid,quality:q})
        :await invoke!<Source>('stream',{bvid:item.id,cid:part.cid,quality:q})
      if(id!==sequence.current)return
      if(!series&&q===80&&next.web1080){await official(next);return}
      if(series&&preferPlatform?.current){void official();return}
      const v=video.current
      if(v&&ready.current){
        if(!error&&next.quality===source?.quality){say('当前已是可用画质');return}
        save(v)
        target.current=v.currentTime
        autoplay.current=!v.paused||!!error
      }
      previous.current=ready.current&&!error&&source?source:null
      ready.current=false
      fail('')
      wait(true)
      finish(false)
      if(next.quality!==q)say('实际画质 '+qualityName(next.quality))
      setSource(next)
    }catch(e){
      if(id===sequence.current){
        if(source&&!error)say(reason(e))
        else if(series&&e==='unsupported')void official()
        else{fail(reason(e));wait(false)}
      }
    }finally{if(id===sequence.current)loading(false)}
  }
  useLayoutEffect(()=>{
    const v=video.current
    if(platform&&v){
      const refresh=()=>setSource(platform.qualities())
      const tick=()=>update(v.currentTime)
      const playing=()=>{wait(false);pause(false);finish(false);say('')}
      const stop=()=>pause(true)
      const buffering=()=>wait(true)
      const canPlay=()=>{wait(false);refresh()}
      const end=(event:Event)=>{
        event.stopImmediatePropagation()
        finish(true);pause(true);wait(false);focus(-1);setAdjust(false);show(null)
      }
      const events:Record<string,EventListener>={timeupdate:tick,playing,pause:stop,waiting:buffering,canplay:canPlay}
      for(const [event,handler] of Object.entries(events))v.addEventListener(event,handler)
      window.addEventListener('ended',endIfCurrent,true)
      function endIfCurrent(e:Event){if(e.target===v)end(e)}
      ready.current=true
      length(v.duration)
      wait(false)
      v.volume=prefs.volume/100
      v.muted=prefs.volume===0
      v.playbackRate=prefs.rate
      v.currentTime=seek(start,0,v.duration)
      if(platform.paused){v.pause();pause(true)}
      else void v.play().catch(()=>say('按确认播放'))
      const timer=window.setInterval(refresh,1500)
      return ()=>{
        window.clearInterval(timer)
        window.removeEventListener('ended',endIfCurrent,true)
        for(const [event,handler] of Object.entries(events))v.removeEventListener(event,handler)
      }
    }
    void load(prefs.quality)
    const flush=()=>save(v)
    window.addEventListener('pagehide',flush)
    return ()=>{sequence.current++;flush();window.removeEventListener('pagehide',flush)
      if(v){v.pause();v.removeAttribute('src');v.load()}}
  },[])
  useEffect(()=>{
    if(platform||!source||!video.current)return
    const v=video.current
    v.src=source.url
    v.load()
  },[source])
  function jump(t:number){
    const v=video.current
    if(v&&ready.current){v.currentTime=t;update(t);finish(false)}
    show(null)
  }
  useEffect(()=>{
    function suspend(){
      if(document.visibilityState!=='hidden')return
      show(null)
      save()
    }
    document.addEventListener('visibilitychange',suspend)
    return ()=>document.removeEventListener('visibilitychange',suspend)
  },[])
  useEffect(()=>{
    if(preview===null)return
    const timer=window.setTimeout(()=>{
      if(document.visibilityState==='hidden')show(null)
      else jump(preview)
    },300)
    return ()=>window.clearTimeout(timer)
  },[preview])
  useEffect(()=>{
    if(menu<0||adjust||paused||busy)return
    const timer=window.setTimeout(()=>focus(-1),5000)
    return ()=>window.clearTimeout(timer)
  },[menu,adjust,paused,busy])
  useEffect(()=>{
    if(!ended&&!error)chooseReturn(false)
    selected.current?.focus()
  },[menu,error,ended,adjust,returning])
  useEffect(()=>{
    if(returning||!series||!ended||!detail.pages[index+1]||detail.pages[index+1].blocked)return
    const timer=window.setTimeout(()=>change(index+1),5000)
    return ()=>window.clearTimeout(timer)
  },[series,ended,index,detail,returning])
  function toggle(){
    const v=video.current
    if(!v||busy)return
    if(error){void load(source?.quality||prefs.quality);return}
    if(ended&&index+1<detail.pages.length&&!detail.pages[index+1].blocked){change(index+1);return}
    if(!source)return
    if(v.ended||ended)jump(0)
    if(v.paused)void v.play().catch(()=>say('请按确认继续播放'))
    else v.pause()
  }
  const qualityLabel=platform?.label??qualityName
  const qualities=source?.choices||[]
  const labels=[paused?'播放':'暂停','进度','音量 '+volume+'%',rate+'×',qualityLabel(source?.quality||prefs.quality),partLabel(index),comments?'弹幕开':'弹幕关','退出']
  const choices=[[],[],[],rates,qualities,detail.pages,[]][Math.max(0,menu)]
  function activate(i:number){
    if(i===0){toggle();focus(-1);return}
    if(i===7){close();return}
    if(i===6){
      focus(i)
      if(platform&&!platform.setComments(!comments)){say('本集暂不支持弹幕');return}
      if(!platform)write('bilicc.danmaku',comments?'off':'on')
      setComments(!comments)
      return
    }
    if(i===4&&!qualities.length){say('平台暂未提供可选画质');return}
    focus(i)
    pick([0,pos,volume,rates.indexOf(rate),Math.max(0,qualities.indexOf(source?.quality||prefs.quality)),index][i])
    setAdjust(true)
  }
  function commit(){
    const v=video.current
    setAdjust(false)
    if(menu===1)jump(option)
    if(menu===2&&v){v.muted=option===0;v.volume=option/100;level(option)}
    if(menu===3&&v){v.playbackRate=rates[option];speed(rates[option])}
    if(menu===4&&qualities[option]!==source?.quality)void load(qualities[option])
    if(menu===5&&option!==index){
      if(detail.pages[option].blocked)say('当前集不可播放')
      else change(option)
    }
  }
  useRemote(k=>{
    if(ended||error){
      if(k==='back'||(k==='ok'&&returning))close()
      else if(!busy&&k==='ok')toggle()
      else if(k==='left'||k==='right'||k==='up'||k==='down')chooseReturn(k==='right'||k==='down')
      return
    }
    if(k==='back'){
      if(preview!==null)show(null)
      else if(adjust)setAdjust(false)
      else if(menu>=0)focus(-1)
      else close()
      return
    }
    if(busy)return
    say('')
    if(!source)return
    if(adjust){
      if(k==='ok'){commit();return}
      const sign=k==='right'||k==='up'?1:-1
      if(menu===1)pick(seek(option,sign*prefs.step,duration))
      else if(menu===2)pick(seek(option,sign*5,100))
      else pick(move(option,choices.length,k))
    }else if(menu>=0){
      if(k==='ok')activate(menu)
      else focus(move(menu,labels.length,k))
    }else if(k==='up'||k==='down'){show(null);focus(0)}
    else if(k==='ok'){if(preview!==null)jump(preview);else toggle()}
    else if(ready.current)show(seek(preview??pos,k==='right'?prefs.step:-prefs.step,duration))
  },!!platform)
  useEffect(()=>{
    function skip(e:KeyboardEvent){
      if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
      const media=e.key===' '||e.key==='MediaPlayPause'
      if(!media&&e.key!=='PageUp'&&e.key!=='PageDown')return
      e.stopImmediatePropagation()
      e.preventDefault()
      if(e.repeat||busy||opening.current)return
      if(media){
        if(!ended&&!error&&source){show(null);toggle()}
        return
      }
      const next=index+pageStep(e)
      if(detail.pages[next]&&!detail.pages[next].blocked)change(next)
    }
    window.addEventListener('keydown',skip,true)
    return ()=>window.removeEventListener('keydown',skip,true)
  })
  const display=adjust&&menu===1?option:preview??pos
  const adjustment=adjust?['',clockTime(option),option+'%',rates[option]+'×',qualityLabel(qualities[option]),partLabel(option)+' '+(detail.pages[option]?.name||'')][menu]:''
  const visible=paused||waiting||busy||menu>=0||preview!==null||error||ended||message
  return <div className="screen online">
    {!platform&&<video ref={video} playsInline onClick={()=>{if(menu<0)focus(0);else focus(-1)}}
      onLoadedMetadata={e=>{
        const v=e.currentTarget
        if(!Number.isFinite(v.duration))return
        length(v.duration)
        v.volume=volume/100
        v.playbackRate=rate
        v.currentTime=seek(target.current,0,v.duration)
        ready.current=true
        if(autoplay.current)void v.play().catch(()=>{wait(false);say('按确认播放')})
        else wait(false)
      }}
      onTimeUpdate={e=>{
        const v=e.currentTarget
        if(!ready.current)return
        update(v.currentTime)
        if(Math.abs(v.currentTime-lastSave.current)>=10)save(v)
      }}
      onPlaying={()=>{wait(false);pause(false);finish(false);say('')}}
      onPause={()=>{pause(true);save()}} onWaiting={()=>wait(true)}
      onCanPlay={()=>{previous.current=null;wait(false)}}
      onEnded={()=>{finish(true);save();focus(-1);setAdjust(false);show(null)}}
      onError={()=>{
        if(previous.current){
          ready.current=false
          setSource(previous.current)
          previous.current=null
          say('切换失败，正在恢复原画质')
        }else if(source){
          if(series){void official();return}
          fail('视频加载失败或格式不可用')
          wait(false)
          focus(-1)
          show(null)
          setAdjust(false)
        }
      }}/>}
    {!platform&&comments&&source&&!error&&!opening.current&&<Danmaku cid={part.mediaCid||part.cid} video={video}/>}
    {visible&&<div className="hud">
      <b>{partLabel(index)}　{item.title}　{series?part.name:null}</b>
      <progress max={duration||1} value={display}/>
      <small>{clockTime(display)} / {clockTime(duration)}　 {error||message||(busy?'正在获取播放地址…':waiting?'缓冲中…':ended?(!returning&&series&&detail.pages[index+1]&&!detail.pages[index+1].blocked?'播放结束，5 秒后播放下一集':'播放结束'):paused?'已暂停':'播放中')}</small>
      {error||ended?<div><button ref={returning?null:selected} onClick={toggle}>{error?'重试':index+1<detail.pages.length&&!detail.pages[index+1].blocked?(series?'下一集':'下一 P'):'重播'}</button>
        <button ref={returning?selected:null} onClick={close}>返回详情</button></div>
      :adjust?<p>{adjustment}　　方向键调整　 OK 应用　 返回取消</p>
      :menu>=0?<div>{labels.map((label,i)=><button key={i} ref={i===menu?selected:null} onClick={()=>activate(i)}>{label}</button>)}</div>
      :<p>{preview!==null?'松开定位　返回取消':'OK 播放或暂停　　← → 跳转 '+prefs.step+' 秒　　↑ ↓ 控制栏　　返回详情'}</p>}
    </div>}
  </div>
}
