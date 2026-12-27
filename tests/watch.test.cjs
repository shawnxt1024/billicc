const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict')
const test=require('node:test')
test('remote playback preserves progress across quality switches and parts',async t=>{
const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only'})
t.after(()=>dom.window.close())
const w=dom.window,d=w.document,calls=[]
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 calls.push(cmd)
 switch(cmd){
 case 'web_enabled':return true
 case 'restore':return null
 case 'popular':return Array.from({length:8},(_,i)=>({id:'BV'+i,title:'video'+args.page+i,author:'tester',views:55,seconds:12}))
 case 'parts':return {profile:'guest',pages:[1,2].map(n=>({name:'part'+n,cid:String(n),duration:200}))}
 case 'stream':return {quality:args.quality,choices:[16,64],url:'https://cdn.bilivideo.com/'+args.cid+'/'+args.quality}
 case 'start':return [[true]]
 case 'poll':return [0,'TestUser']
 case 'remember':throw 'storage'
 case 'logout':return
 default:throw Error(cmd)
 }
}}}
const media=w.HTMLMediaElement.prototype
Object.defineProperties(media,{duration:{get(){return 200}},paused:{get(){return !this.running}}})
media.load=function(){if(this.src)setTimeout(()=>this.dispatchEvent(new w.Event('loadedmetadata')),5)}
media.play=async function(){this.running=true;this.dispatchEvent(new w.Event('playing'))}
media.pause=function(){this.running=false;this.dispatchEvent(new w.Event('pause'))}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function key(...keys){for(const key of keys){w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(50)}}
const has=t=>assert.ok(d.body.textContent.includes(t),d.body.textContent)

 w.eval(fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(f=>f.endsWith('.js')),'utf8'))
 await wait(250);has('video10')
 const focused=t=>assert.ok(d.activeElement.textContent.includes(t),'focus: '+d.activeElement.textContent.slice(0,40))

 const ok='Enter',back='Escape',right='ArrowRight',left='ArrowLeft',up='ArrowUp',down='ArrowDown'
 await key(ok);has('part1');assert(!calls.includes('stream'))
 await key(down);has('part2')
 await key(ok)
 const video=()=>d.querySelector('video')
 assert(video().src.endsWith('/2/64'))
 await key(right,right,back);assert.equal(video().currentTime,0)
 await key(right,right);await wait(350);assert.equal(video().currentTime,20)
 await key(ok);assert(video().paused)
 await key(up,right,right,right,right,ok,left,ok)
 assert(video().src.endsWith('/2/16'));assert.equal(video().currentTime,20);assert(video().paused)
 await key(back,back);has('续播 00:20')
 await key(ok);assert.equal(video().currentTime,20)
 await key(up,right,right,right,right,right,ok,up,ok)
 assert(video().src.endsWith('/1/64'));assert.equal(video().currentTime,0)
 video().currentTime=39
 await key(back);has('续播 00:39')
 await key(back);focused('video10')
 w.localStorage.setItem('bilicc.preferences.v1',JSON.stringify({quality:16,volume:55,rate:1.5,step:30}))
 await key(ok,ok)
 assert(video().src.endsWith('/1/16'))
 assert.equal(video().playbackRate,1.5)
 assert.equal(video().volume,0.55)
 await key(right);await wait(350)
 assert.equal(video().currentTime,69)
})

