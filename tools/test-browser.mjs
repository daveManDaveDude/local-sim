import {resolve,sep} from 'node:path'
import {chromium} from 'playwright'

export const origin='http://127.0.0.1:4173'
export const launch=()=>chromium.launch({headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']})
export async function local(route){
  const u=new URL(route.request().url())
  const path=resolve('dist','.'+(u.pathname==='/'?'/index.html':u.pathname))
  if(!path.startsWith(resolve('dist')+sep))return route.abort()
  await route.fulfill({path})
}
