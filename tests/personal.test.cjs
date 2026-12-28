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
      case 'account_info':return {name:'Demo',uid:'123456',avatar:'https://i0.hdslb.com/bfs/face/test.jpg',level:5,exp:3500,next:5000,member:'年度大会员',due:1893456000000,coins:28.5,following:12,followers:567,web:true}
      case 'profile':return guest?'guest':'user-7'
      case 'parts':return {profile:'user-7',pages:[{name:'part1',duration:180,cid:'1'}]}
      case 'popular':return cards
      case 'season_follows':{
        const prefix=args.kind==='anime'?'番':'剧'
        return {total:6,items:cards.slice(0,args.page===1?5:1).map((v,i)=>({...v,id:'ss'+(i+1),title:prefix+args.page+'-'+i}))}
      }
      case 'season':return {profile:'user-7',pages:[{cid:'ep1',name:'第一集',duration:120}]}
      case 'personal':
        if(args.kind==='history'&&!args.cursor)return {folders:[],items:cards.map(v=>({...v,historyCid:'1',progress:65,badge:'看到 1:05'})),next:'offset'}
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
  await key(back,up,right)
  focus('扫码登录')
  assert(!calls.some(c=>c.cmd==='personal'))
  await key(back)
  focus('为你推荐')
})
test('recommendations, following pagination and folder navigation keep focus',async t=>{
  const {key,calls,focus}=await setup(t)
  await key(back,up,ok)
  focus('video0')
  await key(back,down,down,down,down,down,ok,right,right,right,right)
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


test('account opens on demand with identity, membership, activity and session details',async t=>{
  const {d,calls,key,focus}=await setup(t)
  assert(!calls.some(c=>c.cmd==='account_info'))
  Array.from(d.querySelectorAll('aside button')).at(-1).click()
  await key(left,down)
  focus('返回首页')
  for(const label of ['UID 123456','年度大会员','LV5','28.5','567','网页登录','已记住登录']){
    assert(d.body.textContent.includes(label),label)
  }
  assert.equal(d.querySelector('.account img').alt,'Demo 的头像')
  assert.equal(d.querySelector('.account progress').value,3500)
  await key(right)
  focus('退出登录')
  await key(back)
  assert(d.querySelector('.catalog'))
  assert(!d.body.textContent.includes('123456'))
})

test('following series replaces the sample, switches lists and restores poster focus',async t=>{
  const {d,key,focus,calls}=await setup(t)
  assert(!d.body.textContent.includes('播放样片'))
  assert(!calls.some(c=>c.cmd==='season_follows'))
  await key(back,down,down,down,down,down,down,ok)
  focus('番1-0')
  await key(right,right,right,right,right)
  focus('番2-0')
  await key(up,right)
  focus('追剧')
  await key(down,right,ok)
  focus('播放')
  await key(back)
  focus('剧1-1')
  await key(up,left,down)
  focus('番2-0')
  await key(back)
  focus('追番追剧')
  assert.deepEqual(calls.filter(c=>c.cmd==='season_follows').map(c=>c.args.kind),['anime','anime','drama'])
})
test('guests opening series follows see login without any personal requests',async t=>{
  const {key,focus,calls}=await setup(t,true)
  await key(back,down,down,down,down,down,down,ok)
  focus('扫码登录')
  assert(!calls.some(c=>c.cmd==='season_follows'))
})

test('account shortcuts return to their own button and history loads the next cursor',async t=>{
  const {d,key,focus,calls}=await setup(t)
  const buttons=Array.from(d.querySelectorAll('aside button'))
  assert.deepEqual(buttons.slice(0,2).map(b=>b.textContent),['为你推荐','热门视频'])
  buttons.at(-1).click()
  await key(left)
  focus('关注动态')
  await key(ok,back,right,ok,back,right)
  focus('历史记录')
  assert(!calls.some(c=>c.args?.kind==='history'))
  await key(ok,ok)
  focus('续播')
  await key(back,right,right,right,right)
  focus('more videos')
  assert.deepEqual(calls.filter(c=>c.args?.kind==='history').map(c=>c.args.cursor),['','offset'])
  await key(ok,back,back)
  focus('历史记录')
  await key(right,ok,back)
  focus('追番追剧')
})
