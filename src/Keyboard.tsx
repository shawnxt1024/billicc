import React,{useEffect,useRef,useState} from 'react'
import dict from './syllables.json'
import {action,move} from './core'

const letters=['abcdefghi','jklmnopqr','stuvwxyz0','123456789']
const tools=['拼音','空格','删除','清空','搜索']
const words:Record<string,string[]>={yinyue:['音乐'],dianying:['电影'],youxi:['游戏'],donghua:['动画'],meishi:['美食'],jiaocheng:['教程'],keji:['科技'],jilupian:['纪录片'],dongman:['动漫'],xuexi:['学习']}
const syllables:Record<string,string>=dict

export default function Keyboard({initial,submit,back}:{initial:string,submit:(s:string)=>void,back:()=>void}){
  const [text,change]=useState(initial)
  const [sound,type]=useState('')
  const [chinese,toggle]=useState(true)
  const [row,setRow]=useState(1)
  const [col,setCol]=useState(0)
  const [page,setPage]=useState(0)
  const [hint,notify]=useState('')
  const ref=useRef<HTMLButtonElement>(null)
  const candidates=[...new Set([...(Object.hasOwn(words,sound)?words[sound]:[]),...Array.from(Object.hasOwn(syllables,sound)?syllables[sound]:'')])]
  const batch=candidates.slice(page*7,page*7+7)
  const rows=[batch.length?['‹',...batch,'›']:[],...letters.map(s=>Array.from(s)),[chinese?'拼音':'英文',...tools.slice(1)]]
  function focus(r:number,c:number){
    setRow(r)
    setCol(Math.min(rows[r].length-1,c))
  }
  function reset(){
    type('')
    setPage(0)
    if(row===0)focus(1,0)
  }
  function append(s:string){
    change((text+s).slice(0,64))
    reset()
  }
  function input(label:string){
    notify('')
    if(label==='‹'||label==='›'){
      const next=page+(label==='‹'?-1:1)
      if(next>=0&&next*7<candidates.length){setPage(next);setCol(1)}
    }else if(label==='搜索'){
      const query=(text+sound).trim()
      if(!query){notify('请先输入关键词');return}
      submit(query.slice(0,64))
    }else if(label==='删除'){
      if(sound){type(sound.slice(0,-1));setPage(0)}
      else change(Array.from(text).slice(0,-1).join(''))
    }else if(label==='清空'){change('');reset()}
    else if(label==='英文'||label==='拼音'){toggle(!chinese);append(sound)}
    else if(label==='空格')append(sound+' ')
    else if(chinese&&/^[a-z]$/.test(label)){type((sound+label).slice(0,12));setPage(0)}
    else if(/^\d$/.test(label))append(sound+label)
    else {append(label);if(!/^[a-z]$/.test(label))focus(1,0)}
  }
  useEffect(()=>{ref.current?.focus()},[row,col,page,sound])
  useEffect(()=>{
    function press(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey)return
      const k=action(e.key,e.repeat)
      if(!k)return
      e.preventDefault()
      if(k==='back'){
        if(sound)reset()
        else back()
      }else if(k==='ok')input(rows[row][col])
      else if(k==='left'||k==='right')focus(row,move(col,rows[row].length,k))
      else if(k==='up'&&row===1&&batch.length)focus(0,Math.min(Math.max(1,col),batch.length))
      else if(k==='up'||k==='down')focus(Math.max(batch.length?0:1,move(row,rows.length,k)),col)
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  return <section className="keyboard">
    <div className="query">{text||(!sound&&'输入关键词')} <span>{sound}</span></div>
    {rows.map((line,r)=><div key={r} className={'keyrow row'+r}>
      {!line.length&&<small>{hint||(chinese?'拼音选字 · ü 用 v 输入':'英文和数字直接输入')}</small>}
      {line.map((label,c)=><button key={c} ref={row===r&&col===c?ref:null}
        onClick={()=>{focus(r,c);input(label)}}>{label}</button>)}
    </div>)}
    <footer>方向键移动　　OK 输入　　上方选字　　下方切换输入法或搜索　　返回取消拼音或退出</footer>
  </section>
}



