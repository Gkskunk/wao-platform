import {createHash,sign,verify} from 'node:crypto'
const head=Buffer.from('1WAO-DEMO-001','ascii')
const sum=b=>createHash('sha256').update(b).digest().subarray(0,4)
export function encode(key){
  const body=Buffer.concat([head,sum(head)])
  return Buffer.concat([body,sign(null,body,key)])
}
export function reader(publicKey){
  const seen=new Set()
  return bytes=>{
    if(!Buffer.isBuffer(bytes)||bytes.length!==81||!bytes.subarray(0,13).equals(head))throw Error('schema')
    if(!bytes.subarray(13,17).equals(sum(head)))throw Error('checksum')
    if(publicKey.asymmetricKeyType!=='ed25519'||!verify(null,bytes.subarray(0,17),publicKey,bytes.subarray(17)))throw Error('signature')
    const id=head.subarray(1).toString()
    if(seen.has(id))throw Error('replay')
    seen.add(id)
    return {id,version:1,trust:'untrusted',authority:false}
  }
}
export function sample(gray,w,h,pitch,dx=0){
  if(gray.length!==w*h)throw Error('frame')
  const b=Buffer.alloc(81)
  for(let i=0;i<648;i++){
    const x=w/2+dx+(i%36-17.5)*pitch,y=h/2+(Math.floor(i/36)-8.5)*pitch
    let mean=0
    for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++)mean+=gray[(y+v)*w+x+u]/25
    if(!(mean<80||mean>175))throw Error('ambiguous cell')
    if(mean>175)b[i>>3]|=128>>(i%8)
  }
  return b
}
