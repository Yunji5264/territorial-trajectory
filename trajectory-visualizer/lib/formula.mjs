import {aggregate,numeric} from './model.mjs';
function splitArgs(text){let depth=0,bracket=0,start=0;const out=[];for(let i=0;i<text.length;i++){const c=text[i];if(c==='[')bracket++;if(c===']')bracket--;if(!bracket){if(c==='(')depth++;if(c===')')depth--;if(c===',' && !depth){out.push(text.slice(start,i).trim());start=i+1;}}}out.push(text.slice(start).trim());return out;}
const reference=/^([^\[\]]+)\[([^\]]+)\]$/;
export function evaluateFormula(formula, frames) {
  function run(expr, filters=[]){
    expr=expr.trim();if(/^[-+]?\d+(\.\d+)?$/.test(expr))return Number(expr);
    const call=expr.match(/^([a-z]+)\s*\(([\s\S]*)\)$/i);if(!call)throw new Error('Unsupported formula syntax');
    const fn=call[1].toUpperCase(),args=splitArgs(call[2]);
    if(fn==='DIVIDE') {const a=run(args[0],filters),b=run(args[1],filters);if(a===null||b===null)return null;return b===0?(args[2]?run(args[2],filters):null):a/b;}
    if(fn==='CALCULATE')return run(args[0],[...filters,...args.slice(1)]);
    const ops={SUM:'sum',AVERAGE:'mean',MIN:'min',MAX:'max',COUNT:'count'};
    if(!ops[fn])throw new Error(`Unsupported formula function: ${fn}`);
    const ref=args[0]?.match(reference);if(!ref)throw new Error('Formula requires a table[column] reference');
    const table=ref[1].trim(),column=ref[2],rows=frames.get(table);if(!rows)throw new Error(`Formula source unavailable: ${table}`);
    const predicates=filters.map(f=>{
      const m=f.match(/^([^\[\]]+)\[([^\]]+)\]\s*(>=|<=|<>|!=|=|>|<)\s*(.*?)\s*$/);if(!m || m[1].trim()!==table)throw new Error('Unsupported cross-table filter');
      const raw=m[4].replace(/^['"]|['"]$/g,'');return r=>{const left=numeric(r[m[2]]),right=numeric(raw);const a=left??String(r[m[2]]??''),b=right??raw;
        return {'>':()=>a>b,'<':()=>a<b,'>=':()=>a>=b,'<=':()=>a<=b,'=':()=>a===b,'!=':()=>a!==b,'<>':()=>a!==b}[m[3]]();};
    });
    return aggregate(rows.filter(r=>predicates.every(p=>p(r))).map(r=>r[column]),ops[fn]);
  }
  return run(formula);
}
