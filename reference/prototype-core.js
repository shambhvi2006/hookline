const W=360,H=560,END=5600,G=1500,RANGE=235,MAXV=1150,DT=1/120;
const rng=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const hashS=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};
function genCourse(seed){const R=rng(seed),hooks=[{bx:170,x:170,y:130,A:0,w:0,ph:0}],spikes=[];let x=170;
 while(x<END-260){const d=x/END,gap=150+d*105+R()*45;x+=gap;const y=95+R()*(55+d*105);const mv=d>.55&&R()<.35;
  hooks.push({bx:x,x,y,A:mv?26+R()*22:0,w:1+R()*1.1,ph:R()*6});
  if(d>.22&&R()<.45+d*.35){const sx=x-gap*(.35+R()*.3)-14;if(d>.45&&R()<.4)spikes.push({x:sx,y:0,w:28,h:40+R()*(30+d*50)});else{const hg=110+R()*(90+d*150);spikes.push({x:sx,y:H-hg,w:28,h:hg})}}}
 return{hooks,spikes,seed}}
function hookPos(h,t){h.x=h.bx+(h.A?h.A*Math.sin(t*h.w+h.ph):0);return h}
function newPlayer(){return{x:60,y:150,vx:270,vy:0,att:null,L:0,t:0,dead:false,won:false,maxX:60}}
function target(c,p){let best=null,bd=1e9;for(const h of c.hooks){if(h.x<p.x-25||h.x>p.x+RANGE)continue;const d=Math.hypot(h.x-p.x,h.y-p.y);if(d<RANGE&&h.y<p.y+40){const score=d-(h.x>p.x+20?60:0);if(score<bd){bd=score;best=h}}}return best}
function step(c,p,hold){p.t+=DT;for(const h of c.hooks)if(h.A)hookPos(h,p.t);
 if(hold&&!p.att){const h=target(c,p);if(h){p.att=h;p.L=Math.hypot(p.x-h.x,p.y-h.y)}}
 if(!hold&&p.att)p.att=null;
 p.vy+=G*DT;const sp=Math.hypot(p.vx,p.vy);if(sp>MAXV){p.vx*=MAXV/sp;p.vy*=MAXV/sp}
 p.x+=p.vx*DT;p.y+=p.vy*DT;
 if(p.att){const h=p.att;p.L=Math.max(70,p.L-55*DT);const dx=p.x-h.x,dy=p.y-h.y,d=Math.hypot(dx,dy);if(d>p.L){const nx=dx/d,ny=dy/d;p.x=h.x+nx*p.L;p.y=h.y+ny*p.L;const vr=p.vx*nx+p.vy*ny;if(vr>0){p.vx-=vr*nx;p.vy-=vr*ny}}}
 p.vx*=1-.04*DT;
 if(p.x>p.maxX)p.maxX=p.x;
 if(p.y>H+30)p.dead='fell';
 for(const s of c.spikes){const cx=clampN(p.x,s.x,s.x+s.w),cy=clampN(p.y,s.y,s.y+s.h);if(Math.hypot(p.x-cx,p.y-cy)<9){p.dead='spiked';break}}
 if(p.x>=END)p.won=true}
function clampN(v,a,b){return v<a?a:v>b?b:v}
function botHold(c,p){if(!p.att){const h=target(c,p);return!!(h&&h.x>p.x+30&&(p.vy>60||p.y>h.y+150))}const h=p.att;const ang=Math.atan2(p.x-h.x,p.y-h.y);if(ang>0.75&&p.vy<0)return false;if(p.vy<-380&&p.x>h.x)return false;return true}
function runBot(c,rec){const p=newPlayer(),path=[];for(let i=0;i<120*60;i++){step(c,p,botHold(c,p));if(rec&&i%4===0)path.push([p.x,p.y]);if(p.dead||p.won)break}for(const h of c.hooks)hookPos(h,0);return{won:p.won,t:p.t,maxX:p.maxX,path,dead:p.dead}}
function dailyCourse(day){for(let k=0;k<60;k++){const c=genCourse(hashS(day+'#'+k));const r=runBot(c,true);if(r.won){c.ghost=r;c.tries=k+1;return c}}return null}
if(typeof module!=='undefined')module.exports={genCourse,runBot,dailyCourse,END};
