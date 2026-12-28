import {useEffect,useRef,useState,type RefObject} from 'react'
import {invoke} from './library'

type Line=[number,number,number,string]
type Moving={node:HTMLDivElement,at:number,width:number,lane:number,mode:number}
type Props={cid:string,video:RefObject<HTMLVideoElement|null>}

export default function Danmaku({cid,video}:Props){
  const layer=useRef<HTMLDivElement>(null)
  const [message,notify]=useState('')
  useEffect(()=>{
    const box=layer.current,media=video.current
    if(!box||!media)return
    let active=true,frame=0,timer=0
    function hint(text:string){
      notify(text)
      timer=window.setTimeout(()=>notify(''),3000)
    }
    invoke!<Line[]>('danmaku',{cid}).then(lines=>{
      if(!active)return
      if(!lines.length){hint('暂无弹幕');return}
      let cursor=0,previous=-1,width=0
      let visible:Moving[]=[]
      function draw(){
        if(!active)return
        frame=requestAnimationFrame(draw)
        const t=media!.currentTime
        const w=box!.clientWidth||window.innerWidth
        if(t===previous&&w===width)return
        if(previous<0||t<previous||t-previous>1||width!==w){
          box!.replaceChildren()
          visible=[]
          let lo=0,hi=lines.length
          while(lo<hi){
            const mid=(lo+hi)>>>1
            if(lines[mid][0]<t-8)lo=mid+1
            else hi=mid
          }
          cursor=lo
          width=w
        }
        previous=t
        visible=visible.filter(row=>{
          if(t-row.at<(row.mode<=3?8:4))return true
          row.node.remove()
          return false
        })
        while(cursor<lines.length&&lines[cursor][0]<=t){
          const [at,mode,color,text]=lines[cursor++]
          const rolling=mode<=3
          if(t-at>=(rolling?8:4))continue
          const first=rolling?2:mode===5?0:10
          const count=rolling?8:2
          let lane=first
          // Leave room for the previous line to clear before accepting another.
          while(lane<first+count&&visible.some(row=>row.lane===lane&&
            (!rolling||at-row.at<8*(row.width+32)/(width+row.width))))lane++
          if(lane>=first+count)continue
          const node=document.createElement('div')
          node.textContent=text
          node.style.color='#'+color.toString(16).padStart(6,'0')
          node.style.top=(lane<10?3+lane*4.4:77+(lane-10)*4.4)+'%'
          box!.append(node)
          const size=node.offsetWidth
          if(rolling&&visible.some(row=>row.lane===lane&&at-row.at<8*(size+32)/(width+size))){
            node.remove()
            continue
          }
          visible.push({node,at,width:size,lane,mode})
        }
        for(const row of visible){
          const x=row.mode<=3?width-(width+row.width)*(t-row.at)/8:(width-row.width)/2
          row.node.style.transform='translate3d('+x+'px,0,0)'
        }
      }
      draw()
    }).catch(()=>{if(active)hint('弹幕加载失败，可关闭后重新开启')})
    return ()=>{active=false;cancelAnimationFrame(frame);window.clearTimeout(timer);box.replaceChildren()}
  },[cid,video])
  return <>
    <div ref={layer} className="danmaku" aria-hidden="true"/>
    {message&&<div className="dm-message" role="status">{message}</div>}
  </>
}
