export const keys: Record<string,string> = {
  ArrowUp:'up', ArrowDown:'down', ArrowLeft:'left', ArrowRight:'right',
  Enter:'ok', Escape:'back', BrowserBack:'back', Backspace:'back'
}

export function action(key:string, repeat:boolean) {
  const value = Object.hasOwn(keys,key) ? keys[key] : undefined
  return repeat && (value === 'ok' || value === 'back') ? undefined : value
}

// Limit OS key repeat without delaying independent taps.
export function limitDirectionRepeats(){
  let previous=''
  let at=-Infinity
  function filter(e:KeyboardEvent){
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||!e.key.startsWith('Arrow'))return
    if(e.repeat&&e.key===previous&&e.timeStamp-at<90){
      e.preventDefault()
      e.stopImmediatePropagation()
      return
    }
    previous=e.key
    at=e.timeStamp
  }
  window.addEventListener('keydown',filter,true)
  return ()=>window.removeEventListener('keydown',filter,true)
}

// Only the foreground view may consume paging keys. A held key must not skip pages.
export function pageStep(event:KeyboardEvent){
  if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return 0
  if(event.key!=='PageUp'&&event.key!=='PageDown')return 0
  event.preventDefault()
  return event.repeat?0:event.key==='PageDown'?1:-1
}

export function move(index:number, count:number, key:string) {
  if (key === 'left' || key === 'up') return Math.max(0,index-1)
  if (key === 'right' || key === 'down') return Math.min(count-1,index+1)
  return index
}

export function status(code:number) {
  switch (code) {
    case 86101: return 'waiting'
    case 86090: return 'scanned'
    case 86038: return 'expired'
    case 0: return 'verified'
    default: return 'error'
  }
}

export function seek(time:number, delta:number, duration:number) {
  return Number.isFinite(duration) ? Math.max(0,Math.min(duration,time+delta)) : time
}

export const pageSize=8
const columns=4

export function gridMove(i:number,count:number,key:string,width=columns,nearest=false) {
  if(key==='left') return i%width===0 ? i : i-1
  if(key==='right') return i%width===width-1 || i+1>=count ? i : i+1
  if(key==='up') return i>=width ? i-width : i
  if(key==='down') return i+width<count ? i+width : nearest&&Math.floor(i/width)<Math.floor((count-1)/width)?count-1:i
  return i
}

export function pageEntry(i:number,count:number,forward:boolean) {
  const row=i>=columns && count>columns ? columns : 0
  return forward ? row : Math.min(count,row+columns)-1
}

export function pageCache<T>(fetchPage:(page:number)=>Promise<T[]>) {
  const entries=new Map<number,Promise<T[]>>()
  function load(page:number) {
    const existing=entries.get(page)
    if(existing)return existing
    const clear=()=>{if(entries.get(page)===request)entries.delete(page)}
    const request=fetchPage(page)
    entries.set(page,request)
    request.then(items=>{if(!items.length)clear()},clear)
    return request
  }
  function retain(page:number) {
    for(const n of entries.keys())if(Math.abs(n-page)>1)entries.delete(n)
  }
  return {load,retain}
}

export function progressKey(profile:string,bvid:string,cid:string) {
  return ['bilicc.playback',profile,bvid,cid].join(':')
}

export function resumeAt(position:number,duration:number) {
  return Number.isFinite(position)&&Number.isFinite(duration)&&position>15&&duration-position>30
    ? Math.floor(position) : 0
}

export function clockTime(seconds:number) {
  const n=Number.isFinite(seconds)?Math.max(0,Math.floor(seconds)):0
  const pad=(v:number)=>String(v).padStart(2,'0')
  return (n>=3600?Math.floor(n/3600)+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60)
}

