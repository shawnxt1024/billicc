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
async function setup(t,load=batch){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,d=w.document,calls=[]
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    switch(cmd){
      case 'web_enabled':return true
      case 'restore':return null
      case 'popular':return batch('popular',1).slice(0,8)
      case 'category':calls.push(args);return load(args.key,args.page)
      case 'parts':return {profile:'guest',pages:[{name:'part1',duration:180,cid:'1'}]}
      case 'search':return {items:batch('search',1),pages:1}
      default:throw Error(cmd)
    }
  }}}
  async function key(...keys){
    for(const key of keys){w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(42)}
  }
  const focus=s=>assert(d.activeElement.textContent.includes(s),d.activeElement.textContent)
  w.eval(fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(f=>f.endsWith('.js')),'utf8'))
  await wait(230)
  await key(back,down,right)
  focus('番剧')
  return {d,key,focus,calls}
}
test('all channels, more, article and separate related search',async t=>{
  const {d,key,focus,calls}=await setup(t)
  assert.equal(d.querySelectorAll('.channels button').length,25)
  await key(ok,right,ok)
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
