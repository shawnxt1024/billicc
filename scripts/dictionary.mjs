import {pinyin,polyphonic} from 'pinyin-pro'
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs'

// Put common characters first, then fill in the rest of the basic CJK block.
const chars=new Set('音乐影视剧游玩戏画动漫美食纪录片科技教程学习舞蹈运动生活旅行搞笑汽车测评电台中中国影视体育新闻历史数学编程英语')
const decoder=new TextDecoder('gb18030')
for(let i=0xb0;i<=0xd7;i++)for(let j=0xa1;j<=0xfe;j++)chars.add(decoder.decode(Uint8Array.of(i,j)))
for(let i=0x4e00;i<=0x9fff;i++)chars.add(String.fromCharCode(i))
const dict={}
for(const c of chars){
  for(const sound of polyphonic(c,{type:'array',toneType:'none'})[0]||[]){
    const key=sound.replaceAll('ü','v')
    if(/^[a-z]+$/.test(key))dict[key]=(dict[key]||'')+c
  }
}
writeFileSync('src/syllables.json',JSON.stringify(dict))
copyFileSync('node_modules/pinyin-pro/LICENSE','public/pinyin-pro-LICENSE.txt')

const phrases={}
for(const word of readFileSync('scripts/search-phrases.txt','utf8').trim().split(/\s+/)){
  const parts=pinyin(word,{type:'array',toneType:'none'}).map(s=>s.toLowerCase().replaceAll('ü','v'))
  if(word==='凡人修仙传')parts[parts.length-1]='zhuan'
  phrases[word]=parts.join(' ')
}
writeFileSync('src/search-phrases.json',JSON.stringify(phrases,null,2)+'\n')
