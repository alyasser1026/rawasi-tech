import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const errors=[];
const credential=/sb_secret_[A-Za-z0-9_-]{24,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|sk-proj-[A-Za-z0-9_-]{32,}/;
for(const file of files){
 if(/(^|\/)\.env(?:\.|$)/.test(file) && !/\.(?:example|sample|template)$/.test(file))errors.push(file+': tracked environment file');
 if(!/\.(?:ts|tsx|js|mjs|json|sql|ya?ml|md)$/.test(file))continue;
 const source=readFileSync(file,'utf8');
 let privilegedJwt=false;
 for(const token of source.match(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)||[]){try{if(JSON.parse(Buffer.from(token.split('.')[1],'base64url')).role==='service_role')privilegedJwt=true;}catch{}}
 if(credential.test(source)||privilegedJwt)errors.push(file+': possible private credential');
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else console.log('No tracked private environment files or credential patterns.');
