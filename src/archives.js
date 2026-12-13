import {PMTiles,FetchSource} from 'pmtiles'

// Include the header and directory reads in the same lifetime as the data.
// A trip can be cancelled before the first directory has been resolved.
class RangeSource extends FetchSource{
  constructor(url,lifetime){
    super(url)
    this.lifetime=lifetime
  }
  getBytes(offset,length,signal,etag){
    const signals=[this.lifetime,AbortSignal.timeout(8500)]
    if(signal)signals.push(signal)
    return super.getBytes(offset,length,AbortSignal.any(signals),etag)
  }
}

export function archive(url,signal){
  return new PMTiles(new RangeSource(url,signal))
}

// Fine building tiles share directory blocks and normally occur next to
// one another in the archive. Fetch contiguous byte ranges together.
export class GroupedSource extends RangeSource{
  pending=[]
  getBytes(offset,length,signal,etag){
    return new Promise((resolve,reject)=>{
      if(!this.pending.length)queueMicrotask(()=>this.flush())
      this.pending.push({offset,end:offset+length,signal,etag,resolve,reject})
    })
  }
  fetchGroup(offset,length,signal,etag){
    return super.getBytes(offset,length,signal,etag)
  }
  flush(){
    const groups=[]
    for(const part of this.pending.splice(0).sort((a,b)=>a.offset-b.offset)){
      let group=groups.at(-1)
      if(!group||group.signal!==part.signal||group.etag!==part.etag||
         part.offset>group.end+2048||part.end-group.offset>1024*1024){
        group={...part,parts:[]}
        groups.push(group)
      }
      group.end=Math.max(group.end,part.end)
      group.parts.push(part)
    }
    for(const {offset,end,signal,etag,parts} of groups){
      this.fetchGroup(offset,end-offset,signal,etag).then(response=>{
        if(response.data.byteLength!==end-offset)throw Error('Incomplete building tile range')
        for(const p of parts)p.resolve({...response,data:response.data.slice(p.offset-offset,p.end-offset)})
      }).catch(error=>{for(const p of parts)p.reject(error)})
    }
  }
}

export function groupedArchive(url,signal){
  return new PMTiles(new GroupedSource(url,signal))
}
