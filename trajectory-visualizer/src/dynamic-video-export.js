import {DynamicDomCapture} from './dom-capture.js';
import {VIDEO_FPS,videoFilename,recorderMimeType,exportOrderedStates} from '../lib/video-export.mjs';

export const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const timeout=(promise,ms,message)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]).finally(()=>clearTimeout(timer));};
function download(blob,filename){const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=filename;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}

export class DynamicVideoExporter {
 constructor({target,button,cancel,status,prepare,applyState,ready,trajectory,duration}){Object.assign(this,{target,button,cancel,status,prepare,applyState,ready,trajectory,duration});this.busy=false;
  button.onclick=()=>this.start();cancel.onclick=()=>this.controller?.abort(new DOMException('Video export cancelled.','AbortError'));
 }
 async start(){
  if(this.busy)return;
  this.busy=true;this.button.disabled=true;this.cancel.hidden=false;this.controller=new AbortController();
  this.status.textContent='Preparing video…';let session,stream,recorder,stopped,stopResolve,stopReject,blob,mime;
  try{
   mime=recorderMimeType(globalThis.MediaRecorder);
   if(!HTMLCanvasElement.prototype.captureStream)throw new Error('Canvas video capture is unavailable in this browser.');
   session=await this.prepare();await document.fonts.ready;
   const capture=new DynamicDomCapture(this.target),chunks=[],trajectory=this.trajectory(),duration=Math.max(1000,this.duration());
   if(!trajectory?.states?.length)throw new Error('Load a trajectory before exporting.');
   const errors=[];
   const present=async()=>{stream?.getVideoTracks()[0]?.requestFrame?.();await nextPaint();};
   await exportOrderedStates({states:trajectory.states,signal:this.controller.signal,
    progress:(index,total)=>{this.status.textContent=`Exporting video… State ${index+1} / ${total}`;this.target.dataset.exportState=String(index);},
    apply:index=>timeout(this.applyState(index),120000,'The trajectory state did not finish loading.'),
    ready:()=>timeout(this.ready(),120000,'The dashboard did not finish rendering.'),
    record:async()=>{
     capture.beginState();
     await capture.draw();this.controller.signal.throwIfAborted();
     if(!recorder){
      stream=capture.canvas.captureStream(VIDEO_FPS);recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6000000});
      stopped=new Promise((resolve,reject)=>{stopResolve=resolve;stopReject=reject;});stopped.catch(()=>{});
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      recorder.onerror=event=>{const error=event.error||new Error('Video encoding failed.');errors.push(error);stopReject(error);};
      recorder.onstop=()=>stopResolve();recorder.start(250);
     }
     await present();
     const start=performance.now();let lastFrame=start;
     while(performance.now()-start<duration){
      this.controller.signal.throwIfAborted();if(errors.length)throw errors[0];
      await nextPaint();if(performance.now()-lastFrame<1000/VIDEO_FPS)continue;
      await capture.draw();await present();lastFrame=performance.now();
     }
     // Keep one continuous recorder clock. While the next state loads, the canvas
     // retains this complete frame; partially rendered states never enter the video.
     await timeout(this.ready({transitions:true}),20000,'A chart transition did not finish.');await capture.draw();await present();await nextPaint();
    },
    restore:async()=>{if(recorder&&recorder.state!=='inactive'){recorder.stop();await timeout(stopped,15000,'Video encoder did not finish.');}await session.restore();session=null;}
   });
   if(errors.length)throw errors[0];
   blob=new Blob(chunks,{type:mime});if(blob.size<1024)throw new Error('Video capture produced an empty recording.');
   const filename=videoFilename(trajectory.trajID);download(blob,filename);
   this.status.textContent=`Video saved: ${filename}`;this.target.dataset.exportResult=JSON.stringify({filename,bytes:blob.size,mime,fps:VIDEO_FPS,stateDuration:duration});
  }catch(error){this.status.textContent=error.name==='AbortError'?'Video export cancelled.':`Video export failed: ${error.message}`;this.status.dataset.error=error.name==='AbortError'?'false':'true';}
  finally{
   if(recorder&&recorder.state!=='inactive')recorder.stop();stream?.getTracks().forEach(track=>track.stop());
   if(session)try{await session.restore();}catch(error){this.status.textContent=`Could not restore dashboard: ${error.message}`;}
   this.busy=false;this.button.disabled=false;this.cancel.hidden=true;delete this.target.dataset.exportState;
  }
 }
}
