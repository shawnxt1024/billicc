const {JSDOM}=require('jsdom')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const test=require('node:test')

async function screen(t,limited=false){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document
  const cards=Array.from({length:12},(_,i)=>({id:'BV'+i,title:'音乐'+i,author:'tester',seconds:180,views:1}))
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    switch(cmd){
      case 'web_enabled':return true
      case 'restore':return null
      case 'profile':return 'guest'
      case 'parts':return {profile:'guest',pages:[{name:'part1',duration:180,cid:'1'}]}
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
  await key(back,down,down,ok)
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
  for(const s of [...'yinyue','音乐','删除',...'yue','乐','搜索'])await input(s)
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
  await key(back,down,down,ok)
  const click=label=>Array.from(d.querySelectorAll('button')).find(b=>b.textContent===label).click()
  for(const c of [...'yinyue','音乐','搜索']){click(c);await new Promise(r=>setTimeout(r,30))}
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
  await key(back,down,down,down,ok)
  focus('音乐2')
  assert(!w.document.body.textContent.includes('音乐3'))
  await key(ok)
  has('续播 00:48')
  await key(back,back)
  focus('继续观看')
})



