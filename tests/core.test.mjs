import test from 'node:test'
import assert from 'node:assert/strict'
import { action, move, seek, status } from '../.test/core.js'

test('held accept/back cannot activate another page',()=>{
  for(const key of ['Enter','Escape','BrowserBack','Backspace']) assert.equal(action(key,true),undefined)
  assert.equal(action('ArrowDown',true),'down')
  assert.equal(action('BrowserBack',false),'back')
})
test('all four entries reachable without wrapping',()=>{
  let i=0
  for (const want of [1,2,3,3]) assert.equal(i=move(i,4,'right'),want)
  for (const want of [2,1,0,0]) assert.equal(i=move(i,4,'up'),want)
})
test('unknown scan codes never mean success',()=>{
  assert.deepEqual([86101,86090,86038,0,1,undefined].map(status),
    ['waiting','scanned','expired','verified','error','error'])
})
test('seek respects both endpoints and pending metadata',()=>{
  assert.equal(seek(1,-10,30),0)
  assert.equal(seek(24,10,30),30)
  assert.equal(seek(0,10,NaN),0)
})

test('only back leaves the grid, including on a partial row',async()=>{
  const {gridMove}=await import('../.test/core.js')
  assert.equal(gridMove(0,8,'left'),0)
  assert.equal(gridMove(4,6,'left'),4)
  assert.equal(gridMove(3,8,'right'),3)
  assert.equal(gridMove(5,6,'right'),5)
  assert.equal(gridMove(2,6,'down'),2)
  assert.equal(gridMove(1,6,'down'),5)
  assert.equal(gridMove(5,6,'up'),1)
})
test('paging preserves row and enters at the opposite edge',async()=>{
  const {pageEntry}=await import('../.test/core.js')
  assert.equal(pageEntry(3,8,true),0)
  assert.equal(pageEntry(7,8,true),4)
  assert.equal(pageEntry(4,8,false),7)
  assert.equal(pageEntry(0,8,false),3)
  assert.equal(pageEntry(7,3,true),0)
})

test('prefetch shares requests and evicts distant pages',async()=>{
  const {pageCache}=await import('../.test/core.js')
  const calls=[]
  const cache=pageCache(async page=>{calls.push(page);return [page]})
  assert.equal(cache.load(2),cache.load(2))
  await cache.load(1)
  cache.retain(3)
  await cache.load(2)
  await cache.load(1)
  assert.deepEqual(calls,[2,1,1])
})
test('failed and empty prefetch results can be retried',async()=>{
  const {pageCache}=await import('../.test/core.js')
  let calls=0
  const cache=pageCache(async()=>{
    if(++calls===1)throw Error('offline')
    return calls===2?[]:[1]
  })
  await assert.rejects(cache.load(2))
  assert.deepEqual(await cache.load(2),[])
  assert.deepEqual(await cache.load(2),[1])
})

test('progress keys separate guests, accounts, videos and parts',async()=>{
  const {progressKey}=await import('../.test/core.js')
  const keys=[progressKey('guest','BV1','1'),progressKey('user-1','BV1','1'),
    progressKey('user-2','BV1','1'),progressKey('guest','BV1','2'),progressKey('guest','BV2','1')]
  assert.equal(new Set(keys).size,5)
})
test('resume ignores opening seconds, credits and invalid timestamps',async()=>{
  const {resumeAt,clockTime}=await import('../.test/core.js')
  assert.deepEqual([NaN,-1,15,16.9,69,70,120].map(n=>resumeAt(n,100)),[0,0,0,16,69,0,0])
  assert.equal(clockTime(3781.9),'1:03:01')
  assert.equal(clockTime(NaN),'00:00')
})

test('all category tiles are reachable without wrapping and partial rows clamp',async()=>{
  const {gridMove}=await import('../.test/core.js')
  for(const count of [25,13]){
    const visited=new Set([0])
    for(const index of visited)for(const key of ['up','down','left','right']){
      const next=gridMove(index,count,key,5,true)
      assert(next>=0&&next<count)
      visited.add(next)
    }
    assert.equal(visited.size,count)
  }
  assert.equal(gridMove(4,25,'right',5,true),4)
  assert.equal(gridMove(5,25,'left',5,true),5)
  assert.equal(gridMove(9,13,'down',5,true),12)
})

test('paging ignores repeats and modified keys, direction taps remain immediate',async()=>{
  const {pageStep,gridMove}=await import('../.test/core.js')
  let prevented=0
  const event={key:'PageDown',preventDefault(){prevented++}}
  assert.equal(pageStep(event),1)
  assert.equal(pageStep({...event,key:'PageUp'}),-1)
  assert.equal(pageStep({...event,repeat:true}),0)
  assert.equal(pageStep({...event,ctrlKey:true}),0)
  assert.equal(pageStep({...event,isComposing:true}),0)
  assert.equal(prevented,3)
  assert.equal(gridMove(3,6,'down',4,true),5)
})
