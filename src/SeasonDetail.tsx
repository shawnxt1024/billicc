import React,{useEffect,useRef,useState} from 'react'
import {pageStep,action,clockTime,gridMove,move} from './core'
import {invoke,type Video} from './library'
import type {Part} from './Watch'
import QR from './QR'

type Props={
  video:Video,episodes:Part[],index:number,select:(i:number)=>void,
  position:number,play:(t:number)=>void,back:()=>void
}
const columns=5
const perPage=columns*3
export default function SeasonDetail({video,episodes,index,select,position,play,back}:Props){
  const [cursor,focus]=useState(0)
  const [grid,enter]=useState(false)
  const [matrix,display]=useState<boolean[][]>()
  const [note,notify]=useState('')
  const active=useRef<HTMLButtonElement>(null)
  const seq=useRef(0)
  const part=episodes[index]
  const start=Math.floor(index/perPage)*perPage
  const page=episodes.slice(start,start+perPage)
  const labels=[
    ...(!part||part.blocked?[]:position?['续播 '+clockTime(position),'从头播放']:['播放']),
    ...(episodes.length>1?['选集']:[]),...(part?['官方播放页','扫码观看']:[]),'返回片库'
  ]
  function change(i:number){
    if(i<0||i>=episodes.length)return
    seq.current++
    select(i)
    notify('')
    focus(0)
  }
  function choose(i:number){
    seq.current++
    const label=labels[i]
    if(label==='返回片库'){back();return}
    if(label==='选集'){enter(true);return}
    if(label==='官方播放页'){
      const id=++seq.current
      focus(i)
      notify('')
      invoke!('official_episode',{episode:part.cid}).catch(()=>{
        if(id===seq.current)notify('打开失败，请尝试扫码观看')
      })
      return
    }
    if(label==='扫码观看'){
      const id=++seq.current
      focus(i)
      invoke!<boolean[][]>('episode_qr',{episode:part.cid}).then(cells=>{
        if(id===seq.current)display(cells)
      }).catch(()=>{if(id===seq.current)notify('无法生成二维码，请重试')})
      return
    }
    if(part&&!part.blocked)play(i===0?position:0)
  }
  useEffect(()=>()=>{seq.current++},[])
  useEffect(()=>{active.current?.focus()},[index,cursor,grid,matrix])
  useEffect(()=>{
    function handle(e:KeyboardEvent){
      if(e.altKey||e.ctrlKey||e.metaKey)return
      const delta=pageStep(e)
      if(delta){
        const next=start+delta*perPage
        if(!matrix&&next>=0&&next<episodes.length){
          enter(true)
          change(Math.min(next+index-start,episodes.length-1))
        }
        return
      }
      const k=action(e.key,e.repeat)
      if(!k)return
      e.preventDefault()
      if(matrix){if(k==='back'||k==='ok')display(undefined);return}
      if(grid){
        if(k==='back'||k==='up'&&index-start<columns){enter(false);focus(0);return}
        if(k==='ok'){focus(0);enter(false);return}
        const i=index-start
        const target=gridMove(i,page.length,k,columns,true)
        const row=Math.floor(i/columns)
        if(i!==target)change(start+target)
        else if(k==='left'&&start>0)change(start-perPage+(row+1)*columns-1)
        else if(k==='right'&&start+perPage<episodes.length){
          const remaining=episodes.length-start-perPage
          const lastRow=Math.floor((remaining-1)/columns)
          change(start+perPage+Math.min(row,lastRow)*columns)
        }
      }else if(k==='back')back()
      else if(k==='ok')choose(cursor)
      else if(k==='down'&&episodes.length>1){seq.current++;enter(true)}
      else if(k==='left'||k==='right'){seq.current++;focus(move(cursor,labels.length,k))}
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  })
  if(matrix)return <article className="phone">
    <h2>扫码打开 B 站官方播放页</h2><p>{video.title}　{part.name}</p>
    <QR cells={matrix} label="官方分集播放页"/>
    <div><button ref={active} onClick={()=>display(undefined)}>返回选集</button></div>
  </article>
  return <section className="season">
    <div className="synopsis">
      {video.cover&&<img src={video.cover} alt="" referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}
      <div>
        <small>{[video.author,video.badge,video.views?video.views.toLocaleString()+' 次播放':''].filter(Boolean).join('　·　')||'片库'}</small>
        <h2>{video.title}</h2>
        <p>{video.description||'暂无简介'}</p>
        <b>{part?[part.name,part.duration?clockTime(part.duration):'',part.badge,part.blocked,note].filter(Boolean).join('　'): '尚无可选正片'}</b>
        <div className="season-actions">{labels.map((label,i)=>
          <button key={label} ref={!grid&&cursor===i?active:null} onClick={()=>choose(i)}>{label}</button>)}</div>
      </div>
    </div>
    {episodes.length>1&&<>
      <div className="pager"><b>选集　{start+1} – {start+page.length} / {episodes.length}</b>
        <button disabled={!start} onClick={()=>{enter(true);change(start-perPage)}}>上一页</button>
        <button disabled={start+perPage>=episodes.length} onClick={()=>{enter(true);change(start+perPage)}}>下一页</button>
      </div>
      <div className="episodes">{page.map((ep,i)=><button key={ep.cid}
        className={index===start+i?'chosen':''} ref={grid&&index===start+i?active:null}
        onClick={()=>{change(start+i);enter(false)}}>
        <b>{ep.name||'第 '+(start+i+1)+' 集'}</b>
        <small>{ep.blocked||ep.badge||clockTime(ep.duration)}</small>
      </button>)}</div>
    </>}
    <footer>{grid?'方向键选集　　左右边缘翻页　　OK 选择本集　　返回操作栏':
      (labels[cursor]==='官方播放页'?'官方页可使用当前登录　Esc 返回　　':'← → 选择操作　　')+(episodes.length>1?'↓ 选集　　':'')+'OK 确认　　返回列表'}</footer>
  </section>
}
