import { DatabaseSync } from 'node:sqlite';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AnalysisError } from './openai-analysis.mjs';

function limit(value, fallback) {
  const number = Number(value ?? fallback);
  if (!Number.isSafeInteger(number) || number < 1 || number > 100000) throw new Error('每日配额须为 1 至 100000 的整数。');
  return number;
}
const cookieName = '__Host-jujian-device';
export function deploymentGate(env) {
  const url = new URL(env.JUJIAN_ORIGIN);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error('JUJIAN_ORIGIN 应为完整的 HTTPS 源站地址。');
  const perDevice = limit(env.JUJIAN_DEVICE_DAILY,5), global = limit(env.JUJIAN_DAILY_LIMIT,30);
  const db = new DatabaseSync(env.JUJIAN_QUOTA_DB || 'jujian-quota.sqlite');
  db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS usage(day TEXT, device TEXT, n INTEGER, PRIMARY KEY(day,device)); CREATE TABLE IF NOT EXISTS secrets(k TEXT PRIMARY KEY, v TEXT)');
  db.prepare('INSERT OR IGNORE INTO secrets VALUES(?,?)').run('cookie',randomBytes(32).toString('hex'));
  const secret = db.prepare('SELECT v FROM secrets WHERE k=?').get('cookie').v;
  const sign = id => createHmac('sha256',secret).update(id).digest('hex');
  function readId(req) {
    const raw = req.headers.cookie?.split(/;\s*/).find(k=>k.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if (!raw || !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(raw)) return;
    const [id,mac] = raw.split('.');
    if (timingSafeEqual(Buffer.from(mac),Buffer.from(sign(id)))) return id;
  }
  return {
    origin(req) {
      // The listener is bound to loopback. The TLS reverse proxy preserves Host.
      return req.headers.host?.toLowerCase() === url.host && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ? url.origin : undefined;
    },
    identify(req,res) {
      const id = readId(req);
      if (id) return id;
      if (req.method !== 'GET') throw new AnalysisError(403,'请先打开发送预览以启用本设备配额。');
      const fresh = randomBytes(16).toString('hex');
      res.setHeader('Set-Cookie',cookieName+'='+fresh+'.'+sign(fresh)+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000');
      return fresh;
    },
    reserve(id) {
      const day = new Date().toISOString().slice(0,10);
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM usage WHERE day < ?').run(day);
        const tally=db.prepare('SELECT n FROM usage WHERE day=? AND device=?');
        if ((tally.get(day,id)?.n ?? 0) >= perDevice || (tally.get(day,'total')?.n ?? 0) >= global)
          throw new AnalysisError(429,'今日分析配额已用完，仍可手动核对。');
        const charge=db.prepare('INSERT INTO usage VALUES(?,?,1) ON CONFLICT(day,device) DO UPDATE SET n=n+1');
        charge.run(day,id);charge.run(day,'total');db.exec('COMMIT');
      } catch(error) {db.exec('ROLLBACK');throw error;}
    },
    close:()=>db.close(),
  };
}
