const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const C=require('../public/weather-core.js');
const Bulletin=require('../public/daily-bulletin.js');
const now=Date.parse('2026-10-22T08:30:00Z'),date=C.dayKey(now),start=Date.parse(date+'T00:00:00+03:00');
function fixture(){
 const d={daily:{time:Array.from({length:7},(_,i)=>C.dayKey(start+(i+.5)*C.DAY)),temperature_2m_min:Array(7).fill(20),temperature_2m_max:Array(7).fill(32),weather_code:Array(7).fill(0),precipitation_probability_max:[2,20,97,50,30,0,10],precipitation_sum:[0,1.2,8,3,0.4,0,0.1],wind_gusts_10m_max:Array(7).fill(55)},
 hourly:{time:Array.from({length:168},(_,i)=>new Date(start+3*C.HOUR+i*C.HOUR).toISOString().slice(0,16)),temperature_2m:Array(168).fill(25),weather_code:Array(168).fill(0),wind_speed_10m:Array(168).fill(8),wind_gusts_10m:Array(168).fill(20),precipitation_probability:Array(168).fill(2),precipitation:Array(168).fill(0),relative_humidity_2m:Array(168).fill(40),wind_direction_10m:Array(168).fill(0)},
 engine:{schema:'hada-weather-engine-v1',fetchedAt:now}};
 d.engine.dust={hourly:{time:d.hourly.time.slice(0,72),dust:Array(72).fill(5)}};
 return d;
}
test('dust level and current dust are explicit',()=>{
 assert.equal(C.dustLevel(10),'خفيف');assert.equal(C.dustLevel(100),'متوسط');assert.equal(C.dustLevel(2291),'شديد');assert.equal(C.dustLevel(null),null);
 const d=fixture();d.engine.dust.hourly.dust[11]=2291;
 const cur=C.dustNow(d,now);assert.equal(cur.level,'شديد');assert.equal(cur.value,2291);
});
test('very high model dust is worded as an expectation, not a confirmed severe storm',()=>{
 const d=fixture();d.engine.dust.hourly.dust[14]=2000;d.hourly.wind_speed_10m[14]=3;
 const items=C.alerts(d,now).items;assert.ok(items.some(x=>x.kind==='dust'&&/غبار صحراوي مؤثر متوقع/.test(x.text)));
 const moderate=fixture();moderate.engine.dust.hourly.dust[14]=400;
 assert.ok(!C.alerts(moderate,now).items.some(x=>x.kind==='dust'));
});
test('strong gusts and fog alert',()=>{
 const d=fixture();d.hourly.wind_gusts_10m[14]=56;d.hourly.weather_code[20]=45;
 const kinds=C.alerts(d,now).items.map(x=>x.kind);assert.ok(kinds.includes('gust'));assert.ok(kinds.includes('fog'));
});
test('best week carries rain amount',()=>{
 const r=C.bestWeek(fixture(),now);assert.equal(r.chance,97);assert.equal(r.amount,8);
});
test('rain period wording is honest for tiny probability and shows amount and hour',()=>{
 const sandbox={window:{},document:{getElementById:()=>null},Intl,Date};
 vm.runInNewContext(fs.readFileSync('public/rain-period.js','utf8'),sandbox);
 const v=sandbox.window.HadaRainPeriod.view({time:['2026-12-29T15:00'],precipitation_probability:[2],precipitation:[0]},Date.parse('2026-12-24T12:00:00Z'));
 assert.match(v.value,/لا فرصة مطر تذكر/);assert.match(v.value,/2٪/);assert.match(v.value,/0 ملم/);assert.match(v.period,/الساعة/);
 const v2=sandbox.window.HadaRainPeriod.view({time:['2026-12-29T15:00'],precipitation_probability:[80],precipitation:[4.25]},Date.parse('2026-12-24T12:00:00Z'));
 assert.match(v2.value,/80٪/);assert.match(v2.value,/4\.3 ملم/);
});
test('morning bulletin survives expired star table and shows rain amount',()=>{
 const d=fixture();
 const calendar={observers:[{id:'thay',name:'الطهيبي'},{id:'qushar',name:'قشعر'}],current:()=>null};
 const b=Bulletin.build(d,new Date(now),calendar);
 assert.doesNotMatch(b.pushText,/النجوم الزراعية/);assert.match(b.pushText,/توقعات اليوم/);assert.match(b.pushText,/الكمية المتوقعة 0\.0 ملم/);
});
test('bulletin gust falls back to hourly max when daily field missing',()=>{
 const d=fixture();delete d.daily.wind_gusts_10m_max;d.hourly.wind_gusts_10m[10]=52;
 const b=Bulletin.build(d,new Date(now),null);assert.equal(b.gust,52);assert.ok(b.notices.some(n=>/هبّات/.test(n)));
});
test('emergency title has no test word and morning gate ignores stars',()=>{
 const s=fs.readFileSync('workers/notifications.js','utf8');
 assert.doesNotMatch(s,/\\u0627\\u062E\\u062A\\u0628\\u0627\\u0631/);
 assert.doesNotMatch(s,/n\.stars\?\.length!==2/);
 assert.match(s,/14\.212599/);assert.doesNotMatch(s,/14\.230586/);
});
test('weather engine uses village point and requests daily gusts',async()=>{
 const E=await import('../workers/weather-engine.js');
 assert.match(E.weatherUrl(),/latitude=14\.212599/);assert.match(E.weatherUrl(),/wind_gusts_10m_max/);
 assert.match(E.DUST_URL,/latitude=14\.212599/);
});
test('actual preview response is accepted and a slow optional model cannot stall it',async()=>{
 const E=await import('../workers/weather-engine.js');
 const d=fixture();
 // Shape and values from the live preview response on 2026-12-24 18:00.
 Object.assign(d,{latitude:14.235501,longitude:47.16266,timezone:'Asia/Aden',
  current:{time:date+'T11:00',temperature_2m:19.8,relative_humidity_2m:22,weather_code:0,wind_speed_10m:17.4,wind_direction_10m:354,wind_gusts_10m:39.2,precipitation:0},
  current_units:{temperature_2m:'°C',wind_speed_10m:'km/h'},
  hourly_units:{precipitation:'mm',precipitation_probability:'%'},
  daily_units:{precipitation_sum:'mm'}});
 d.hourly.uv_index=Array(168).fill(0);
 assert.equal(E.validate(JSON.parse(JSON.stringify(d)),now).current.temperature_2m,19.8);
 assert.throws(()=>E.validate({...d,latitude:15},now),/invalid_weather/);
 const dust={latitude:14.200005,longitude:47.199997,timezone:'Asia/Aden',hourly_units:{dust:'μg/m³'},hourly:{time:d.hourly.time.slice(0,72),dust:Array(72).fill(2273)}};
 const reply=body=>({ok:true,status:200,body:new Response(JSON.stringify(body)).body});
 const fetcher=(url,opts)=>new Promise((resolve,reject)=>{
  if(url.includes('air-quality'))return resolve(reply(dust));
  if(url.includes('models=')){opts.signal.addEventListener('abort',()=>reject(opts.signal.reason));return;}
  resolve(reply(JSON.parse(JSON.stringify(d))));
 });
 const started=Date.now();
 const engine=await E.readEngine(now,fetcher,50);
 assert.ok(Date.now()-started<1000,'optional models must not stall the response');
 assert.equal(engine.current.wind_gusts_10m,39.2);
 assert.equal(engine.engine.dust.hourly.dust[0],2273);
 assert.equal(engine.engine.availableModels,0);
});
test('page shows dust and gusts, hides empty ad, explains privacy',()=>{
 const html=fs.readFileSync('public/index.html','utf8');
 for(const id of ['liveDust','liveGust','liveDustNote','bestRainNote'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/أعلى احتمال مطر قادم/);assert.doesNotMatch(html,/أفضل فرصة مطر قادمة/);
 assert.match(html,/ad-banner" aria-label="مساحة إعلانية" hidden/);
 assert.match(html,/الخصوصية ببساطة/);assert.match(html,/lat=14\.212599/);
});
test('sitemap and robots are public assets and secrets are ignored',()=>{
 assert.ok(fs.existsSync('public/sitemap.xml'));assert.ok(fs.existsSync('public/robots.txt'));
 const gi=fs.readFileSync('.gitignore','utf8');assert.match(gi,/^\.env$/m);assert.match(gi,/^\.dev\.vars$/m);
 assert.match(fs.readFileSync('scripts/sync-public-assets.mjs','utf8'),/application\/xml/);
});
test('OneSignal loads only after visitor opens alerts modal',()=>{
 const s=fs.readFileSync('public/preview-push.js','utf8');
 assert.match(s,/loadSdk/);assert.match(s,/installApp'\)\?\.addEventListener\('click',loadSdk\)/);
 assert.doesNotMatch(s,/document\.head\.appendChild\(script\);\n document\.addEventListener\('visibilitychange'/);
});
test('preview builds have an isolated previews block with notifications off',()=>{
 const config=JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'));
 assert.equal(config.previews?.vars?.PUBLIC_NOTIFICATIONS_ENABLED,'0');
 assert.equal(config.previews?.vars?.PUBLIC_SCHEDULE_ENABLED,'0');
 assert.deepEqual(config.previews?.kv_namespaces,[]);
 assert.equal(config.preview_urls,true);
 assert.equal(config.vars?.PUBLIC_NOTIFICATIONS_ENABLED,'1');
 assert.equal(config.vars?.PUBLIC_SCHEDULE_ENABLED,'1');
});
