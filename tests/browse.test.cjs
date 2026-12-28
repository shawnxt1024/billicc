const {JSDOM}=require('jsdom')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const test=require('node:test')

async function screen(t,limited=false,extra={}){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document
  const cards=Array.from({length:12},(_,i)=>({id:'BV'+i,title:'音乐'+i,author:'tester',seconds:180,views:1}))
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    if(extra[cmd])return extra[cmd](args)
    switch(cmd){
      case 'web_enabled':return true
      case 'restore':return null
      case 'profile':return 'guest'
      case 'parts':return {profile:'guest',pages:[{name:'part1',duration:180,cid:'1'}]}
      case 'personal':return {items:cards.slice(0,8),next:''}
      case 'popular':return cards.slice(0,8)
      case 'search_qr':return [[true,false],[false,true]]
      case 'search':
        assert.equal(args.keyword,'音乐')
        if(limited)throw 'limited'
        return {items:args.page===1?cards:cards.map((v,i)=>({...v,id:'BV'+(12+i),title:'音乐'+(12+i)})),pages:2}
      default:throw Error(cmd)
    }
  }}}
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function key(...keys){
    for(const key of keys){w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(25)}
  }
  const has=s=>assert(d.body.textContent.includes(s),d.body.textContent)
  const focus=s=>assert(d.activeElement.textContent.includes(s),d.activeElement.textContent)
  w.eval(fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(f=>f.endsWith('.js')),'utf8'))
  await wait(160)
  return {w,d,key,has,focus}
}
const ok='Enter',back='Escape',down='ArrowDown',up='ArrowUp',right='ArrowRight',left='ArrowLeft'
test('six keys compose music in Chinese, edit and page results',async t=>{
  const {d,key,has,focus}=await screen(t)
  await key(back,down,down,down,ok)
  async function input(label){
    const rows=Array.from(d.querySelectorAll('.keyrow'),r=>Array.from(r.children))
    const r=rows.findIndex(line=>line.some(el=>el.textContent===label))
    assert(r>=0,label)
    const i=rows.findIndex(line=>line.includes(d.activeElement))
    for(let n=0;n<Math.abs(r-i);n++)await key(r>i?down:up)
    const diff=rows[r].findIndex(el=>el.textContent===label)-rows[r].indexOf(d.activeElement)
    for(let n=0;n<Math.abs(diff);n++)await key(diff>0?right:left)
    focus(label)
    await key(ok)
  }
  for(const s of ['直搜模式',...'yinyue','音乐','删除',...'yue','乐','搜索'])await input(s)
  has('音乐0')
  await key(right,right,right,right)
  focus('音乐8')
  await key(down);focus('音乐12')
  await key(up)
  await key(ok,back)
  focus('音乐8')
  await key(back,back)
  focus('搜索')
})
test('restricted searches are marked as local',async t=>{
  const {d,key,has}=await screen(t,true)
  await key(back,down,down,down,ok)
  const click=label=>Array.from(d.querySelectorAll('button')).find(b=>b.textContent===label).click()
  for(const c of [...'yinyue','音乐']){click(c);await new Promise(r=>setTimeout(r,30))}
  has('本地匹配 8 条')
  await key(up,ok)
  assert(d.querySelector('svg'))
  await key(back,down)
  assert(!d.querySelector('svg'))
})
test('continue watching isolates users and opens a legacy progress entry',async t=>{
  const {w,key,has,focus}=await screen(t)
  for(const [id,user] of [['BV2','guest'],['BV3','user-7']]){
    w.localStorage.setItem('bilicc.playback:'+user+':'+id+':last','1')
    w.localStorage.setItem('bilicc.playback:'+user+':'+id+':1','48')
  }
  await key(back,down,down,down,down,ok)
  focus('音乐2')
  assert(!w.document.body.textContent.includes('音乐3'))
  await key(ok)
  has('续播 00:48')
  await key(back,back)
  focus('继续观看')
})




async function keyboard(t,extra={}){
  const app=await screen(t,false,extra)
  await app.key(back,down,down,down,ok)
  const click=async label=>{
    const button=Array.from(app.d.querySelectorAll('.keyrow button')).find(b=>b.textContent===label)
    assert(button,label)
    button.click()
    await new Promise(r=>setTimeout(r,12))
  }
  async function type(s){for(const c of s)await click(c)}
  const words=()=>Array.from(app.d.querySelectorAll('.row0 button'),b=>b.textContent)
  return {...app,click,type,words}
}
test('offline initials, full spelling, partial spelling, mixed spelling and aliases',async t=>{
  const {type,click,words}=await keyboard(t)
  for(const [q,expected] of Object.entries({gmzr:'鬼灭之刃',guimie:'鬼灭之刃',guimiezhiren:'鬼灭之刃',guimiezr:'鬼灭之刃',frxxz:'凡人修仙传',fanrenxiuxianzhuan:'凡人修仙传',hzw:'海贼王',zjl:'周杰伦',lol:'英雄联盟',yx:'游戏'})){
    await type(q)
    assert(words().includes(expected),q+' '+words())
    await click('清空')
  }
})
test('whole words search immediately and history stays with its owner',async t=>{
  const submitted=[]
  const {w,d,click,type,key,focus}=await keyboard(t,{
    profile:()=> 'user-8',
    search:({keyword})=>{submitted.push(keyword);return {items:[],pages:0}}
  })
  w.localStorage.setItem('bilicc.search:user-9','["私有词"]')
  await type('gmzr')
  await key(up,up,up)
  focus('鬼灭之刃')
  await key(ok)
  assert.deepEqual(submitted,['鬼灭之刃'])
  await key(back)
  assert(d.querySelector('.row6').textContent.includes('鬼灭之刃'))
  assert(!d.body.textContent.includes('私有词'))
  await click('清除记录')
  await click('确认清除')
  assert.equal(w.localStorage.getItem('bilicc.search:user-8'),null)
  assert.equal(w.localStorage.getItem('bilicc.search:user-9'),'["私有词"]')
})
test('debounced online suggestions ignore stale replies, keep focus and can be disabled',async t=>{
  const requests=[],pending={}
  const {type,key,words,click,w,focus}=await keyboard(t,{search_suggestions:({term})=>{
    requests.push(term)
    if(!term)return ['今日热搜']
    return new Promise(resolve=>pending[term]=resolve)
  }})
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  assert(words().includes('今日热搜'))
  await type('gm')
  await wait(390)
  await type('zr')
  await wait(390)
  pending.gm(['过期词'])
  await key(up,up,up)
  focus('鬼灭之刃')
  pending.gmzr(['最新剧集'])
  await wait(30)
  focus('鬼灭之刃')
  assert(!words().includes('最新剧集'))
  await key(down)
  assert(words().includes('最新剧集'))
  assert(!words().includes('过期词'))
  await click('联想开')
  await click('清空')
  await type('hzw')
  await wait(410)
  assert.deepEqual(requests,['','gm','gmzr'])
  assert.equal(w.localStorage.getItem('bilicc.suggestions'),'off')
  assert(words().includes('海贼王'))
})

test('physical spelling, correction, direct submit, QR and toolbar back',async t=>{
  const queries=[]
  const {key,focus,d}=await keyboard(t,{search:({keyword})=>{
    queries.push(keyword)
    return {items:[{id:'BV1',title:'选中结果',views:0,seconds:90}],pages:1}
  }})
  await key('G','m','x','Backspace','z','r',ok)
  assert.deepEqual(queries,['鬼灭之刃'])
  await key(up,ok,back)
  focus('手机扫码搜索')
  await key(back)
  focus('选中结果')
  await key(back,'Backspace')
  assert(d.querySelector('.query').textContent.includes('鬼灭之'))
  await key('2',ok)
  assert.deepEqual(queries,['鬼灭之刃','鬼灭之2'])
})
