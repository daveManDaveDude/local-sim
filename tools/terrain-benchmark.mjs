import {readFileSync,writeFileSync} from 'node:fs'
import {build} from 'vite'
import {launch,origin} from './test-browser.mjs'
import assert from 'node:assert/strict'

const reference=JSON.parse(readFileSync('sources/terrain-reference.json','utf8'))
const result=await build({configFile:false,logLevel:'error',build:{write:false,
  lib:{entry:'tools/terrain-probe.js',name:'TerrainProbe',formats:['iife']}}})
const browser=await launch()
try{
  const page=await browser.newPage()
  await page.route(origin+'/**',route=>route.fulfill({body:'<!doctype html>',contentType:'text/html'}))
  await page.goto(origin)
  await page.addScriptTag({content:(Array.isArray(result)?result[0]:result).output.find(item=>item.type==='chunk').code})
  const measurements=await page.evaluate(ref=>window.TerrainProbe.measure(ref),reference)
  console.log(JSON.stringify(measurements))
  writeFileSync('sources/terrain-results.json',JSON.stringify(measurements,null,2)+'\n')
  assert.ok(measurements.sources.every(s=>s.zoom===15&&s.roads==='Overture'),'Missing detailed sources')
  for(const key of ['area','streets','across'])assert.ok(measurements[key][2].mean<measurements[key][0].mean,key)
}finally{await browser.close()}
