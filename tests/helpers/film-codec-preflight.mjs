// Exercise the same real MP4 and branded channel as the parity film spec.
import {chromium} from 'playwright';
import {solid} from './film-fixture.mjs';

const channel=process.env.WAO_FILM_BROWSER;
if(channel!=='chrome') throw Error('Film parity requires WAO_FILM_BROWSER=chrome');
const bytes=solid();
const browser=await chromium.launch({channel,headless:true});
try {
  console.log('Film preflight:',process.platform,process.arch,channel,browser.version());
  const page=await browser.newPage({offline:true});
  const result=await page.evaluate(async base64=>{
    const video=document.createElement('video');
    video.muted=true;
    video.playsInline=true;
    document.body.append(video);
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'video/mp4'}));
    const hint=video.canPlayType('video/mp4; codecs="avc1.42C028"');
    let timer;
    try {
      const frame=new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(Error('No advancing video frame within 10 seconds')),10000);
        video.onerror=()=>reject(Error('MediaError '+video.error?.code+' '+video.error?.message));
        function presented(_,info) {
          if(info.mediaTime>0 && info.presentedFrames>=2) resolve(info.mediaTime);
          else video.requestVideoFrameCallback(presented);
        }
        video.requestVideoFrameCallback(presented);
      });
      video.src=url;
      const [time]=await Promise.all([frame,video.play()]);
      if(video.videoWidth!==1920 || video.videoHeight!==1080 || video.duration!==10 || video.error)
        throw Error('Unexpected decoded dimensions, duration or playback error');
      return {hint,width:video.videoWidth,height:video.videoHeight,seconds:video.duration,presentedAt:time};
    } catch(error) {
      throw Error('H.264 playback required; canPlayType='+JSON.stringify(hint)+
        ', MediaError='+(video.error?.code??'none')+': '+error.message);
    } finally {
      clearTimeout(timer);
      video.pause();
      URL.revokeObjectURL(url);
    }
  },bytes.toString('base64'));
  console.log('Decoded pinned H.264 fixture:',JSON.stringify(result));
} finally {
  await browser.close();
}
