// DB 왕복 지연을 흉내 내는 로컬 전용 TCP 프록시. 측정 방법은 docs/06-성능/결과/2026-12-25-10배-탐색/README.md
// TCP proxy that adds one-way latency to Postgres. usage: node dbproxy.mjs <listenPort> <oneWayMs> [bytesPerSec=0 unlimited] [upstreamPort=5432]
import net from "node:net";
const [,, port, ms, bps="0", up="5432"] = process.argv; const d=+ms, rate=+bps;
let conns=0, roundtrips=0;
function pipe(a,b,count){ let free=0; a.on("data",(c)=>{ if(count) roundtrips++; const now=performance.now(); const start=Math.max(now,free); free=start+(rate?c.length/rate*1000:0); const at=free+d; setTimeout(()=>{ if(!b.destroyed) b.write(c); }, at-now); }); a.on("end",()=>setTimeout(()=>b.end(),d)); a.on("error",()=>b.destroy()); a.on("close",()=>setTimeout(()=>b.destroy(),d+5)); }
net.createServer((c)=>{ conns++; const u=net.connect(+up,"127.0.0.1"); c.setNoDelay(true); u.setNoDelay(true); pipe(c,u,true); pipe(u,c,false); }).listen(+port,"127.0.0.1",()=>console.log(`dbproxy :${port} -> :${up} +${d}ms each way rate=${rate}`));
process.on("SIGUSR2",()=>{ console.log(JSON.stringify({conns,clientPackets:roundtrips})); conns=0; roundtrips=0; });
