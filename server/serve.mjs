import { createServer } from 'node:http';
import { createAnalysisMiddleware } from './contract-analysis.mjs';
import { deploymentGate } from './analysis-quota.mjs';

const port = Number(process.env.PORT || 8787);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是有效的 TCP 端口。');
const gate = process.env.JUJIAN_ORIGIN ? deploymentGate(process.env) : undefined;
const analyze = createAnalysisMiddleware({gate});
const server = createServer((req,res)=>void analyze(req,res,()=>{res.writeHead(404);res.end();}));
server.listen(port,'127.0.0.1',()=>console.log('居间分析接口正在 127.0.0.1:'+port+' 监听。'));
function stop() {server.close(()=>gate?.close());}
process.once('SIGTERM',stop);process.once('SIGINT',stop);
