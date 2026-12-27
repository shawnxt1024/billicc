const {JSDOM}=require('jsdom')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const test=require('node:test')
const ok='Enter',back='Escape',down='ArrowDown',up='ArrowUp',right='ArrowRight',left='ArrowLeft'

async function setup(t,guest=false){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document,calls=[]
  const cards=Array.from({length:8},(_,i)=>({id:'BV'+i,title:'video'+i,author:'tester',seconds:180,views:1}))
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    calls.push({cmd,args})
    switch(cmd){
      case 'web_enabled':return true
      case 'restore':return guest?null:'Demo'
      case 'profile':return guest?'guest':'user-7'
      case 'parts':return {profile:'user-7',pages:[{name:'part1',duration:180,cid:'1'}]}
      case 'popular':return cards
      case 'personal':
        if(args.kind==='folders')return {items:[],folders:[{id:'18',title:'daily',count:1},{id:'19',title:'work',count:2}],next:''}
        return {folders:[],items:args.cursor?[{...cards[0],id:'BV8',title:'more videos'}]:cards,next:args.cursor?'':'offset'}
      default:throw Error(cmd)
    }
  }}}
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function key(...keys){
    for(const key of keys){w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(42)}
  }
  const focus=s=>assert(d.activeElement.textContent.includes(s),d.activeElement.textContent)
  w.eval(fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(f=>f.endsWith('.js')),'utf8'))
  await wait(220)
  return {w,d,calls,key,focus}
}
test('guest cannot request personal data',async t=>{
  const {key,calls,focus}=await setup(t,true)
  await key(back,down,down,down,down,ok)
  focus('扫码登录')
  assert(!calls.some(c=>c.cmd==='personal'))
  await key(back)
  focus('为你推荐')
})
test('recommendations, following pagination and folder navigation keep focus',async t=>{
  const {key,calls,focus}=await setup(t)
  await key(back,down,down,down,down,ok)
  focus('video0')
  await key(back,down,ok,right,right,right,right)
  focus('more videos')
  await key(left)
  focus('video3')
  await key(back,down,ok,down,right,ok)
  focus('video0')
  assert.equal(calls.at(-1).args.folder,'19')
  await key(right,ok,back)
  focus('video1')
  await key(back)
  focus('work')
  await key(back)
  focus('我的收藏')
})
test('settings cancel edits, persist choices and clear only active history',async t=>{
  const {key,w,focus}=await setup(t)
  await key(back,down,down,down,down,down,down,down,ok)
  focus('首选画质')
  await key(ok,left,back)
  focus('720P')
  await key(ok,left,ok)
  focus('480P')
  assert.equal(JSON.parse(w.localStorage.getItem('bilicc.preferences.v1')).quality,32)
  for(const id of ['guest','user-7','user-70'])w.localStorage.setItem('bilicc.playback:'+id+':BV1:1','50')
  await key(down,down,down,down,ok,ok)
  assert.equal(w.localStorage.length,4)
  await key(ok,right,ok)
  assert.equal(w.localStorage.getItem('bilicc.playback:user-7:BV1:1'),null)
  assert.equal(w.localStorage.length,3)
  await key(back)
  focus('设置')
})

