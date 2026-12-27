import React,{useEffect,useRef,useState} from 'react'
import {action,move,progressKey} from './core'
import {invoke} from './library'
import {preferences,settings,settingsKey} from './preferences'

export default function Settings({back}:{back:()=>void}){
  const [values,set]=useState(settings)
  const [row,focus]=useState(0)
  const [choice,pick]=useState<number|null>(null)
  const [notice,say]=useState('')
  const [busy,wait]=useState(false)
  const active=useRef<HTMLButtonElement>(null)
  const options=[...preferences.map(p=>p.label),'清除本机播放进度','返回菜单']
  const entry=preferences[row]
  const choices=entry?entry.values:[0,1]
  function label(i:number){
    const setting=preferences[i]
    if(!setting)return ''
    const v=row===i&&choice!==null?setting.values[choice]:values[setting.key]
    if(setting.key==='quality')return setting.labels[setting.values.findIndex(n=>n===v)]
    return v+({rate:'×',volume:'%',step:' 秒'}[setting.key])
  }
  async function apply(){
    if(choice===null||busy)return
    wait(true)
    try{
      if(entry){
        const next={...values,[entry.key]:choices[choice]}
        localStorage.setItem(settingsKey,JSON.stringify(next))
        set(next)
        say('已保存，下次播放时生效')
      }else if(choice===1){
        const profile=await invoke!<string>('profile')
        const prefix=progressKey(profile,'','').slice(0,-1)
        for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key)
        say('已清除当前身份在本机的播放进度')
      }
    }catch{say('操作失败，请重试')}
    finally{pick(null);wait(false)}
  }
  function choose(i:number){
    if(busy)return
    if(i===options.length-1){back();return}
    const p=preferences[i]
    focus(i)
    say('')
    pick(p?p.values.findIndex(n=>n===values[p.key]):0)
  }
  useEffect(()=>{active.current?.focus()},[row,choice,busy])
  useEffect(()=>{
    function handle(e:KeyboardEvent){
      if(e.altKey||e.ctrlKey||e.metaKey||busy)return
      const k=action(e.key,e.repeat)
      if(k==='back'){if(choice===null)back();else pick(null)}
      else if(k==='ok'){if(choice===null)choose(row);else void apply()}
      else if(choice!==null&&(k==='left'||k==='right'))pick(move(choice,choices.length,k))
      else if(choice===null&&(k==='up'||k==='down')){focus(move(row,options.length,k));say('')}
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  })
  return <section className="preferences">
    <h2>设置</h2>
    {options.map((title,i)=><button key={title} ref={row===i?active:null}
      onClick={()=>{if(choice===null)choose(i);else if(row===i)void apply()}}>
      {title}<b>{row===i&&choice!==null?'‹  '+(entry?label(i):choice?'确认清除':'取消')+'  ›':label(i)}</b>
    </button>)}
    <p role="status">{notice||(choice===null?'播放偏好在这台设备上共享，实际画质以平台返回为准':entry?'左右调整，确认保存，返回取消':'仅清除当前账号或游客的本地进度，无法撤销')}</p>
    <footer>↑ ↓ 选择　　OK 确认　　返回键取消或退出</footer>
  </section>
}
