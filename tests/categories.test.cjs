const {JSDOM}=require('jsdom')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const test=require('node:test')
const ok='Enter',back='Escape',down='ArrowDown',up='ArrowUp',right='ArrowRight',left='ArrowLeft'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const batch=(key,page)=>Array.from({length:15},(_,i)=>{
  const n=(page-1)*14+i
  return {id:'BV'+key+n,title:key+n,author:'tester',seconds:180,views:1}
})
async function setup(t,load=batch,series=false,login=false){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document,calls=[]
  w.HTMLMediaElement.prototype.load=()=>{}
  w.HTMLMediaElement.prototype.pause=()=>{}
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    switch(cmd){
      case 'web_enabled':return true
      case 'restore':return null
      case 'start':calls.push({cmd,args});return null
      case 'poll':calls.push({cmd,args});return login==='cancel'?[1,null]:[0,'测试用户']
      case 'cancel':return
      case 'remember':calls.push({cmd});return
      case 'personal':return {items:batch('recommend',1).slice(0,8),next:''}
      case 'popular':return batch('popular',1).slice(0,8)
      case 'category':calls.push(args);return load(args.key,args.page)
      case 'seasons':return series&&args.page===1?batch('ss',1).slice(0,10).map(v=>({...v,id:v.title})):[]
      case 'season':return {profile:series==='web'?'user-7':'guest',webPlayback:series==='web',pages:Array.from({length:34},(_,i)=>({cid:'ep'+(i+1),name:'集数'+(i+1),duration:180}))}
      case 'episode_qr':calls.push({cmd,args});return [[true]]
      case 'official_episode':calls.push({cmd,args});return args.tv?{time:57,duration:180,next:series==='chain'&&args.tv.index===0?1:-1}:null
      case 'episode_stream':calls.push({cmd,args});if(series==='media'||series==='chain')return {url:'https://example.invalid/video',quality:64,choices:[64]};throw 'preview'
      case 'parts':return {profile:'guest',pages:[{name:'part1',duration:180,cid:'1'}]}
      case 'search':return {items:batch('search',1),pages:1}
      default:throw Error(cmd)
    }
  }}}
  async function key(...keys){
    for(const key of keys){w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(42)}
  }
  const focus=s=>assert(d.activeElement.textContent.includes(s),d.activeElement.textContent)
  if(login){
    const later=w.setTimeout.bind(w)
    w.setTimeout=(fn,ms,...args)=>later(fn,ms===3000?10:ms,...args)
  }
  w.eval(fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(f=>f.endsWith('.js')),'utf8'))
  await wait(230)
  await key(back,down,down,right)
  focus('番剧')
  return {d,key,focus,calls}
}
test('all channels, more, article and separate related search',async t=>{
  const {d,key,focus,calls}=await setup(t)
  assert.equal(d.querySelectorAll('.channels button').length,25)
  await key(ok,right,right,ok)
  assert(d.body.textContent.includes('搜索结果 · 番剧'))
  await key(back,back)
  focus('番剧')
  await key(down,down,down,down,right,right,right,ok)
  assert.equal(d.querySelectorAll('.channels button').length,13)
  focus('绘画')
  await key(right,ok)
  focus('ai0')
  await key(back,back)
  focus('更多')
  await key(right,ok)
  assert(d.body.textContent.includes('图文内容'))
  await key(back,back)
  focus('分类')
  assert(calls.every(c=>c.key==='ai'))
})
test('pages deduplicate cards, preserve row and restore the last selection',async t=>{
  const {key,focus,d}=await setup(t)
  await key(down,right,right,ok)
  focus('game0')
  await key(left,down,right,right,right,right)
  focus('game12')
  assert.equal(d.querySelectorAll('.cards button').length,8)
  assert(d.body.textContent.includes('game15'))
  await key(ok,back);focus('game12')
  await key(back);focus('游戏')
  await key(ok);focus('game12')
  await key(left);focus('game7')
  await key(up,up);focus('切换分类')
  await key(back);focus('game3')
})
test('late response cannot replace a different channel',async t=>{
  let resolve
  const {key,focus}=await setup(t,(name,n)=>name==='game'?new Promise(r=>resolve=r):batch(name,n))
  await key(down,right,right,ok,back,down,down,left,ok)
  focus('food0')
  resolve(batch('game',1))
  await wait(100)
  focus('food0')
})
test('an empty feed provides retry and recovery',async t=>{
  let empty=true
  const {key,focus}=await setup(t,(name,n)=>empty?[]:batch(name,n))
  await key(down,right,right,right,ok)
  focus('重试')
  empty=false
  await key(ok)
  focus('kichiku0')
})

test('season selection restores progress, opens the selected official episode and returns to its poster',async t=>{
  const {d,key,focus,calls}=await setup(t,batch,true)
  const storage=d.defaultView.localStorage
  storage.setItem('bilicc.playback:guest:ss5:last','ep2')
  storage.setItem('bilicc.playback:guest:ss5:ep2','40')
  await key(ok,right,right,right,right,right)
  focus('ss5')
  assert.equal(d.querySelectorAll('.posters button').length,5)
  await key(ok)
  focus('续播')
  assert.equal(d.querySelectorAll('.episodes button').length,15)
  await key(down,down,down,left)
  focus('集数11')
  await key(ok,right,right,ok,right,ok)
  assert.deepEqual(calls.map(c=>[c.cmd,c.args.episode]),[['official_episode','ep11'],['episode_qr','ep11']])
  focus('返回选集')
  await key(back,left,left,left,ok)
  assert(d.body.textContent.includes('试看'),d.body.textContent)
  assert.equal(calls.at(-1).args.episode,'ep11')
  await key(back,back)
  focus('ss5')
})

test('verified QR login automatically saves the account',async t=>{
  const {d,calls}=await setup(t,batch,false,true)
  const account=()=>Array.from(d.querySelectorAll('aside button')).at(-1)
  account().click()
  await wait(160)
  assert.equal(calls.filter(c=>c.cmd==='remember').length,1)
  assert(d.body.textContent.includes('测试用户'))
  account().click()
  await wait(50)
  assert(d.body.textContent.includes('已记住登录'))
})
test('failed episode media opens the same official episode once',async t=>{
  const {d,key,calls}=await setup(t,batch,'media')
  await key(ok,ok,ok)
  const v=d.querySelector('video')
  v.dispatchEvent(new d.defaultView.Event('error'))
  v.dispatchEvent(new d.defaultView.Event('error'))
  await wait(80)
  assert.deepEqual(calls.map(c=>[c.cmd,c.args.episode]),[['episode_stream','ep1'],['official_episode','ep1']])
  assert(d.querySelector('.season'))
  assert.equal(calls[1].args.tv.index,0)
  assert.equal(d.defaultView.localStorage.getItem('bilicc.playback:guest:ss0:ep1'),'57')
  assert(d.body.textContent.includes('续播'))
})

const tvBundle=require("../scripts/tv.cjs")()
async function tvFixture(t,duration=180,ordinary=false){
  const dom=new JSDOM('<header class="bili-header"></header><div class="bpx-player-container"><div class="bpx-player-video-area"><div class="bpx-player-video-wrap"><video></video></div></div><div class="bpx-player-dm-switch"><input class="bui-danmaku-switch-input" type="checkbox"></div><div class="bpx-player-ctrl-quality"><button data-value="64">720P</button></div></div>',{
    url:ordinary?'https://www.bilibili.com/video/BV1234567890/?p=2':'https://www.bilibili.com/bangumi/play/ep1',runScripts:'outside-only'
  })
  const w=dom.window,v=w.document.querySelector('video'),exits=[]
  t.after(()=>w.close())
  Object.defineProperties(v,{duration:{value:180},videoWidth:{value:1280}})
  v.play=async()=>{}
  v.pause=()=>{}

  let timer
  const cancel=w.clearTimeout.bind(w)
  w.clearTimeout=id=>{if(id===5678)timer=undefined;else cancel(id)}
  const later=w.setTimeout.bind(w)
  w.setTimeout=(fn,ms,...args)=>ms===5000?(timer=fn,5678):later(fn,ms,...args)
  w.mountTV=w.eval(tvBundle+';mountTV')
  w.mountTV({episode:ordinary?'BV1234567890':'ep1',duration,start:35,index:1,parts:[1,2,3].map(i=>({name:'episode'+i})),step:10,volume:50,rate:1,title:'test'},'',(...args)=>exits.push(args))
  await wait(420)
  return {v,exits,advance(){timer?.()},async press(...keys){
    for(const key of keys){
      w.dispatchEvent(new w.KeyboardEvent('keydown',{key}))
      await wait(22)
    }
  }}
}
test('shared player restores time, seeks, changes volume and uses platform quality options',async t=>{
  const {v,press,exits}=await tvFixture(t)
  assert.equal(v.currentTime,35)
  await press(right,ok,up,right,right,ok,right,ok)
  assert.equal(v.currentTime,45)
  assert.equal(v.volume,.55)
  let clicked=false
  v.ownerDocument.querySelector('[data-value]').onclick=()=>{clicked=true}
  await press(right,right,ok,ok)
  assert(clicked)
  await press(right,ok,left,ok)
  assert.deepEqual(exits,[[45,180,0]])
})
test('shared player waits five seconds before advancing and allows back to cancel',async t=>{
  for(const cancel of [false,true]){
    const {v,press,exits,advance}=await tvFixture(t)
    v.currentTime=180
    v.dispatchEvent(new v.ownerDocument.defaultView.Event('ended'))
    await wait(40)
    assert.equal(exits.length,0)
    if(cancel)await press(back)
    advance()
    assert.deepEqual(exits,[[180,180,cancel?-1:2]])
  }
})

test('next episode still checks permission but skips a second failed media load',async t=>{
  const {d,key,calls}=await setup(t,batch,'chain')
  await key(ok,ok,ok)
  d.querySelector('video').dispatchEvent(new d.defaultView.Event('error'))
  await wait(150)
  assert.deepEqual(calls.map(c=>[c.cmd,c.args.episode]),[
    ['episode_stream','ep1'],['official_episode','ep1'],
    ['episode_stream','ep2'],['official_episode','ep2']
  ])
  assert.equal(d.defaultView.localStorage.getItem('bilicc.playback:guest:ss0:last'),'ep2')
})

test('TV mode removes the site header and uses the whole video area',async t=>{
  const {v}=await tvFixture(t)
  const doc=v.ownerDocument
  const style=n=>doc.defaultView.getComputedStyle(n)
  assert.equal(style(doc.querySelector('.bili-header')).display,'none')
  assert.equal(style(v.closest('.bpx-player-video-area')).height,'100%')
  assert.equal(style(v).objectFit,'contain')
})

test('closing the official sign-in window returns to home without saving',async t=>{
  const {d,calls}=await setup(t,batch,false,'cancel')
  Array.from(d.querySelectorAll('aside button')).at(-1).click()
  await wait(180)
  assert(d.querySelector('.catalog'))
  assert(!calls.some(c=>c.cmd==='remember'))
  assert.equal(calls.find(c=>c.cmd==='start').args.id,calls.find(c=>c.cmd==='poll').args.id)
})

test('signed-in WebView checks episode access before the native guest preview can stop playback',async t=>{
  const {d,key,calls}=await setup(t,batch,'web')
  d.defaultView.localStorage.setItem('bilicc.playback:user-7:ss0:ep1','35')
  await key(ok,ok,ok)
  assert.deepEqual(calls.map(c=>c.cmd),['official_episode'])
  assert.equal(calls[0].args.episode,'ep1')
  assert.equal(calls[0].args.tv.start,35)
  assert.equal(calls[0].args.tv.duration,180)
  assert.equal(d.defaultView.localStorage.getItem('bilicc.playback:user-7:ss0:ep1'),'57')
})

test('short platform preview leaves official access prompts and full episode progress intact',async t=>{
  const {v,exits}=await tvFixture(t,1400)
  assert.equal(v.currentTime,0)
  assert.equal(v.ownerDocument.querySelector('[data-bilicc-tv]'),null)
  assert.deepEqual(exits,[])
})

test('TV controller switches the built-in comment layer without leaving playback',async t=>{
  const {v,press,exits}=await tvFixture(t)
  const player=v.closest('.bpx-player-container')
  assert.equal(player.dataset.comments,'off')
  await press(up,right,right,right,right,right,right,ok)
  assert.equal(player.dataset.comments,'on')
  assert(player.querySelector('input').checked)
  await press(ok)
  assert.equal(player.dataset.comments,'off')
  assert(!player.querySelector('input').checked)
  assert.equal(exits.length,0)
})

test('official upload selects 1080P for the requested part and returns progress',async t=>{
  const {v,press,exits}=await tvFixture(t,180,true)
  const d=v.ownerDocument
  const hd=d.createElement('button')
  hd.dataset.value='80'
  let selected=0
  hd.onclick=()=>selected++
  d.querySelector('.bpx-player-ctrl-quality').append(hd)
  await wait(520)
  assert.equal(selected,1)
  assert.equal(v.currentTime,35)
  v.currentTime=71
  await press(back)
  assert.deepEqual(exits,[[71,180,-1]])
})

test('category paging keys and episode page keys stay in their grids',async t=>{
  const {key,focus}=await setup(t,batch,true)
  await key(ok,'PageDown')
  focus('ss5')
  await key('PageUp')
  focus('ss4')
  await key(ok,down,'PageDown')
  focus('集数16')
  await key('PageUp')
  focus('集数1')
})

test('choosing return on the end screen cancels auto advance',async t=>{
  const {v,press,advance,exits}=await tvFixture(t)
  v.currentTime=180
  v.dispatchEvent(new v.ownerDocument.defaultView.Event('ended'))
  await wait(45)
  await press(right)
  advance()
  assert.equal(exits.length,0)
  await press(ok)
  assert.deepEqual(exits,[[180,180,-1]])
})

test('third episode row keeps focus across full pages and reaches a short last page',async t=>{
  const {d,key}=await setup(t,batch,true)
  const selected=()=>d.activeElement.querySelector('b')?.textContent
  await key(ok,ok,down,down,down)
  assert.equal(selected(),'集数11')
  await key(right,right,right,right,right)
  assert.equal(selected(),'集数26')
  await key(left)
  assert.equal(selected(),'集数15')
  await key('PageDown')
  assert.equal(selected(),'集数30')
  await key(right)
  assert.equal(selected(),'集数31')
  assert.equal(d.querySelectorAll('.episodes button').length,4)
})
