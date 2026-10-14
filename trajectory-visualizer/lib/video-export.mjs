export const VIDEO_FPS=24;
export const videoFilename=id=>`${String(id).replace(/[^A-Za-z0-9_-]/g,'_')}_dynamic_visualization.webm`;
export function recorderMimeType(Recorder){
 if(!Recorder?.isTypeSupported)throw new Error('Video export requires a browser with MediaRecorder support. Use a current Edge or Chrome browser.');
 const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(type=>Recorder.isTypeSupported(type));
 if(!mime)throw new Error('This browser cannot record WebM video. Use a current Edge or Chrome browser.');
 return mime;
}
export async function exportOrderedStates({states,apply,ready,record,restore,progress=()=>{},signal}){
 try{
  for(let index=0;index<states.length;index++){
   signal?.throwIfAborted();progress(index,states.length);
   await apply(index);await ready();signal?.throwIfAborted();
   await record(index);signal?.throwIfAborted();
  }
 }finally{await restore();}
}
