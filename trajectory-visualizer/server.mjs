import http from 'node:http';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DataRepository} from './lib/data.mjs';
import {LEVELS} from './lib/spatial.mjs';
import {CalculatedIndicatorService} from './lib/calculated-service.mjs';
import {availableSpatialLevels} from './lib/dashboard-model.mjs';
import {normalizeScopeDisplayLevel} from './lib/scope-context.mjs';
import {normalizedSpatialSelection,projectSpatialSelection} from './lib/spatial-selection.mjs';
const appRoot=fileURLToPath(new URL('.',import.meta.url));
const bundledDataRoot=path.resolve(appRoot,'../demo-data');
// The original full local data root remains available with
// TRAJECTORY_DATA_ROOT=..; GitHub/Render uses the bundled reduced package.
const localWorkspaceRoot=path.resolve(appRoot,'..');
export const root=path.resolve(appRoot,process.env.TRAJECTORY_DATA_ROOT||
  (existsSync(path.join(bundledDataRoot,'catalog.json'))?bundledDataRoot:localWorkspaceRoot));
const startedAt=new Date().toISOString();
export const repository=new DataRepository(root);
export const calculatedIndicators=new CalculatedIndicatorService(root,repository);
const publicRoot=path.join(appRoot,'public');
async function requestBody(req){let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>65536)throw new Error('Request is too large');parts.push(chunk);}return JSON.parse(Buffer.concat(parts).toString('utf8'));}
export function createServer(repo=repository,measures=calculatedIndicators){return http.createServer(async(req,res)=>{
  const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-cache'});res.end(JSON.stringify(value,(_,v)=>typeof v==='bigint'?Number(v):v));};
  try{
    const url=new URL(req.url,'http://localhost');
    const calculated=url.pathname.match(/^\/api\/trajectory\/(TRAJ\d+)\/calculated-indicators(?:\/([A-Za-z0-9-]+)\/(evaluate|save|map))?$/);
    if(calculated){const [,id,indicatorId,action]=calculated;
      if(req.method==='POST'&&!action)return json(await measures.create(id,await requestBody(req)),201);
      if(req.method==='POST'&&action==='evaluate')return json(await measures.evaluate(id,indicatorId,await requestBody(req)));
      if(req.method==='POST'&&action==='save')return json(await measures.save(id,indicatorId));
      if(req.method==='POST'&&action==='map'){
       const context=await measures.evaluate(id,indicatorId,await requestBody(req));
       const codes=context.groups.map(g=>g.code),features=await repo.spatial.features(context.spatialLevel,codes);
       const found=new Set(features.map(f=>f.properties.code));return json({type:'FeatureCollection',features,level:context.spatialLevel,missing:codes.filter(c=>!found.has(c))});
      }
      return json({error:'Unsupported method'},405);
    }
    const view=url.pathname.match(/^\/api\/trajectory\/(TRAJ\d+)\/indicator-view$/);
    if(view&&req.method==='POST'){
      const id=view[1],body=await requestBody(req),index=Number(body.state||0);
      if(!Number.isInteger(index)||index<0)throw new Error('Invalid state index');
      const loaded=await repo.load(id),state=loaded.metadata.states[index];
      if(!state)throw new Error('Unknown state');
      const indicator=state.indicators?.find(item=>item.indicatorID===body.indicatorId)||measures.find(loaded,id,body.indicatorId);
      if(!indicator)throw new Error('Unknown indicator in state');
      let result;
      if(indicator.evaluationMode==='contextual'){
        const scopeLevel=state.stateScope.spatialScope.spatialScopeLevel;
        const possible=availableSpatialLevels(scopeLevel,indicator.finestReachableSpatialLevel)
          .filter(level=>indicator.availableSpatialLevels?.includes(level));
        const spatialLevel=body.spatialLevel||possible[0];
        if(!possible.includes(spatialLevel))throw new Error(`Unsupported spatial view level ${spatialLevel}`);
        const temporalLevels=indicator.availableTemporalLevels?.length?indicator.availableTemporalLevels:[indicator.finestReachableTemporalLevel||state.stateScope.temporalScope.temporalScopeLevel];
        const temporalLevel=body.temporalLevel||temporalLevels.includes(state.stateScope.temporalScope.temporalScopeLevel)&&state.stateScope.temporalScope.temporalScopeLevel||temporalLevels[0];
        if(!temporalLevels.includes(temporalLevel))throw new Error(`Unsupported temporal view level ${temporalLevel}`);
        result=await measures.evaluate(id,body.indicatorId,{state:index,spatialLevel,temporalLevel,
          selectedCodes:body.selectedCodes||[],selectionLevel:spatialLevel});
        result={...result,indicatorID:body.indicatorId,name:indicator.name,availableLevels:possible,availableTemporalLevels:temporalLevels};
      }else result=await repo.indicatorView(id,index,body.indicatorId,body.spatialLevel,body.selectedCodes||[],body.temporalLevel);
      return json(result);
    }
    const spatialSelection=url.pathname.match(/^\/api\/trajectory\/(TRAJ\d+)\/spatial-selection\/resolve$/);
    if(spatialSelection&&req.method==='POST'){
      const body=await requestBody(req),selection=normalizedSpatialSelection(body.spatialLevel,body.codes||[]);
      if(!LEVELS[selection.spatialLevel]||!LEVELS[body.targetLevel]||selection.codes.length>100000)throw new Error('Invalid spatial selection');
      await repo.load(spatialSelection[1]);
      const codes=await projectSpatialSelection(repo.spatial,selection,body.targetLevel);
      const names=await repo.spatial.names(body.targetLevel);
      return json({spatialLevel:body.targetLevel,codes,members:codes.map(code=>({code,name:names.get(code)||code}))});
    }
    const geometry=url.pathname.match(/^\/api\/trajectory\/(TRAJ\d+)\/geometry$/);
    if(geometry&&req.method==='POST'){
      const body=await requestBody(req);
      await repo.load(geometry[1]);
      if(body.state!=null){
        const index=Number(body.state);
        if(!Number.isInteger(index)||index<0||!LEVELS[body.level])throw new Error('Invalid spatial geometry request');
        return json(await repo.mapGeometry(geometry[1],index,body.level));
      }
      const codes=body.codes||[];
      if(!LEVELS[body.level]||!Array.isArray(codes)||codes.length>100000)throw new Error('Invalid spatial geometry request');
      if(!codes.length)return json({type:'FeatureCollection',level:body.level,features:[]});
      const features=await repo.spatial.features(body.level,codes);
      return json({type:'FeatureCollection',level:body.level,features});
    }
    if(req.method!=='GET')return json({error:'Unsupported method'},405);
    if(url.pathname==='/api/health')return json({service:'territorial-trajectory-visualizer',pid:process.pid,startedAt,serverFile:fileURLToPath(import.meta.url),dataRoot:repo.root||root,capabilities:['scope-context','prepared-scope-context','queued-measures'],topologyRoot:repo.spatial?await repo.spatial.topology.resolvedRoot():null});
    if(url.pathname==='/api/catalog')return json({trajectories:await repo.catalog(),levels:LEVELS});
    const match=url.pathname.match(/^\/api\/trajectory\/(TRAJ\d+)(?:\/(scope|scope-context|metric-map))?$/);
    if(match){const [,id,action]=match;if(!action)return json((await repo.load(id)).payload);
      const state=Number(url.searchParams.get('state')||0);if(!Number.isInteger(state)||state<0)return json({error:'Invalid state index'},400);
      if(action==='scope')return json(await repo.geometry(id,state));
      if(action==='scope-context'){
        const display=normalizeScopeDisplayLevel(url.searchParams.get('display'));if(!Object.hasOwn(LEVELS,display))return json({error:'Invalid scope display level',code:'INVALID_SCOPE_DISPLAY_LEVEL'},400);
        return json(await repo.scopeContext(id,state,display));
      }
      return json(await repo.metricGeometry(id,state,url.searchParams.get('indicator')));
    }
    if(url.pathname==='/api'||url.pathname.startsWith('/api/'))return json({error:`Unknown API route: ${req.method} ${url.pathname}`,code:'API_ROUTE_NOT_FOUND'},404);
    const relative=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).replace(/^\//,'');
    const file=path.resolve(publicRoot,relative);
    if(!file.startsWith(publicRoot+path.sep))return json({error:'Not found'},404);
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
    const content=await fs.readFile(file);
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});res.end(content);
  }catch(error){if(res.headersSent){res.end();return;}const message=error.code==='ENOENT'?`Local resource not found: ${error.path||error.message}`:error.message;
    json({error:message,code:error.code==='ENOENT'?'LOCAL_RESOURCE_NOT_FOUND':error.code||'APPLICATION_ERROR'},error.code==='ENOENT'?404:/Unknown|Invalid|Unsupported|Select |Missing|required|source|view|filter|reachable|formula|granularity/i.test(message)?400:500);}
});}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||4173),host=process.env.HOST||'0.0.0.0',server=createServer();
 server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is already in use. The existing process is still serving its loaded server code. Stop that trajectory server and restart; rebuilding the frontend does not reload server.mjs.`:error);process.exitCode=1;});
 server.listen(port,host,()=>console.log(`Trajectory visualization: http://127.0.0.1:${server.address().port}\nListening on: http://${host}:${server.address().port}\nLocal data: ${root}\nServer PID: ${process.pid}; runtime details: /api/health`));
}
