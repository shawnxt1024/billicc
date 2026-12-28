import {useEffect,useState,type ReactNode} from 'react'
import {Award,MonitorCheck} from 'lucide-react'
import {invoke} from './library'

type Info={
  name:string,uid:string,avatar:string|null,member:string,due:number|null,web:boolean
  level:number|null,exp:number|null,next:number|null,coins:number|null,following:number|null,followers:number|null
}
type Props={nickname:string,offline:boolean,saved:boolean,shortcuts:ReactNode,children:ReactNode}
const number=(n?:number|null)=>n==null?'—':n.toLocaleString('zh-CN')
function expiry(n:number){
  const date=new Date(n<1e12?n*1000:n)
  return Number.isNaN(date.getTime())?'':date.toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})+' 到期'
}

export default function Account({nickname,offline,saved,shortcuts,children}:Props){
  const [info,setInfo]=useState<Info>()
  const [missing,hideImage]=useState(false)
  const [error,fail]=useState<'expired'|'network'>()
  useEffect(()=>{
    if(offline||!nickname)return
    let active=true
    invoke!<Info>('account_info').then(data=>{if(active)setInfo(data)}).catch(e=>{
      if(active)fail(e==='expired'?'expired':'network')
    })
    return ()=>{active=false}
  },[nickname,offline])
  const name=info?.name||nickname||'账号待恢复'
  const hint=offline?'网络恢复后，请选择重试恢复':error==='expired'?'登录已失效，请退出后重新扫码':error?'暂时无法读取资料，重新进入可重试':'正在获取账号资料…'
  const stats=[['关注',info?.following],['粉丝',info?.followers],['硬币',info?.coins]] as const
  const next=info?.next
  return <section className="account">
    <h2>我的账号</h2>
    <div className="identity">
      <div className="portrait">
        {info?.avatar&&!missing?<img src={info.avatar} alt={name+' 的头像'} referrerPolicy="no-referrer" onError={()=>hideImage(true)}/>:Array.from(name)[0]}
      </div>
      <div className="account-name">
        <div><h3>{name}</h3>{info?.level!=null&&<b>LV{info.level}</b>}</div>
        <small role="status">{info?'UID '+info.uid:hint}</small>
        {info&&info.exp!=null&&<div className="experience">
          {!!next&&<progress aria-label="等级经验" max={next} value={info.exp}/>}
          <small>经验 {number(info.exp)}{next?' / '+number(next):''}</small>
        </div>}
      </div>
      <dl>{stats.map(([label,value])=>
        <div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl>
    </div>
    <div className="account-links">{shortcuts}</div>
    <div className="account-status">
      <div><Award aria-hidden="true"/><div><small>会员状态</small>
        <b>{info?.member||'—'}</b>
        <p>{info?.due?expiry(info.due):info?'具体观看权限以每部作品为准':'暂未获取会员信息'}</p></div></div>
      <div><MonitorCheck aria-hidden="true"/><div><small>本机登录</small>
        <b>{offline?'待恢复':error==='expired'?'登录已失效':saved?'已记住登录':'仅本次有效'}</b>
        <p>{error==='expired'?'请退出后重新扫码':offline?'已保存的账号暂时无法校验':(info?.web?'网页登录 · ':'')+(saved?'重启时自动校验':'可选择记住登录')}</p></div></div>
    </div>
    <div className="account-actions">{children}</div>
    <footer>↑ ↓ 换行　　← → 选择　　OK 确认　　返回首页　　　退出登录仅清除本机登录信息</footer>
  </section>
}
