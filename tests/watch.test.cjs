const {JSDOM}=require('jsdom'),fs=require('fs'),assert=require('node:assert/strict')
const test=require('node:test')
test('remote playback preserves progress across quality switches and parts',async t=>{
const dom=new JSDOM('<div id="root"></div>',{url:'https://tauri.localhost/',runScripts:'outside-only',pretendToBeVisual:true})
t.after(()=>dom.window.close())
const w=dom.window,d=w.document,calls=[]
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 calls.push(cmd)
 switch(cmd){
 case 'web_enabled':return true
 case 'restore':return null
 case 'personal':return {next:'',items:Array.from({length:8},(_,i)=>({id:'BV'+i,title:'video1'+i,author:'tester',views:55,seconds:12}))}
 case 'parts':return {profile:'guest',pages:[1,2].map(n=>({name:'part'+n,cid:String(n),duration:200}))}
 case 'official_video':{
   calls.push(args)
   return {next:-2,time:0,duration:0}
 }
 case 'stream':return {web1080:true,quality:args.quality,choices:[16,64,80],url:'https://cdn.bilivideo.com/'+args.cid+'/'+args.quality}
 case 'danmaku':return [[68,1,16777215,'<b>同步弹幕</b>'],[108,5,255,'定位后']]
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
 await key('PageUp');has('part1')
 await key('PageDown');has('part2')
 await key(ok)
 const video=()=>d.querySelector('video')
 assert(video().src.endsWith('/2/64'))
 await key(right,right,back);assert.equal(video().currentTime,0)
 await key(right,right);await wait(350);assert.equal(video().currentTime,20)
 await key(ok);assert(video().paused)
 await key(up,right,right,right,right,ok,right,ok)
 await wait(80)
 const request=calls[calls.indexOf('official_video')+1]
 assert.equal(request.bvid,'BV0')
 assert.equal(request.page,2)
 assert.equal(request.tv.start,20)
 assert.equal(request.tv.paused,true)
 assert(video().src.endsWith('/2/64'))
 assert.equal(video().currentTime,20)
 assert(video().paused)
 await key(ok,left,ok)
 assert(video().src.endsWith('/2/16'));assert.equal(video().currentTime,20);assert(video().paused)
 await key(back,back);has('续播 00:20')
 await key(ok);assert.equal(video().currentTime,20)
 await key(up,right,right,right,right,right,ok,up,ok)
 assert(video().src.endsWith('/1/64'));assert.equal(video().currentTime,0)
 video().currentTime=39
 await key(right)
 Object.defineProperty(d,'visibilityState',{configurable:true,value:'hidden'})
 d.dispatchEvent(new w.Event('visibilitychange'))
 await wait(350)
 assert.equal(video().currentTime,39,'hidden player should cancel pending seek')
 assert.equal(w.localStorage.getItem('bilicc.playback:guest:BV0:1'),'39')
 Object.defineProperty(d,'visibilityState',{configurable:true,value:'visible'})
 d.dispatchEvent(new w.Event('visibilitychange'))
 await key(back);has('续播 00:39')
 await key(back);focused('video10')
 w.localStorage.setItem('bilicc.preferences.v1',JSON.stringify({quality:16,volume:55,rate:1.5,step:30}))
 await key(ok,ok)
 assert(video().src.endsWith('/1/16'))
 assert.equal(video().playbackRate,1.5)
 assert.equal(video().volume,0.55)
 await key(right);await wait(350)
 assert.equal(video().currentTime,69)
 assert(!calls.includes('danmaku'))
 await key(up,right,right,right,right,right,right)
 focused('弹幕关')
 await key(ok)
 focused('弹幕开')
 has('<b>同步弹幕</b>')
 assert(!d.querySelector('.danmaku b'))
 video().currentTime=109
 await wait(80)
 has('定位后')
 assert(!d.body.textContent.includes('同步弹幕'))
 await key(ok)
 focused('弹幕关')
 assert(!d.querySelector('.danmaku'))
 assert.equal(w.localStorage.getItem('bilicc.danmaku'),'off')
 await key(ok,back,back,ok)
 assert.equal(w.localStorage.getItem('bilicc.danmaku'),'on')
 assert(d.querySelector('.danmaku'))
 assert.equal(calls.filter(c=>c==='danmaku').length,3)
 await key(' ')
 assert(video().paused)
 await key('MediaPlayPause')
 assert(!video().paused)
 await key('PageDown')
 assert(video().src.endsWith('/2/16'))
 video().dispatchEvent(new w.Event('ended'))
 await wait(50)
 focused('重播')
 await key(right)
 focused('返回详情')
 await key(ok)
 has('part2')
 assert(!video())
})
