// What browsers from about Chrome 42 on lack and the site's scripts use. Written in ES5.
(function(){
var E=Element.prototype,N=window.NodeList&&NodeList.prototype;
if(N&&!N.forEach)N.forEach=Array.prototype.forEach;
if(!String.prototype.padStart)String.prototype.padStart=function(n,c){var s=String(this);while(s.length<n)s=c+s;return s};
if(!E.append)E.append=function(n){this.appendChild(n)};
if(!E.closest)E.closest=function(q){var e=this;while(e&&e.nodeType==1){if((e.matches||e.webkitMatchesSelector).call(e,q))return e;e=e.parentNode}return null};
if(!E.scrollTo)E.scrollTo=function(o){this.scrollLeft=o.left};
if(!('dataset' in SVGElement.prototype))Object.defineProperty(SVGElement.prototype,'dataset',{get:function(){return{device:this.getAttribute('data-device')}}});
var V=HTMLMediaElement.prototype,play=V.play;V.play=function(){return play.call(this)||Promise.resolve()};
if(!navigator.clipboard){try{Object.defineProperty(navigator,'clipboard',{value:{writeText:function(t){return new Promise(function(ok,no){
 var a=document.createElement('textarea'),y=window.pageYOffset,done=false;a.value=t;a.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(a);a.select();
 try{done=document.execCommand('copy')}catch(e){}document.body.removeChild(a);window.scrollTo(0,y);done?ok():no(new Error('copy'))})}}})}catch(e){}}
// Only what the site needs: one observer, a vertical percentage margin and isIntersecting.
if(!window.IntersectionObserver||!('isIntersecting' in IntersectionObserverEntry.prototype))window.IntersectionObserver=function(cb,o){
 var list=[],m=(o&&o.rootMargin||'0 0 0').split(' '),top=-parseFloat(m[0])/100,bottom=1+parseFloat(m[2])/100,wait=0;
 var check=function(){wait=0;var h=window.innerHeight,out=[];list.forEach(function(t){var r=t.e.getBoundingClientRect(),s=r.bottom>h*top&&r.top<h*bottom;if(s!==t.s){t.s=s;out.push({target:t.e,isIntersecting:s})}});if(out.length)cb(out)};
 var later=function(){if(!wait)wait=setTimeout(check,120)};
 window.addEventListener('scroll',later);window.addEventListener('resize',later);
 this.observe=function(e){list.push({e:e});later()}};
})();
