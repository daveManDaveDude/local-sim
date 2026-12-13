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
