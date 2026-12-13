import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,extname,resolve,sep} from 'node:path'
import {execFile} from 'node:child_process'

const root=fileURLToPath(new URL('../dist/',import.meta.url))
const mime={'.txt':'text/plain; charset=utf-8','.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2'}
const server=createServer(async(req,res)=>{
  const fail=status=>{res.writeHead(status);res.end()}
  if(!['GET','HEAD'].includes(req.method))return fail(405)
  try{
    const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
    const file=resolve(join(root,name==='/'?'index.html':name))
    if(!file.startsWith(resolve(root)+sep))return fail(403)
    const info=await stat(file)
    if(!info.isFile())return fail(404)
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
    if(req.method==='HEAD')return res.end()
    createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  }catch{return fail(404)}
})
let port=4173
const url=()=>'http://127.0.0.1:'+port+'/'
function open(){
  console.log('World Explorer  '+url())
  if(process.argv.includes('--open')&&process.platform==='win32')execFile('rundll32.exe',['url.dll,FileProtocolHandler',url()])
}
server.on('error',async e=>{
  if(e.code!=='EADDRINUSE'||port>4183)throw e
  try{
    const response=await fetch(url(),{signal:AbortSignal.timeout(1000)})
    if((await response.text()).includes('<title>World Explorer</title>')){open();return}
  }catch{}
  server.listen(++port,'127.0.0.1')
})
server.listen(port,'127.0.0.1',()=>{open();console.log('Keep this window open while exploring. Press Ctrl+C to stop.')})
