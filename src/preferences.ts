export const rates=[0.5,0.75,1,1.25,1.5,2]
export const preferences=[
  {key:'quality',label:'首选画质',values:[16,32,64,80],labels:['360P','480P','720P','1080P'],initial:64},
  {key:'volume',label:'初始音量',values:Array.from({length:21},(_,i)=>i*5),initial:100},
  {key:'rate',label:'默认倍速',values:rates,initial:1},
  {key:'step',label:'快进快退',values:[5,10,15,30,60],initial:10}
] as const
type Key=typeof preferences[number]['key']
export const settingsKey='bilicc.preferences.v1'
export function settings(){
  let raw:Partial<Record<Key,number>>={}
  try{raw=JSON.parse(localStorage.getItem(settingsKey)||'{}')||{}}catch{}
  const result={} as Record<Key,number>
  for(const {key,values,initial} of preferences){
    const value=raw[key]
    result[key]=value!==undefined&&values.some(n=>n===value)?value:initial
  }
  return result
}
