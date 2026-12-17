import {writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const info=await (await fetch('https://registry.npmjs.org/@echogarden%2fespeak-ng-emscripten/0.3.5')).json();
const bytes=Buffer.from(await (await fetch(info.dist.tarball)).arrayBuffer());
const hash='sha512-'+createHash('sha512').update(bytes).digest('base64');
if(hash!=='sha512-Izbkm7NWccwb//RKgOp1/0k21StKN1DFIn+K7GU1XN7n6pmSi4bsk/0tYUsgQbysC4GVyrVompNmLInU/BFE+A==')throw Error('Integrity mismatch');
console.log(hash);
mkdirSync('voice-runtime',{recursive:true});
writeFileSync('voice-runtime/voice.tgz',bytes);
execFileSync('tar',['-xzf','voice-runtime/voice.tgz','-C','voice-runtime'],{stdio:'inherit'});

