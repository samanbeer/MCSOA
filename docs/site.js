// Shared by every page: block drawings, ground edges, motion, menu and copy buttons.
const $=i=>document.getElementById(i),R='https://github.com/samanbeer/MCSOA/releases/download/latest/',APK=R+'mcsoa-universal.apk';
const SH_=m=>`curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --${m}`,cmd=(c,l)=>`<div class="cmd"><code>${c}</code><button type="button" data-copy="${c}">${l}</button></div>`;
const isAndroid=/Android/i.test(navigator.userAgent);if(isAndroid)document.documentElement.classList.add('on-android');

/* ---------- block world ---------- */
const U=30,H=33,P=(x,y,z)=>[((x-y)*U).toFixed(1),((x+y)*U/2-z*H).toFixed(1)].join();
const q=(c,...p)=>`<polygon points="${p.join(' ')}" fill="${c}"/>`;
const sh=(c,k)=>'#'+[1,3,5].map(i=>Math.min(255,Math.round(parseInt(c.substr(i,2),16)*k)).toString(16).padStart(2,'0')).join('');
const L=(c,x,z,w,h,y)=>q(c,P(x,y,z),P(x+w,y,z),P(x+w,y,z+h),P(x,y,z+h));
const Rr=(c,y,z,d,h,x)=>q(c,P(x,y,z),P(x,y+d,z),P(x,y+d,z+h),P(x,y,z+h));
const T=(c,x,y,w,d,z)=>q(c,P(x,y,z),P(x+w,y,z),P(x+w,y+d,z),P(x,y+d,z));
const B=(x,y,z,w,d,h,c)=>L(sh(c,.84),x,z,w,h,y+d)+Rr(sh(c,.64),y,z,d,h,x+w)+T(c,x,y,w,d,z+h);
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const isle=(r,deep,pond,build)=>{let out='';const inn=(x,y,k)=>Math.hypot(x+.5,y+.5)+Math.sin(x*2.3+y*1.7)*.35<k,n=k=>rnd()*k|0;
 for(let s=-2*r-2;s<=2*r;s++)for(let x=-r-1;x<=r;x++){const y=s-x;if(y<-r-1||y>r||!inn(x,y,r))continue;let o='';
  for(let z=-deep;z<=-1;z++){if(!inn(x,y,z==-1?r:r*(1+(z+1)/(deep+.6))))continue;
   if(z<-1){o+=B(x,y,z,1,1,1,z<-2?['#8d9391','#7f8583'][n(2)]:['#8a5e3c','#7d5434'][n(2)]);continue}
   const wet=pond&&x>=2&&y<=-1&&y>=-3&&x<4,g=['#77c24a','#6fb944','#7fca51'][n(3)];
   if(!inn(x,y+1,r)||build){o+=L('#76502f',x,z,1,1,y+1)+L('#549a35',x,z+.7,1,.3,y+1);if(!inn(x,y+1,r))for(let i=0;i<4;i++)o+=L(i%2?'#549a35':'#8a6038',x+n(4)/4,i%2?z+.5:z+n(2)/4,.25,.2,y+1)}
   if(!inn(x+1,y,r)||build){o+=Rr('#583a21',y,z,1,1,x+1)+Rr('#3f7a28',y,z+.7,1,.3,x+1);if(!inn(x+1,y,r))for(let i=0;i<4;i++)o+=Rr(i%2?'#3f7a28':'#684628',y+n(4)/4,i%2?z+.5:z+n(2)/4,.25,.2,x+1)}
   o+=T(wet?'#3f8fe0':g,x-.01,y-.01,1.02,1.02,0);for(let i=0;i<3;i++)o+=T(wet?'#6fb1f0':sh(g,i%2?1.09:.92),x+n(wet?3:4)/4,y+n(4)/4,wet?.5:.25,wet?.12:.25,0)}
  const d=Math.hypot(x+.5,y+.5);out+=build&&d>=3.2?`<g class="col" style="animation-delay:${Math.round((d-3.2)*190)}ms">${o}</g>`:o}
 return out};
const man=(x,y,s,shirt,hair,leg)=>{const b=(a,c,z,w,d,h,k)=>B(x+a*s,y+c*s,z*s,w*s,d*s,h*s,k),f=(a,z,w,h,k)=>L(k,x+a*s,z*s,w*s,h*s,y+.55*s);
 return b(.12,.1,0,.36,.36,.95,leg)+b(.5,.1,0,.36,.36,.95,leg)+b(-.22,.1,.95,.32,.36,1,shirt)+b(.1,.1,.95,.78,.36,1,shirt)+b(.88,.1,.95,.32,.36,1,shirt)+b(.1,-.08,1.95,.78,.63,.78,'#e0ac84')+b(.08,-.1,2.55,.82,.67,.22,hair)+f(.22,2.18,.16,.16,'#fff')+f(.6,2.18,.16,.16,'#fff')+f(.3,2.18,.09,.16,'#234')+f(.6,2.18,.09,.16,'#234')};
const tree=(x,y)=>B(x+.25,y+.25,0,.5,.5,2,'#7a5230')+B(x-.9,y-.9,1.8,2.8,2.8,1,'#4a9a3a')+B(x-.4,y-.4,2.8,1.8,1.8,1,'#58ad44');
const ui=(x,z,w,h,y)=>L('#171c21',x,z,w,h,y)+L('#35c744',x+w*.1,z+h*.58,w*.8,h*.17,y)+L('#fff',x+w*.22,z+h*.81,w*.56,h*.06,y)+L('#ef4b45',x+w*.1,z+h*.36,w*.36,h*.13,y)+L('#4a545c',x+w*.54,z+h*.36,w*.36,h*.13,y)+L('#4a545c',x+w*.1,z+h*.12,w*.8,h*.14,y);
const phone=c=>B(-1.1,-.3,0,2.2,.42,4.3,c)+ui(-.95,.3,1.9,3.75,.12);
const DEV={android:phone('#39424a'),ios:phone('#e9ecee'),
 windows:B(1.35,-1.2,0,1.1,1.9,2.7,'#4a545c')+L('#35c744',1.65,2.1,.5,.16,.7)+L('#20272d',1.6,.4,.6,1.3,.7)+B(-1.1,-.6,0,1.3,.8,.15,'#5b666f')+B(-.6,-.4,.15,.3,.2,.7,'#5b666f')+B(-2.2,-.35,.8,3.3,.3,2.3,'#39424a')+ui(-2.05,.95,3,2,-.05)+B(-1.9,.8,0,2.4,.7,.13,'#dfe4e6'),
 mac:B(-1.7,-1,0,3.4,.16,2.5,'#cfd5d9')+ui(-1.55,.35,3.1,2,-.84)+B(-1.7,-.84,0,3.4,2.2,.18,'#dfe4e7')+T('#39424a',-1.4,-.6,2.8,1.05,.18)+T('#c3cace',-.55,.6,1.1,.6,.18),
 linux:B(-1.9,-1.4,0,3.8,2.8,.6,'#8d9391')+B(-1.6,-1.1,.6,3.2,2.2,.2,'#2f9e55')+B(-1.3,-1,.8,2,.25,.25,'#22282d')+B(-.6,-.45,.8,.85,.85,.2,'#c9d0d3')+B(.8,-.9,.8,.85,.7,.6,'#c3cace')+B(.8,.05,.8,.85,.7,.6,'#c3cace')+B(-1.4,.4,.8,.5,.45,.2,'#22282d')+T('#ff5a52',-.6,.75,.2,.2,.8)+T('#7dff6a',-.25,.75,.2,.2,.8)};
const cloud=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})" opacity=".85">${B(-2,-1,0,4,2,.6,'#ffffff').replace(/#d6d6d6/g,'#e8f4fb').replace(/#a3a3a3/g,'#d3eaf7')}${B(-.6,-.6,.6,2,1.2,.5,'#ffffff').replace(/#d6d6d6/g,'#e8f4fb').replace(/#a3a3a3/g,'#d3eaf7')}</g>`;
const mini=(x,y,c,art)=>`<g transform="translate(${x} ${y})"><g class="bob ${c}">${art}</g></g>`;
const root=document.documentElement,still={get matches(){return !root.classList.contains('motion')}},arc=(k,h)=>Math.sin(Math.min(1,Math.max(0,k))*Math.PI)*h,ease=k=>k<.5?2*k*k:1-2*(1-k)**2;
// Small pages such as /move have no walker and no islands, so both parts are skipped there.
const motionHooks=[];if($('walker')){
$('walker').innerHTML=man(-.5,-.4,1,'#2f9e44','#4a2d1a','#2b3440');
const label=()=>$('motion').textContent=still.matches?'Turn animations on':'Turn animations off';label();
$('motion').onclick=()=>{root.classList.toggle('motion');try{localStorage.setItem('motion',still.matches?'off':'on')}catch{}label();motionHooks.forEach(f=>f());walk()};
let last=0,flip=1,tick=0;const walk=()=>{tick=0;const h=document.querySelector('.hero').offsetHeight,w=document.documentElement.clientWidth,k=Math.min(1,scrollY/h),x=Math.min(w-58,(still.matches?.08:.05+k*.86)*w);if(Math.abs(x-last)>1)flip=x>last?1:-1;last=x;
 $('walker').style.transform=`translate(${x.toFixed(1)}px,${still.matches?0:(-Math.abs(Math.sin(x/16))*9).toFixed(1)}px) scaleX(${-flip})`};
addEventListener('scroll',()=>tick||(tick=requestAnimationFrame(walk)),{passive:true});addEventListener('resize',walk);walk()}
const burst=(host,x,y,cols,n=16,ns)=>{if(still.matches)return;for(let i=0;i<n;i++){const e=ns?document.createElementNS('http://www.w3.org/2000/svg','rect'):document.createElement('i'),a=i*2.4,v=40+i*37%60,s=6+i*5%7;
  if(ns){e.setAttribute('width',s);e.setAttribute('height',s);e.setAttribute('fill',cols[i%cols.length])}else e.style.cssText=`position:fixed;z-index:50;left:0;top:0;width:${s}px;height:${s}px;background:${cols[i%cols.length]};pointer-events:none`;
  host.append(e);const at=(dx,dy)=>`translate(${x+dx}px,${y+dy}px)`;e.animate([{transform:at(0,0)},{transform:at(Math.cos(a)*v,Math.sin(a)*v*.5-55),offset:.4,easing:'ease-in'},{transform:at(Math.cos(a)*v*1.5,90),opacity:0}],{duration:750,easing:'ease-out'}).onfinish=()=>e.remove()}};
document.addEventListener('click',e=>e.target.closest('.btn')&&burst(document.body,e.clientX||innerWidth/2,e.clientY||innerHeight/2,['#35c744','#7fca51','#fff','#ffd24d'],20));

/* ---------- the floating islands (any page with #world) ---------- */
const setDevice=(k,anim)=>{const d=$('dev');d.innerHTML=T('#54973a',...{windows:[-2.1,-.5,5,2.6],mac:[-1.6,-.7,3.9,2.4],linux:[-1.8,-1.2,4.3,3]}[k]||[-1,-.2,2.6,.9],0)+DEV[k];d.classList.remove('drop');if(anim){d.getBoundingClientRect();d.classList.add('drop');setTimeout(burst,260,$('bits'),0,95,['#8a5e3c','#77c24a','#549a35'],18,1)}};
if($('world')){
$('world').innerHTML=cloud(-300,-120,1)+cloud(90,-285,.8)+cloud(330,20,.7)
 +`<g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="square"><path class="link" d="M-10 -60Q-170 -250 -290 -215"/><path class="link" d="M20 -60Q180 -250 300 -185"/></g>`
 +mini(-300,-150,'',isle(2,3))
 +mini(305,-120,'b',isle(2,3))
 +`<g transform="translate(0 75)">${isle(6,5,1,1)}<g class="col" style="animation-delay:620ms">${tree(.6,-5)}</g><g class="col" style="animation-delay:760ms">${B(-5,.2,0,.9,.9,.9,'#b0793f')+T('#8a5a2c',-4.75,.45,.4,.4,.9)}</g><g id="dev"></g>${T("#54973a",-3,2.75,1.5,.7,0)}<g id="host">${man(-3.1,2.6,1,'#2f9e44','#4a2d1a','#2b3440')}</g></g><g id="mia">${man(0,0,.95,'#e0503f','#3a2417','#2d4a8a')}</g><g id="leo">${man(0,0,.95,'#f2b632','#c9762b','#4a3a7a')}</g><g id="bits"></g>`;
const PALS=[['mia',-303,-164,-126,96,0],['leo',302,-134,30,148,1.3]];
const place=s=>{let cheer=0;for(const [id,ax,ay,bx,by,off] of PALS){const c=(s-off+13)%13,k=c<3?0:c<4.1?ease((c-3)/1.1):c<10?1:c<11.1?1-ease((c-10)/1.1):0;
  if(c>4.1&&c<4.6)cheer=arc((c-4.1)/.5,26);
  const wave=Math.sin(s*Math.PI/(id=='mia'?7:9)*1)*6*(1-k),joy=k==1&&c<6?Math.abs(Math.sin((c-4.1)*Math.PI/.55))*16*(c<5.2):0;
  $(id).setAttribute('transform',`translate(${(ax+(bx-ax)*k).toFixed(1)} ${(ay+(by-ay)*k-arc(k,k==0||k==1?0:150)+wave-joy).toFixed(1)})`)}
 $('host').setAttribute('transform',`translate(0 ${(-cheer-poke()).toFixed(1)})`)};
let poked=-9;const poke=()=>arc((performance.now()/1000-poked)/.5,46);
$('host').style.cursor='pointer';$('host').onclick=()=>poked=performance.now()/1000;
let seen=true,raf=0;const loop=n=>{raf=0;place(n/1000);if(seen&&!still.matches&&!document.hidden)raf=requestAnimationFrame(loop)},wake=()=>{if(!raf&&seen&&!still.matches)raf=requestAnimationFrame(loop)};
const heroSeen=new IntersectionObserver(e=>{seen=e[0].isIntersecting;wake()});heroSeen.observe($('world'));
document.addEventListener('visibilitychange',wake);place(0);wake();
motionHooks.push(()=>{if(still.matches)place(0);wake()});
if($('world').dataset.device)setDevice($('world').dataset.device)}

/* ---------- pixel ground edges ---------- */
const PAL={grass:['#5fae3a','#6fbf46','#549a35'],stone:['#dde1de'],slate:['#262b30'],bed:['#121517']};
document.querySelectorAll('[data-strip]').forEach(e=>{const k=e.dataset.strip,c=document.createElement('canvas'),g=c.getContext('2d');c.width=96;c.height=7;
 const under={grass:'#4b3323'}[k];
 for(let x=0;x<96;x++){const h=k=='grass'?0:1+(rnd()*5|0);
  for(let y=h;y<7;y++){g.fillStyle=PAL[k][rnd()*PAL[k].length|0];if(under&&y>3+(rnd()*3|0)||under&&y==6)g.fillStyle=under;g.fillRect(x,y,1,1)}}
 e.style.backgroundImage=`url(${c.toDataURL()})`});

const ORE={dirt:['#5ee0e6','#f3c64a','#35c744'],stone:['#a3aca7','#c9a44a','#86b398'],slate:['#e0503f','#5ee0e6','#f3c64a'],bed:['#5ee0e6','#9a62d8']};
document.querySelectorAll('.dirt,.stone,.slate,.bed').forEach((b,k)=>{const cs=ORE[b.classList[1]],h=[8,34,61,88];b.insertAdjacentHTML('beforeend',h.map((y,i)=>`<svg class="ore" style="top:${y}%;${i%2?'left':'right'}:1.6vw;color:${cs[i%cs.length]}" viewBox="0 0 7 7" aria-hidden="true">${[[2,2,2],[4,3,1],[3,5,1],[0,4,1],[1,0,1]].map(([x,y,s],j)=>`<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="currentColor" style="animation-delay:${-(j*1.1+i*.7+k)}s"/>`).join('')}</svg>`).join(''))});

const copy=async(b,t,done)=>{const was=b.textContent;try{await navigator.clipboard.writeText(t);b.textContent='Copied'}catch{b.textContent='Select and copy it'}setTimeout(()=>b.textContent=was,1600);done?.()};
document.addEventListener('click',e=>{const c=e.target.closest('[data-copy]');if(c)copy(c,c.dataset.copy)});
$('menu').onclick=()=>$('menu').setAttribute('aria-expanded',$('nav').classList.toggle('open'));
$('nav').onclick=()=>{$('nav').classList.remove('open');$('menu').setAttribute('aria-expanded',false)};
