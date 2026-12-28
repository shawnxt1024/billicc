import phrases from './search-phrases.json'
import dict from './syllables.json'

const aliases:Record<string,string[]>={lol:['LOL','英雄联盟'],mc:['我的世界'],bz:['哔哩哔哩'],bilibili:['哔哩哔哩'],nba:['NBA','篮球'],ai:['人工智能'],cs:['CS2','反恐精英']}
const syllables:Record<string,string>=dict

const readings:Record<string,string>=phrases
let fallback:Map<string,string>|undefined
function index(word:string){
  let sounds:string[]
  if(Object.hasOwn(readings,word))sounds=readings[word].split(' ')
  else{
    // Use a fallback reading for new hot terms and previously unseen search history.
    if(!fallback){
      fallback=new Map()
      for(const [sound,chars] of Object.entries(syllables)){
        for(const c of chars)if(!fallback.has(c))fallback.set(c,sound)
      }
    }
    sounds=Array.from(word.toLowerCase(),c=>fallback!.get(c)??c).filter(s=>/^[a-z0-9]+$/.test(s))
  }
  return {word,sounds,full:sounds.join(''),short:sounds.map(s=>s[0]).join('')}
}
const dictionary=Object.keys(phrases).map(index)

// Match one initial or a complete syllable per character, plus a partial last syllable.
function mixed(parts:string[],query:string){
  let offsets=new Set([0])
  for(const part of parts){
    const next=new Set<number>()
    for(const start of offsets){
      const tail=query.slice(start)
      if(part.startsWith(tail))return true
      if(tail.startsWith(part))next.add(start+part.length)
      if(tail.startsWith(part[0]))next.add(start+1)
    }
    if(!next.size)return false
    offsets=next
  }
  return offsets.has(query.length)
}

export function localMatches(query:string,recent:string[],hot:string[]){
  if(!query)return []
  const matches=new Map<string,number>()
  const add=(word:string,rank:number)=>matches.set(word,Math.min(matches.get(word)??Infinity,rank))
  for(const word of Object.hasOwn(aliases,query)?aliases[query]:[])add(word,0)
  function score(item:ReturnType<typeof index>,bonus:number){
    const {word,full,short,sounds}=item
    if(!full.startsWith(query[0]))return
    if(full===query||short===query)add(word,1-bonus)
    else if(full.startsWith(query)||short.startsWith(query))add(word,4-bonus)
    else if(query.length>=3&&mixed(sounds,query))add(word,6-bonus)
  }
  recent.forEach(w=>score(index(w),2))
  hot.forEach(w=>score(index(w),1))
  dictionary.forEach(w=>score(w,0))
  return [...matches.keys()].sort((a,b)=>matches.get(a)!-matches.get(b)!).slice(0,24)
}

export function candidates(sound:string,local:string[],remote:string[]){
  const chars=Array.from(Object.hasOwn(syllables,sound)?syllables[sound]:'')
  const words=[...new Set([...local.slice(0,2),...remote,...local])]
  return [...new Set([...words.slice(0,2),...chars.slice(0,3),...words.slice(2),...chars.slice(3)])]
}
