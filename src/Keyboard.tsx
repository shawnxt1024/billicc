import React,{useEffect,useMemo,useRef,useState} from 'react'
import {action,move} from './core'
import {invoke} from './library'
import {candidates,localMatches} from './searchWords'

const letters=['abcdefghi','jklmnopqr','stuvwxyz0','123456789']
const onlineKey='bilicc.suggestions'
const perPage=5
function read(key:string){
  try{return localStorage.getItem(key)}catch{return null}
}
function history(key:string){
  try{
    const data:unknown=JSON.parse(read(key)||'[]')
    if(Array.isArray(data))return data.filter((s):s is string=>typeof s==='string'&&!!s&&s.length<=64).slice(0,12)
  }catch{}
  return []
}

export default function Keyboard({initial,submit,back}:{initial:string,submit:(s:string)=>void,back:()=>void}){
  const [text,change]=useState(initial)
  const [sound,type]=useState('')
  const [chinese,toggle]=useState(true)
  const [compose,setCompose]=useState(false)
  const [online,enable]=useState(()=>read(onlineKey)!=='off')
  const [row,setRow]=useState(1)
  const [col,setCol]=useState(0)
  const [page,setPage]=useState(0)
  const [hint,notify]=useState('')
  const [recent,setRecent]=useState<string[]>([])
  const [clearing,confirmClear]=useState(false)
  const storage=useRef('')
  const ref=useRef<HTMLButtonElement>(null)
  const [hot,setHot]=useState<string[]>([])
  const [suggestions,setSuggestions]=useState<{term:string,words:string[]}>()
  const [frozen,freeze]=useState<string[]>()
  const query=(text+sound).trim().slice(0,64)
  const [physical,setPhysical]=useState(false)
  const [typed,mark]=useState(false)
  useEffect(()=>{
    let live=true
    invoke!<string>('profile').then(profile=>{
      if(!live||!profile)return
      storage.current='bilicc.search:'+profile
      setRecent(history(storage.current))
    }).catch(()=>{})
    return ()=>{live=false}
  },[])
  useEffect(()=>{
    if(!online){setHot([]);return}
    let live=true
    invoke!<string[]>('search_suggestions',{term:''}).then(words=>{if(live)setHot(words)}).catch(()=>{})
    return ()=>{live=false}
  },[online])
  useEffect(()=>{
    setSuggestions(undefined)
    if(!online||!typed||query.length<2)return
    let live=true
    const timer=window.setTimeout(()=>{
      invoke!<string[]>('search_suggestions',{term:query}).then(words=>{
        if(live)setSuggestions({term:query,words})
      }).catch(()=>{})
    },350)
    return ()=>{live=false;window.clearTimeout(timer)}
  },[query,online,typed])
  const local=useMemo(()=>localMatches(sound,recent,hot),[sound,recent,hot])
  const remote=online&&suggestions?.term===query?suggestions.words:[]
  const options=frozen??(!query?hot:candidates(sound,local,remote))
  const batch=options.slice(page*perPage,(page+1)*perPage)
  const tools=[chinese?'拼音':'英文','空格','删除','清空',compose?'组词模式':'直搜模式',online?'联想开':'联想关','搜索']
  const rows=[batch.length?['‹',...batch,'›']:[],...letters.map(s=>Array.from(s)),tools]
  if(recent.length)rows.push([...recent.slice(0,4),clearing?'确认清除':'清除记录'])
  function focus(r:number,c:number){
    if(r===0&&!frozen)freeze(options)
    if(r!==0&&frozen){freeze(undefined);setPage(0)}
    if(r!==6||c!==rows[6]?.length-1)confirmClear(false)
    setRow(r)
    setCol(Math.min(rows[r].length-1,c))
  }
  function reset(){
    type('')
    freeze(undefined)
    setPage(0)
    if(row===0)focus(1,0)
  }
  function append(s:string){
    change((text+s).slice(0,64))
    reset()
    focus(1,0)
  }
  function search(value:string){
    const term=value.trim().slice(0,64)
    if(!term){notify('请先输入关键词');return}
    if(storage.current){
      try{localStorage.setItem(storage.current,JSON.stringify([term,...recent.filter(w=>w!==term)].slice(0,12)))}catch{}
    }
    submit(term)
  }
  function input(r:number,c:number){
    setPhysical(false)
    const label=rows[r]?.[c]
    if(!label)return
    notify('')
    if(r===6){
      if(c!==rows[r].length-1){search(label);return}
      if(!clearing){confirmClear(true);return}
      try{localStorage.removeItem(storage.current);setRecent([]);focus(5,0)}
      catch{notify('清除失败')}
      return
    }
    if(r===0){
      if(c===0||c===rows[0].length-1){
        const next=page+(c===0?-1:1)
        if(next>=0&&next*perPage<options.length){setPage(next);setCol(1)}
        return
      }
      const word=text&&label.startsWith(text)&&!local.includes(label)?label.slice(text.length):label
      if(sound&&(compose||Array.from(label).length===1))append(word)
      else search(sound?text+word:label)
      return
    }
    if(r===5&&label==='搜索'){search(query);return}
    if(c===4&&r===5){setCompose(!compose);return}
    if(c===5&&r===5){
      enable(!online)
      try{localStorage.setItem(onlineKey,online?'off':'on')}catch{}
      return
    }
    write(label)
  }
  function write(label:string){
    mark(true)
    if(label==='删除'){
      if(sound){type(sound.slice(0,-1));setPage(0)}
      else change(Array.from(text).slice(0,-1).join(''))
    }else if(label==='清空'){change('');reset()}
    else if(label==='英文'||label==='拼音'){toggle(!chinese);change(text+sound);reset()}
    else if(label==='空格'){change((text+sound+' ').slice(0,64));reset()}
    else if(chinese&&/^[a-z]$/.test(label)){type((sound+label).slice(0,64-text.length));setPage(0)}
    else {change((text+sound+label).slice(0,64));reset()}
  }
  useEffect(()=>{ref.current?.focus()},[row,col,page,sound])
  useEffect(()=>{
    function press(e:KeyboardEvent){
      if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
      const erase=e.key==='Backspace'&&!!(text||sound)&&!clearing
      if(erase||/^[a-z0-9]$/i.test(e.key)||e.key===' '){
        e.preventDefault()
        if(e.repeat&&!erase)return
        focus(1,0)
        setPhysical(true)
        notify('')
        write(erase?'删除':e.key===' '?'空格':e.key.toLowerCase())
        return
      }
      const k=action(e.key,e.repeat)
      if(!k)return
      e.preventDefault()
      setPhysical(false)
      if(k==='ok'&&physical&&query){
        if(sound&&batch.length)input(0,1)
        else search(query)
        return
      }
      if(k==='back'){
        if(clearing)confirmClear(false)
        else if(sound)reset()
        else back()
      }else if(k==='ok')input(row,col)
      else if(k==='left'||k==='right')focus(row,move(col,rows[row].length,k))
      else if(k==='up'&&row===1&&batch.length)focus(0,1)
      else if(k==='up'||k==='down')focus(Math.max(batch.length?0:1,move(row,rows.length,k)),col)
    }
    window.addEventListener('keydown',press)
    return ()=>window.removeEventListener('keydown',press)
  })
  return <section className="keyboard">
    <div className="query"><small>{!query&&hot.length?'B站热搜':batch.length?'候选 '+(page+1)+' / '+Math.ceil(options.length/perPage):'搜索'}</small>
      <b>{row===0&&col>0&&col<=batch.length?batch[col-1]:row===6&&col<4&&recent[col]?recent[col]:<>{text||(!sound&&'输入关键词')}<span>{sound}</span></>}</b>
    </div>
    {rows.map((line,r)=><div key={r} className={'keyrow row'+r}>
      {!line.length&&<small>{hint||(chinese?'全拼、首字母或混拼 · 试试 gmzr':'英文和数字直接输入')}</small>}
      {r===6&&<small>最近搜索</small>}
      {line.map((label,c)=><button key={c} ref={row===r&&col===c?ref:null}
        onClick={()=>{focus(r,c);input(r,c)}}>{label}</button>)}
    </div>)}
    <footer>{hint||(physical?'实体键盘　　Enter 确认首选或搜索　　↑ 选词　　Backspace 删除　　Esc 返回':'↑ 选择候选　　整词'+(compose?'继续组词':'直接搜索')+'　　单字上屏　　↓ 最近搜索　　返回取消或退出')}</footer>
  </section>
}
