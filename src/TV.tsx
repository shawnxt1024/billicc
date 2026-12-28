import {flushSync} from 'react-dom'
import {createRoot} from 'react-dom/client'
import {Player,type PlatformMedia} from './Watch'

type Config={
  episode:string,paused?:boolean,title:string,index:number,start:number,rate:number,volume:number,step:number,duration?:number,comments?:boolean,
  parts:{name:string,blocked:boolean}[]
}

// The site owns the media source. Only the existing video element and visible quality menu are used.
export function mountTV(cfg:Config,css:string,exit:(time:number,duration:number,next:number,dm?:number)=>void){
  const video=cfg.episode.startsWith('BV')
  if(window.top!==window||location.origin!=='https://www.bilibili.com')return
  if(video){
    if(location.pathname.replace(/\/$/,'')!=='/video/'+cfg.episode||
       Number(new URLSearchParams(location.search).get('p')||1)!==cfg.index+1)return
  }else if(location.pathname!=='/bangumi/play/'+cfg.episode)return
  const loading=document.createElement('div')
  loading.textContent=video?'正在加载 1080P…':'正在加载本集…'
  loading.style.cssText='position:fixed;inset:0;display:grid;place-items:center;color:#cad5ef;background:#050817;font:2.5vh Microsoft YaHei;z-index:2147483647'
  let comments=cfg.comments===true
  let current:HTMLVideoElement|undefined,closed=false
  const host=document.createElement('div')
  const shadow=host.attachShadow({mode:'closed'})
  const sheet=document.createElement('style')
  sheet.textContent=css+
    ':host{all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;color:#f3f6ff;font:2.6vh Microsoft YaHei,Arial,sans-serif}.hud button{pointer-events:auto}'
  shadow.append(sheet)
  const container=document.createElement('div')
  shadow.append(container)
  const root=createRoot(container)
  const pages=cfg.parts.map((part,i)=>({cid:String(i),duration:0,name:part.name,blocked:part.blocked?'不可播放':''}))
  const item={id:video?cfg.episode:'ss',title:cfg.title,cover:null,views:0,author:'',seconds:0,description:''}
  function leave(next=-1){
    if(closed||!current)return
    closed=true
    current.pause()
    const args:[number,number,number]=[Math.floor(current.currentTime),Math.floor(current.duration),next]
    if(cfg.comments===undefined)exit(...args)
    else exit(...args,Number(comments))
  }
  let selectedHD=false
  function attach(v:HTMLVideoElement,player:HTMLElement){
    if(!host.isConnected){
      const style=document.createElement('style')
      // The site reserves a bottom toolbar even when its controls are invisible.
      style.textContent=`
        html[data-bilicc-screen],html[data-bilicc-screen] body { overflow:hidden!important; background:black!important }
        html[data-bilicc-screen] .bili-header,html[data-bilicc-screen] .bili-header__menu { display:none!important }
        [data-bilicc-tv] {
          position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important;
          z-index:2147483645!important; background:black!important; overflow:hidden!important
        }
        [data-bilicc-tv] .bpx-player-control-wrap { visibility:hidden!important }
        [data-bilicc-tv][data-comments=off] .bpx-player-render-dm-wrap,
        [data-bilicc-tv][data-comments=off] .bpx-player-row-dm-wrap,
        [data-bilicc-tv][data-comments=off] .bpx-player-adv-dm-wrap,
        [data-bilicc-tv][data-comments=off] .bpx-player-bas-dm-wrap { visibility:hidden!important }
        [data-bilicc-tv] .bpx-player-sending-area { display:none!important }
        [data-bilicc-tv] .bpx-player-video-area {
          position:absolute!important; inset:0!important; flex:none!important; min-height:100vh!important
        }
        [data-bilicc-tv] .bpx-player-primary-area,
        [data-bilicc-tv] .bpx-player-video-area,
        [data-bilicc-tv] .bpx-player-video-perch,
        [data-bilicc-tv] .bpx-player-video-wrap,
        [data-bilicc-tv] .bpx-player-video-wrap video {
          width:100%!important; height:100%!important; max-height:none!important;
          margin:0!important; padding:0!important; box-sizing:border-box!important
        }
        [data-bilicc-tv] .bpx-player-video-wrap video { object-fit:contain!important; object-position:center!important }
      `
      document.head.append(style)
      document.documentElement.append(host)
    }

    const start=current?.currentTime??cfg.start
    const rate=current?.playbackRate??cfg.rate
    const volume=current?Math.round(current.volume*100):cfg.volume
    current=v
    const options=()=>Array.from(player.querySelectorAll<HTMLElement>('.bpx-player-ctrl-quality [data-value]'))
      .filter(n=>Number(n.dataset.value)>0&&n.ariaDisabled!=='true')
    const name=()=>player.querySelector('.bpx-player-ctrl-quality-result-name')?.textContent?.trim()||v.videoHeight+'P'
    const id=(n:HTMLElement)=>Number(n.dataset.value)
    function setComments(enabled:boolean,initial=false){
      const control=player.querySelector<HTMLInputElement>('.bpx-player-dm-switch input[type=checkbox]')
      if(enabled&&!control)return false
      if(control&&control.checked!==enabled&&(!initial||enabled))control.click()
      if(enabled&&control&&!control.checked)return false
      player.dataset.comments=enabled?'on':'off'
      comments=enabled
      return true
    }
    if(!setComments(comments,true))setComments(false,true)
    const platform:PlatformMedia={
      comments,setComments,
      paused:cfg.paused,element:v,prefs:{rate,volume,step:cfg.step,quality:0},
      qualities(){
        const entries=options()
        const selected=entries.find(n=>n.classList.contains('bpx-state-active')||n.textContent?.trim().startsWith(name()))
        return {quality:selected?id(selected):0,choices:[...new Set(entries.map(id))],url:''}
      },
      select(q){selectedHD=true;options().find(n=>id(n)===q)?.click()},
      label(q){return options().find(n=>id(n)===q)?.textContent?.trim().slice(0,18)||name()}
    }
    flushSync(()=>root.render(<Player key={++generation} platform={platform} item={item} index={cfg.index}
      detail={{pages,profile:''}} start={start} leave={()=>leave()} change={leave}/>))
    player.setAttribute('data-bilicc-tv','')
    document.documentElement.setAttribute('data-bilicc-screen','')
    if(video)v.addEventListener('error',()=>{if(current===v&&!closed)leave(-2)},{once:true})
    if(video&&!selectedHD){
      let attempts=0
      const hdTimer=window.setInterval(()=>{
        if(closed||v!==current||selectedHD){clearInterval(hdTimer);return}
        const hd=options().find(n=>id(n)===80)
        if(hd){
          selectedHD=true
          clearInterval(hdTimer)
          if(!hd.classList.contains('bpx-state-active'))hd.click()
        }else if(++attempts>=24){
          clearInterval(hdTimer)
          leave(-2)
        }
      },250)
    }
    loading.remove()
  }
  let generation=0
  // Cover the page from first paint, before DOMContentLoaded and player initialization.
  const cover=()=>{
    if(!document.documentElement)return
    observer.disconnect()
    document.documentElement.append(loading)
    if(video)setTimeout(()=>{
      if(!current&&!closed){
        closed=true
        exit(0,0,-2,Number(comments))
      }
    },18000)
    else setTimeout(()=>loading.remove(),10000)
  }
  const observer=new MutationObserver(cover)
  observer.observe(document,{childList:true})
  cover()
  document.addEventListener('DOMContentLoaded',()=>{
    setInterval(()=>{
      const v=document.querySelector<HTMLVideoElement>('.bpx-player-video-wrap video')
      const player=v?.closest<HTMLElement>('.bpx-player-container')
      if(!player||!v||v===current||!v.videoWidth||!Number.isFinite(v.duration)||v.duration<=0)return
      // Short previews and pre-rolls stay with the site and must not overwrite full episode progress.
      if(cfg.duration&&v.duration+10<cfg.duration*.9){
        loading.remove()
        return
      }
      attach(v,player)
    },300)
  },{once:true})
}
