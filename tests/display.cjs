const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {spawnSync}=require('node:child_process')
const browser=[process.env.BILICC_BROWSER,
  path.join(process.env['ProgramFiles(x86)']||'','Microsoft/Edge/Application/msedge.exe'),
  path.join(process.env.ProgramFiles||'','Google/Chrome/Application/chrome.exe')
].find(p=>p&&fs.existsSync(p))
if(!browser)throw Error('Set BILICC_BROWSER to a Chromium browser executable')
const asset=ext=>fs.readFileSync('dist/assets/'+fs.readdirSync('dist/assets').find(n=>n.endsWith(ext)),'utf8')
const css=asset('.css'),bundle=asset('.js')
const root=path.resolve('.test/display')
fs.mkdirSync(root,{recursive:true})

async function check(css,bundle){
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const issues=[]
  let checked=0
  const sizes=new Set()
  for(const base of [1920,3840]){
    for(const scale of [1,1.25,1.5,1.75,2])sizes.add(Math.round(base/scale))
  }
  for(const width of sizes){
    const height=Math.round(width*9/16)
    const frame=document.createElement('iframe')
    frame.width=width
    frame.height=height
    document.body.append(frame)
    const w=frame.contentWindow,d=w.document
    d.open()
    d.write('<!doctype html><html lang="zh-CN"><body style="margin:0"><div id="root"></div></body></html>')
    d.close()
    const style=d.createElement('style')
    style.textContent=css+' *{transition:none!important}'
    d.head.append(style)
    const name='超长标题与遥控器显示测试'.repeat(8)
    const items=Array.from({length:10},(_,i)=>({id:'ss'+(i+1),title:name,author:name,description:name.repeat(5),seconds:90,views:1}))
    w.__TAURI__={core:{invoke:async cmd=>{
      switch(cmd){
        case 'web_enabled':return true
        case 'restore':return '电视端用户'
        case 'profile':return 'guest'
        case 'search_suggestions':return [name,'鬼灭之刃','音乐','海贼王','凡人修仙传']
        case 'popular':return items.slice(0,8)
        case 'season_follows':return {items:items.slice(0,5),total:10}
        case 'season':return {profile:'test',pages:Array.from({length:15},(_,i)=>({cid:'ep'+i,name,duration:1200}))}
        case 'personal':return {items:items.slice(0,8).map(v=>({...v,badge:'看到 32:58',viewed:1700000000})),next:'',folders:[]}
        case 'account_info':return {name,uid:'123456789012',level:6,exp:27000,member:'年度大会员',web:true,following:1999,followers:9999999,coins:12345.5}
        default:throw Error(cmd)
      }
    }}}
    w.eval(bundle)
    const key=async key=>{w.dispatchEvent(new w.KeyboardEvent('keydown',{key}));await wait(45)}
    const click=async label=>{
      const b=Array.from(d.querySelectorAll('aside button')).find(b=>b.textContent===label)
      if(!b)throw Error('Missing menu: '+label)
      b.click()
      await wait(90)
    }
    function inspect(label,selector){
      checked++
      const problems=[]
      const footer=d.querySelector('footer')?.getBoundingClientRect()
      if(!d.activeElement.matches(selector))problems.push('focus')
      if(d.documentElement.scrollWidth>width+1||w.scrollY>0)problems.push('overflow')
      if(footer&&(footer.bottom>height||footer.right>width))problems.push('footer')
      for(const b of d.querySelectorAll('button')){
        const r=b.getBoundingClientRect()
        if(r.left<0||r.right>width+1||r.top<0||r.bottom>(footer?.top??height)+1){
          problems.push(b.parentElement.className||b.parentElement.tagName)
        }
      }
      if(problems.length)issues.push([width,height,label,...new Set(problems)])
    }
    await wait(150)
    inspect('recommend','.catalog .cards button')
    await click('热门视频')
    inspect('popular','.catalog .cards button')
    await click('分类')
    inspect('categories','.channels button')
    await key('Escape')
    await click('追番追剧')
    inspect('follows','.posters button')
    await key('Enter')
    inspect('episodes','.season-actions button')
    const episodes=Array.from(d.querySelectorAll('.episodes button'))
    if(episodes.length!==15||new Set(episodes.map(b=>b.offsetTop)).size!==3)issues.push([width,height,'episode rows'])
    for(let i=0;i<3;i++)await key('ArrowDown')
    inspect('third row','.episodes button:nth-child(11)')
    await key('Escape')
    await key('Escape')
    await key('Escape')
    w.localStorage.setItem('bilicc.search:guest',JSON.stringify([name.slice(0,60),'音乐','鬼灭之刃','海贼王']))
    await click('搜索')
    inspect('search keyboard','.row1 button')
    await key('ArrowUp')
    inspect('trending','.row0 button')
    await key('Escape')
    await click('设置')
    inspect('settings','.preferences button')
    for(let i=0;i<5;i++)await key('ArrowDown')
    await key('Enter')
    inspect('remote test','article button')
    await key('Escape')
    inspect('remote return','.preferences button:nth-of-type(6)')
    await key('Escape')
    await click('我的账号')
    inspect('account','.account-links button')
    await key('ArrowDown')
    inspect('account actions','.account-actions button')
    await key('ArrowUp')
    await key('ArrowRight')
    await key('ArrowRight')
    d.activeElement.blur()
    w.dispatchEvent(new w.Event('focus'))
    inspect('restored shortcut','.account-links button:nth-child(3)')
    await key('Enter')
    inspect('history','.browse .cards button')
    await key('Escape')
    inspect('history return','.account-links button:nth-child(3)')
    await key('ArrowDown')
    await key('ArrowRight')
    await key('Enter')
    inspect('logout cancel','article button:first-of-type')
    await key('Escape')
    inspect('logout return','.account-actions button:last-child')
    await key('Escape')
    await key('Escape')
    inspect('quit cancel','article button:first-of-type')
    frame.remove()
  }
  return {checked,issues}
}

const file=path.join(root,'test.html')
const args=JSON.stringify([css,bundle]).replaceAll('<','\\u003c')
fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><body><script>('+check.toString()+')(...'+args+').then(r=>document.body.textContent=JSON.stringify(r)).catch(e=>document.body.textContent=String(e))</script>')
const result=spawnSync(browser,['--headless','--no-first-run','--disable-background-networking',
  '--user-data-dir='+path.join(root,'profile'),'--virtual-time-budget=45000','--dump-dom',pathToFileURL(file).href],
  {encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:5e6})
if(result.error)throw result.error
const output=result.stdout.match(/<body>([^<]+)<\/body>/)?.[1]
if(!output)throw Error('Missing display result '+result.status+' '+result.stderr.slice(-300))
console.log(output)
const report=JSON.parse(output)
if(report.issues.length||report.checked!==171)process.exitCode=1
