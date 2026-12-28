const {buildSync}=require('esbuild')
const path=require('node:path')
function bundle(){
  return buildSync({
    entryPoints:[path.resolve(__dirname,'../src/TV.tsx')],
    bundle:true,write:false,minify:true,jsx:'automatic',target:'es2022',
    define:{'process.env.NODE_ENV':'"production"'},
    format:'iife',globalName:'BiliccPlayer',
    footer:{js:'function mountTV(...args){return BiliccPlayer.mountTV(...args)}'}
  }).outputFiles[0].text
}
if(require.main===module)require('node:fs').writeFileSync(process.argv[2],bundle())
module.exports=bundle
