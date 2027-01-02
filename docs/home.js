const SRC=encodeURIComponent('https://www.mcsoa.party/altstore-source.json');
const share=['Create a server and share it','Pick Vanilla, Paper, Fabric, NeoForge, Forge or a modpack, accept the Minecraft EULA, press Start, then turn on your free address under Public IP.'];
const TMX=m=>'pkg update -y && pkg install -y curl && '+SH_(m);
const OS={
 windows:{n:'Windows',btn:'Download for Windows',url:R+'MCSOA.exe',file:'One file for Windows 10 and 11. Nothing to install.',
  steps:[['Download MCSOA.exe','A single file from GitHub. Put it anywhere you like.'],['Open it','The checklist sets up everything the server needs. MCSOA then stays in the system tray and its panel opens at localhost:3000.'],share],
  warn:['Windows shows a blue warning','The app is not signed with a paid certificate, so SmartScreen does not recognise it. Choose More info, then Run anyway. You can read the full source on GitHub first.']},
 android:{n:'Android',btn:'Download for Android',url:'/download-android',file:'For 64-bit and 32-bit phones, Android 7 or newer. No root needed.',
  fits:'<b>One file for 64-bit and 32-bit phones.</b> The app picks the right version by itself. Supports <code>arm64-v8a</code>, <code>armeabi-v7a</code> and <code>x86_64</code>.',
  steps:[['Download the app on your phone','Allow installs from your browser when Android asks.'],['Open MCSOA','Setup runs by itself. Allow notifications and battery access so the server stays awake.'],share],
  warn:['Play Protect may stop the install','The app does not come from Google Play. Tap More details, then Install anyway.'],qr:1,
  need:'Needs Android 7 or newer, 4 GB of memory and 2 GB of free space. Old 32-bit phones work too, <a href="/how-to-host-minecraft-server-on-android#old-phones">with some limits</a>. <a href="/how-to-host-minecraft-server-on-android">Read the step-by-step guide</a>.',
  more:['Want to run it in Termux instead?','<p>You do not need this if you use the app above. Termux is a free app where you type commands, and MCSOA can run inside it too.</p><p><b>1. Install Termux</b> from <a href="https://f-droid.org/en/packages/com.termux/">F-Droid</a>. Do not use the one on Google Play.</p><p><b>2. Copy one command</b>, paste it into Termux and press Enter. If it asks something, press Enter again.</p><h4>Normal phone, without root</h4><p>Not sure what root is? Then this one is for you.</p>'+cmd(TMX('termux'),'Copy the command')+'<h4>Rooted phone</h4><p>Faster, but only for a phone that already has Debian set up in a chroot. Otherwise use the command above.</p>'+cmd(TMX('termux-root'),'Copy root command')+'<p><b>3. Start it.</b> When the install ends, type <code>~/start-mcsoa.sh</code> and press Enter. Then open <code>localhost:3000/server</code> in the browser on your phone.</p>']},
 mac:{n:'Mac',btn:'Download for Mac',url:R+'MCSOA-macOS-universal.dmg',file:'Universal .dmg for Apple silicon and Intel.',
  steps:[['Download the .dmg','One file works on Apple silicon and Intel Macs.'],['Drag MCSOA to Applications','You can turn on Start at Login and Prevent Sleep so friends are not cut off.'],share],
  warn:['macOS blocks the first launch','Right-click MCSOA in Applications, choose Open and confirm. You only do this once.']},
 linux:{n:'Linux and Pi',btn:'See the install command',url:'#install',file:'One command for PC, VPS and Raspberry Pi.',
  steps:[['Run the installer','Works on Ubuntu, Debian, Fedora, Arch and Raspberry Pi OS, x64 and ARM64. Paste the command into a terminal or an SSH session.'],['Say yes to start on boot','The installer can add a system service, so the server returns after a restart.'],['Open the panel','Go to http://your-device-ip:3000/server from any browser at home. The first visit asks for a setup code. To update later, run the installer again.']],
  warn:['Where is the setup code?','On the server, in the file ~/mcsoa/data/setup-code.txt. It protects a new panel until you create your own account.'],cmd:1},
 ios:{n:'iPhone (beta)',btn:'See iPhone options',url:'#install',file:'AltStore, SideStore or TrollStore.',
  steps:[['Add MCSOA to your installer','AltStore and SideStore work on iOS 15 and newer. TrollStore works on iOS 14 to 17.0 and runs fastest.'],['Open it and wait for setup','With AltStore or SideStore, turn on JIT through StikDebug for full speed, and Background Keep-Alive.'],share],
  warn:['This is a beta','It has not been tested properly on many iPhones. Please report what breaks on GitHub. Panel updates arrive in the app without re-signing.']}};

const keys=['windows','android','mac','linux','ios'];
for(const id of['pick','os'])$(id).insertAdjacentHTML('beforeend',keys.map(k=>`<button type="button" data-k="${k}">${OS[k].n}</button>`).join(''));
const choose=(k,anim)=>{const o=OS[k];
 document.querySelectorAll('[data-k]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.k==k));
 $('get').textContent=o.btn;$('get').href=o.url;$('file').textContent=o.file;
 setDevice(k,anim);
 $('inst').innerHTML=o.steps.map(([h,p],i)=>`<li><h3>${h}</h3><p>${p}</p>${!i&&o.cmd?cmd(SH_('linux'),'Copy command'):''}</li>`).join('');
 $('side').innerHTML=(o.url[0]!='#'?`<a class="btn" href="${o.url}">${o.btn}</a>`:'')+(o.fits?`<p>${o.fits}</p>`:'')+(o.more?`<details class="termux"><summary>${o.more[0]}</summary>${o.more[1]}</details>`:'')+(k=='ios'?`<a class="btn" href="altstore://source?url=${SRC}">Add to AltStore</a><a class="btn" href="sidestore://source?url=${SRC}">Add to SideStore</a><p>Or download the <a href="${R}mcsoa-trollstore.tipa">.tipa for TrollStore</a> or the <a href="${R}mcsoa-ios.ipa">.ipa</a>. The source address is <code>mcsoa.party/altstore-source.json</code>.</p>`:'')+(o.qr?`<div class="qr"><img src="img/qr-android.svg" alt="QR code for the Android download"><p>On a computer? Scan this with your phone.</p></div>`:'')+`<div class="warn"><h3>${o.warn[0]}</h3><p>${o.warn[1]}</p></div>`+(o.need?`<p>${o.need}</p>`:'');
 if(anim)document.querySelectorAll('#inst li').forEach((l,i)=>l.animate([{transform:'translateY(-18px)'},{transform:'none'}],still.matches?0:{duration:320,delay:i*60,fill:'backwards',easing:'cubic-bezier(.3,1.5,.6,1)'}))};
document.addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(b)choose(b.dataset.k,true)});
const ua=navigator.userAgent;
choose(/Android/i.test(ua)?'android':/iPhone|iPad/i.test(ua)?'ios':/Mac/i.test(ua)?'mac':/Linux|X11/i.test(ua)?'linux':'windows');

/* ---------- film chapters ---------- */
const CHAP=[[0,'Any device'],[5.5,'Create and start'],[15.1,'Share the address'],[21,'Friends join'],[27.1,'Modpacks'],[33.1,'Live performance']],V=$('video');
$('chap').innerHTML=CHAP.map(([s,n],i)=>`<button type="button" data-c="${i}"><time>0:${String(Math.floor(s)).padStart(2,'0')}</time>${n}</button>`).join('');
$('chap').onclick=e=>{const b=e.target.closest('[data-c]');if(b){V.currentTime=CHAP[b.dataset.c][0];V.play().catch(()=>{})}};
const mark=()=>{let k=0;CHAP.forEach(([s],i)=>{if(V.currentTime>=s-.6)k=i});[...$('chap').children].forEach((b,i)=>b.setAttribute('aria-pressed',i==k))};V.ontimeupdate=mark;mark();

/* ---------- screenshots, comparison, questions ---------- */
const SH=[['dashboard','Dashboard','Start, stop and see players, memory and TPS. If the server crashes, it explains why.'],['publicip','Public address','Choose a name and share it. Works for Java and Bedrock players.'],['software','Software and modpacks','Vanilla, Paper, Fabric, NeoForge and Forge, or a modpack from Modrinth, CurseForge or a file. The right loader is set up for you.'],['content','Plugins and mods','Find, add and switch off single mods without deleting them.'],['taskmanager','Task manager','Live charts for processor, memory, disk, graphics, temperature and TPS.']];
$('tabs').innerHTML=SH.map((s,i)=>`<button type="button" data-i="${i}"><b>${s[1]}</b><span>${s[2]}</span></button>`).join('');
const TB=$('tabs'),SW=$('swipe'),[prev,next]=SW.querySelectorAll('button'),dots=SW.querySelector('div');dots.innerHTML='<i></i>'.repeat(SH.length);
let cur=-1,hold=0;const slides=()=>getComputedStyle(SW).display!='none',show=i=>{if(i==cur)return;cur=i;$('shot').src=`img/${SH[i][0]}.webp`;$('shot').alt=`MCSOA ${SH[i][1]} screen`;[...TB.children].forEach((b,j)=>b.setAttribute('aria-pressed',j==i));[...dots.children].forEach((d,j)=>d.className=j==i?'on':'');prev.disabled=!i;next.disabled=i==SH.length-1};
// On phones the cards are a swipeable row: the card in front picks the screenshot.
const go=i=>{show(i);if(slides()){hold=performance.now()+600;TB.scrollTo({left:TB.children[i].offsetLeft-TB.children[0].offsetLeft,behavior:still.matches?'auto':'smooth'})}};
TB.onclick=e=>{const b=e.target.closest('[data-i]');if(b)go(+b.dataset.i)};prev.onclick=()=>go(cur-1);next.onclick=()=>go(cur+1);
TB.addEventListener('scroll',()=>{if(!slides()||performance.now()<hold)return;const end=TB.scrollLeft+TB.clientWidth>=TB.scrollWidth-4,x=TB.scrollLeft+TB.children[0].offsetLeft;let k=0;[...TB.children].forEach((c,i)=>{if(Math.abs(c.offsetLeft-x)<Math.abs(TB.children[k].offsetLeft-x))k=i});show(end?SH.length-1:k)},{passive:true});
SH.forEach(s=>new Image().src=`img/${s[0]}.webp`);
show(0);
const lock=B(-.9,-.6,0,1.8,1.2,1.4,'#f2b632')+L('#5a4308',-.18,.45,.36,.5,.6)+B(-.6,-.15,1.4,.28,.3,.8,'#9aa4ab')+B(.32,-.15,1.4,.28,.3,.8,'#9aa4ab')+B(-.6,-.15,2.1,1.2,.3,.28,'#9aa4ab');
const FEAT=[['Java and Bedrock together','PC, phone and console players share one world.',man(-1.5,.2,.95,'#e0503f','#3a2417','#2d4a8a')+man(.2,.2,.95,'#f2b632','#c9762b','#4a3a7a')],
['The right Java version','Found and downloaded for you.',B(-.9,-.9,0,1.7,1.7,1.8,'#f4f6f5')+T('#6b4226',-.7,-.7,1.3,1.3,1.8)+B(.8,-.3,.4,.5,.4,.3,'#f4f6f5')+B(1.1,-.3,.7,.3,.4,.6,'#f4f6f5')+B(.8,-.3,1.2,.6,.4,.25,'#f4f6f5')],
['Help after a crash','Names the broken mod and turns it off in one click.',B(-1,-1,0,2,2,.7,'#e0503f')+B(-1,-1,.7,2,2,.6,'#f4f6f5')+B(-1,-1,1.3,2,2,.7,'#e0503f')],
['Backups and worlds','Save, restore, upload or download in one click.',B(-1.1,-.9,0,2.1,1.8,1,'#b0793f')+B(-1.1,-.9,1,2.1,1.8,.6,'#c98d4e')+L('#e9ecee',-.2,.75,.4,.45,.92)],
['Smoother world loading','One button tunes the server for your device.',B(-1.5,-.5,0,1,1,1,'#77c24a')+B(-.4,-.5,0,1,1,1.7,'#77c24a')+B(.7,-.5,0,1,1,2.4,'#77c24a')],
['Console, logs and files','All in the browser, with a file editor.',B(-.4,-.3,0,.9,.6,.4,'#5b666f')+B(-1.6,-.2,.4,3.2,.3,2.1,'#39424a')+L('#171c21',-1.45,.55,2.9,1.8,.11)+L('#35c744',-1.2,1.85,1.3,.17,.12)+L('#fff',-1.2,1.5,2,.17,.12)+L('#fff',-1.2,1.15,1.6,.17,.12)+L('#35c744',-1.2,.8,.5,.17,.12)],
['Players and access','Whitelist, bans, and panel accounts with roles.',lock],
['Updates itself','Your worlds and settings stay untouched.',B(-.4,-.4,0,.8,.8,1.3,'#35c744')+B(-1.2,-.4,1.3,2.4,.8,.5,'#35c744')+B(-.8,-.4,1.8,1.6,.8,.45,'#35c744')+B(-.4,-.4,2.25,.8,.8,.45,'#35c744')]];
$('feat').innerHTML=FEAT.map((f,i)=>`<li style="--i:${i}"><svg viewBox="-62 -92 124 124" aria-hidden="true"><g>${f[2]}</g></svg><h3>${f[0]}</h3><p>${f[1]}</p></li>`).join('');
const CO=['MCSOA','Phone apps','Cloud hosts'];
$('cmp').innerHTML=[['Price','Free, no ads','Ads or a paid tier','Ads or paid credits'],['Time online','As long as your device is on','Timed sessions','Stops when empty, queues to start'],['Runs on','Phone, PC, Mac, Linux, Raspberry Pi','Android phone','Their servers only'],['Your world','On your own device','On your phone','On their servers'],['Source code','Open, GPL-3.0','Closed','Closed']].map(r=>`<tr><th scope="row">${r[0]}</th>${r.slice(1).map((c,i)=>`<td data-l="${CO[i]}">${c}</td>`).join('')}</tr>`).join('');
$('qa').innerHTML=[['Is the public address really free?','Yes, with no session timer and nothing to set on your router. Everyone shares the tunnel, so the number of addresses per network and the speed of each one are limited.'],['Is it safe to install?','All the code is public, and updates are checked against a SHA-256 checksum before they are applied. Set a password before you open the panel to other devices.'],['How many players can my device handle?','A modern phone usually handles 2 to 10 friends, a PC more. It depends on mods and view distance. The task manager shows TPS: 20 is perfect.'],['Does it keep running when I close the app?','Yes, the server runs in the background. It stops only when the device turns off, and your world stays saved.'],['Will an update delete my world?','No. Updates replace the app, never your worlds, plugins, mods, settings or backups.'],['Does MCSOA collect any data?','It sends an anonymous usage ping: a random ID, the platform, the version and how many servers and players are online. No names or IP addresses are stored. You can turn it off in the Access tab.']].map(([a,b],i)=>`<details${i?'':' open'}><summary>${a}</summary><p>${b}</p></details>`).join('');

// Shown only when the relay reports more than five running apps.
fetch('/api/active-users').then(r=>r.ok?r.json():null).then(d=>{const n=Number(d?.activeUsers);if(d?.ok&&n>5){$('live').lastElementChild.textContent=`${n.toLocaleString('en')} people are running MCSOA right now`;$('live').hidden=false}}).catch(()=>{});
