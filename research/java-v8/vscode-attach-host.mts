import { resolve } from 'node:path';
import {config} from '../../lib/compiler.mts';
import {runJavaDebug} from '../../lib/java-dev.mts';
const root=resolve('.rimeweave/LaunchTest');
const game=await runJavaDebug(config(root,'fabric'),'fabric',{minecraftRoot:'D:/Program Files/PCL/.minecraft',versionId:'Fabulously Optimized',fabricApiJar:'D:/Program Files/PCL/.minecraft/versions/Fabulously Optimized/mods/fabric-api-0.116.12+1.21.1.jar',inspectorPort:9229,world:'New World'});
console.log('RIME_VSCODE_ATTACH_READY',game.child.pid,game.bridge.httpPort);
game.child.stdout?.on('data',d=>{let s=d.toString();if(/Loading Minecraft|joined|Starting integrated|ERROR|Failed/.test(s))process.stdout.write(s)});
game.child.stderr?.on('data',d=>process.stderr.write(d));
game.child.once('exit',code=>console.log('Minecraft exited',code));
