// Tracks real asynchronous rendering work, including work spawned by state subscribers.
export class RenderCoordinator {
 constructor(){this.pending=new Set();this.errors=[];}
 fail(error){this.errors.push(error);}
 track(operation){
  let promise;try{promise=Promise.resolve(operation());}catch(error){promise=Promise.reject(error);}
  this.pending.add(promise);
  promise.then(()=>this.pending.delete(promise),error=>{this.pending.delete(promise);this.fail(error);});
  return promise;
 }
 async settled({after=this.errors.length,paint=()=>Promise.resolve()}={}){
  do{await Promise.allSettled([...this.pending]);await paint();await paint();}while(this.pending.size);
  if(this.errors.length>after)throw this.errors[after];
 }
}
