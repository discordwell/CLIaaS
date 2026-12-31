import { execSync } from 'child_process'; import { readFileSync } from 'fs';
const ls=(c)=>execSync(c,{encoding:'utf8',maxBuffer:1e8}).trim().split('\n').filter(Boolean);
const routes=ls("git ls-files 'src/app/api/**/route.ts'");
const users=ls("git ls-files src cli sdk packages public scripts deploy docs README.md AGENTS.md WIZARD | grep -E '\\.(ts|tsx|js|mjs|sh|md|json|html)$' | grep -v EasterEgg | grep -v '^public/ra' | grep -v '__tests__' | grep -v '\\.test\\.' | grep -v 'src/app/api/.*route.ts$' ").concat(['src/app/api/docs/route.ts']);
const texts=users.map(f=>{try{return [f,readFileSync(f,'utf8')]}catch{return [f,'']}});
const out={};
for (const r of routes){ const url=r.replace('src/app','').replace('/route.ts','');
  const re=new RegExp(url.replace(/[.*+?^$(){}|\\]/g,'\\$&').replace(/\[[^\]]+\]/g,'(?:\\$\\{[^}]+\\}|:[a-zA-Z]+|\\{[a-zA-Z]+\\}|[a-zA-Z0-9_<>-]+)')+'(?![\\w/-])');
  const by=texts.filter(([f,t])=>re.test(t)).map(([f])=>f);
  if(!by.length) (out[url.split('/')[2]]??=[]).push(url); else if (process.argv[2]) console.log(url,'<-',by.slice(0,3).join(' ')); }
for (const [k,v] of Object.entries(out)) console.log(k+': '+v.map(u=>u.replace('/api/'+k,'')||'/').join('  '));
