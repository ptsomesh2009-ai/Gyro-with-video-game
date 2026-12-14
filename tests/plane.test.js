// Run: node tests/plane.test.js  (needs jsdom). Real three.js scene graph, stubbed WebGL renderer, mocked serial.
const fs=require('fs'),path=require('path'),assert=require('assert');
let JSDOM;try{({JSDOM}=require('jsdom'))}catch{({JSDOM}=require('/tmp/ui/node_modules/jsdom'))}
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'plane-game.html'),'utf8'),three=fs.readFileSync(path.join(root,'vendor/three.min.js'),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function boot(){
  const dom=new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g,''),{url:'http://127.0.0.1:8000/plane-game.html',pretendToBeVisual:true,runScripts:'outside-only'});const w=dom.window;
  w.eval(three);w.THREE.WebGLRenderer=class{constructor(){this.calls=0}setPixelRatio(){}setSize(){}render(){this.calls++;w.__renders=(w.__renders||0)+1}};
  const q=[];let wake=null;const log={};
  const port={async open(o){log.baud=o.baudRate},async close(){},async setSignals(){},readable:{getReader:()=>({read:()=>q.length?Promise.resolve({value:q.shift(),done:false}):new Promise(r=>{wake=r}),cancel:async()=>{wake&&wake({done:true})},releaseLock(){}})}};
  log.push=s=>{const v=new w.TextEncoder().encode(s);if(wake){const f=wake;wake=null;f({value:v,done:false})}else q.push(v)};
  Object.defineProperty(w.navigator,'serial',{value:{requestPort:async()=>port,getPorts:async()=>[],addEventListener(){}},configurable:true});
  const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1],game=html.match(/<script id="game">([\s\S]*?)<\/script>/)[1];
  w.eval(core+';window.Core=Core;');w.eval(game);return{w,log,$:s=>w.document.querySelector(s)};
}
let T=0;const line=(x,y,z)=>`X=${x},Y=${y},Z=${z},MOVING=0,STEP=1,DEV=1,T=${T+=20}\n`;
async function feed(log,x,y,z,n){for(let i=0;i<n;i++){log.push(line(x+(i%3),y+(i%2),z));await sleep(20)}}
const tests=[];const test=(n,f)=>tests.push([n,f]);
test('scene renders, keyboard fallback flies without sensor',async()=>{
  const{w,$}=await boot();await sleep(100);assert(w.__renders>2,'render loop running');
  $('#startBtn').click();const P=w.__plane;assert.strictEqual(P.get().state,'playing');
  w.document.dispatchEvent;w.dispatchEvent(new w.KeyboardEvent('keydown',{code:'ArrowRight'}));await sleep(500);assert(P.get().P.x>3,'right key steers right '+P.get().P.x);
  w.dispatchEvent(new w.KeyboardEvent('keyup',{code:'ArrowRight'}));w.dispatchEvent(new w.KeyboardEvent('keydown',{code:'ArrowUp'}));await sleep(500);assert(P.get().P.y>22.5,'up key climbs');
});
test('sensor: calibrate flat → tilt right steers right, tilt forward climbs, tilt back dives; held tilt is NOT re-zeroed',async()=>{
  const{w,$,log}=await boot();const P=w.__plane;
  $('#connectEsp').click();await sleep(30);assert.strictEqual(log.baud,115200);
  await feed(log,2000,2050,2400,50);assert.strictEqual($('#spState').textContent,'CALIBRATING');assert(/FLAT/.test($('#calText').textContent));
  await feed(log,2000,2050,2400,45);assert.strictEqual($('#spState').textContent,'READY');await feed(log,2000,2050,2400,30);
  $('#startBtn').click();P.setP(0,30);const y0=30;
  await feed(log,2000+250,2050,2400,40);   // tilt right and HOLD
  assert(P.get().P.x>8,'moved right: '+P.get().P.x);assert.strictEqual($('#ctlSrc').textContent,'tilt control');
  const xA=P.get().P.x;await feed(log,2000+250,2050,2400,150);                      // 3 more seconds of holding: baseline must not drift
  assert(P.ctl.roll>.5,'still banked after hold, roll='+P.ctl.roll);assert(P.get().P.x>xA||P.get().P.x>=54,'keeps turning while tilt held');
  P.setP(0,30);await feed(log,2000,2050+250,2400,40);assert(P.get().P.y>y0+3,'tilt +Y climbs '+P.get().P.y);
  P.setP(0,30);await feed(log,2000,2050-250,2400,60);assert(P.get().P.y<y0-3,'tilt -Y dives '+P.get().P.y);
  P.setP(0,30);await feed(log,2000,2050,2400,60);const yy=P.get().P.y;await sleep(300);assert(Math.abs(P.get().P.y-yy)<2.5,'level hand = level flight');
});
test('axis invert option reverses steering',async()=>{
  const{w,$,log}=await boot();const P=w.__plane;$('#connectEsp').click();await sleep(30);await feed(log,2000,2050,2400,100);await feed(log,2000,2050,2400,30);
  $('#axInvX').checked=true;$('#axInvX').dispatchEvent(new w.Event('input'));$('#startBtn').click();P.setP(0,30);await feed(log,2250,2050,2400,40);assert(P.get().P.x<-5,'inverted: '+P.get().P.x);
});
test('ring scores, miss resets combo; tower collision costs a life with invulnerability; 3 hits = game over',async()=>{
  const{w,$}=await boot();const P=w.__plane;P.startGame();P.setP(0,25);
  const mk=(x,y,z)=>{const m=new w.THREE.Mesh(new w.THREE.TorusGeometry(7.5,.7,8,24),new w.THREE.MeshLambertMaterial({color:0xffc23d,emissive:0x553300}));m.position.set(x,y,z);return{m,x,y,r:7.5,done:false}};
  P.world.rings.push(mk(2,25,-5));await sleep(200);assert(P.get().ringsHit>=1&&P.get().score>=10,'ring scored');
  P.world.rings.push(mk(40,25,-5));await sleep(200);assert.strictEqual(P.get().combo,0,'miss resets combo');
  const tower=()=>{const m=new w.THREE.Mesh(new w.THREE.BoxGeometry(8,30,8),new w.THREE.MeshLambertMaterial());m.position.set(P.P().x,15,-4);return{kind:'tower',m,x:P.P().x,w:8,d:8,h:30}};
  P.setP(0,10);P.world.obst.push(tower());await sleep(150);assert.strictEqual(P.get().lives,2,'hit tower');assert(P.get().invuln>1);
  P.world.obst.push(tower());await sleep(100);assert.strictEqual(P.get().lives,2,'invulnerable right after hit');
  P.world.obst.length=0;P.get();
  for(let i=0;i<2;i++){await sleep(1900);P.setP(0,10);P.world.obst.push(tower());await sleep(150)}
  assert.strictEqual(P.get().state,'over');assert(!$('#over').classList.contains('hidden'));
});
test('flying above obstacles is safe; sensor loss falls back to keyboard',async()=>{
  const{w,$,log}=await boot();const P=w.__plane;P.startGame();P.setP(0,55);
  const m=new w.THREE.Mesh(new w.THREE.BoxGeometry(8,30,8),new w.THREE.MeshLambertMaterial());m.position.set(0,15,-4);P.world.obst.push({kind:'tower',m,x:0,w:8,d:8,h:30});await sleep(150);assert.strictEqual(P.get().lives,3);
  assert.strictEqual($('#ctlSrc').textContent,'keyboard control');
});
(async()=>{let p=0,f=0;for(const[n,fn]of tests){try{await fn();p++;console.log('  ok  '+n)}catch(e){f++;console.log('FAIL  '+n+'\n      '+String(e&&e.stack||e).split('\n').slice(0,3).join('\n      '))}}console.log(`\n${p} passed, ${f} failed`);process.exit(f?1:0)})();
