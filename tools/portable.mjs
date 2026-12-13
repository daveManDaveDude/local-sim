// Embed only the application shell, shared materials and fonts. Location
// search, map geometry, elevation and nearby imagery always use live services.
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {extname} from 'node:path'
const mime={'.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'}
function uri(path){
  const type=mime[extname(path)]
  if(!type)throw Error('Unknown static asset '+path)
  return 'data:'+type+';base64,'+readFileSync('dist/'+path).toString('base64')
}
const assets={}
for(const name of readdirSync('dist')){
  if(/\.(jpg|webp)$/.test(name))assets[name]=uri(name)
}
let html=readFileSync('dist/index.html','utf8')
html=html.replaceAll('/mark.svg',uri('mark.svg'))
html=html.replace(/<link rel="stylesheet"[^>]+href="\/([^"]+)"[^>]*>/,(_,path)=>{
  const css=readFileSync('dist/'+path,'utf8').replace(/url\(["']?\/([^)"']+)["']?\)/g,(_,name)=>'url('+uri(name)+')')
  return '<style>'+css+'</style>'
})
html=html.replace(/<script type="module"[^>]+src="\/([^"]+)"[^>]*><\/script>/,(_,path)=>{
  const js=readFileSync('dist/'+path,'utf8').replace(/<\/script/gi,'<\\/script')
  return '<script type="module">window.explorerTextures='+JSON.stringify(assets)+';\n'+js+'</script>'
})
if(!html.includes('window.explorerTextures=')||!html.includes('data:font/woff2'))throw Error('Unexpected build layout')
const licences=readFileSync('THIRD-PARTY.txt','utf8')
writeFileSync('dist/THIRD-PARTY.txt',licences)
const text=licences.replaceAll('&','&amp;').replaceAll('<','&lt;')
html=html.replace('</body>',()=>'<pre hidden id="software-licences">'+text+'</pre>\n</body>')
writeFileSync('World Explorer.html',html)
console.log('Built World Explorer.html')
