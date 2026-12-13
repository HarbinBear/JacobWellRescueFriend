import { CONFIG } from '../../core/config';
import { player } from '../../core/state';
import { logicW,logicH } from '../../render/Canvas';
import { world,depthMeters } from './Geometry';
import { bonus,GEAR,gearKeys,SITES,stat,value,gate,complete,surge,RESERVE,ORE_PRICE,SAND_PRICE } from './Expedition';
import { quoteCatch } from './FishTrade';
import { atCamp,openCamp,craftReserve,tradeFish,upgrade,sellOre,confirmSite,selectSite,depart,closeWorldPanel } from './Runtime';
import { gem } from './SurveyArt';

type Context=CanvasRenderingContext2D;
type Button={id:string;x:number;y:number;w:number;h:number;label:string;disabled?:boolean};
const ink='#183837',dim='#506962',mint='#9de6c9',amber='#ffce80',paper='#f2edda',sea='#165950';
const tabs=['workshop','equipment','sites'];
const titles=['加工台','装备铺','潜点'];
function rect(c:Context,x:number,y:number,w:number,h:number,r:number,color:string){
    c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);
    c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();c.fillStyle=color;c.fill();
}
function label(c:Context,t:string,x:number,y:number,size:number,color=ink,bold=false,align:CanvasTextAlign='left'){
    c.font=(bold?'600 ':'')+size+'px -apple-system, "PingFang SC", sans-serif';
    c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';c.fillText(t,x,y);
}
function line(c:Context,x:number,y:number,x2:number,y2:number,color:string){
    c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke();
}
function emblem(c:Context,kind:string,x:number,y:number){
    c.save();c.translate(x,y);c.lineCap='round';c.lineWidth=1.6;c.strokeStyle=sea;
    const ring=(r:number)=>{c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.stroke();};
    if(kind==='probe'){
        ring(11);ring(6);line(c,0,0,9,-8,'#c57437');
        rect(c,-2,-2,4,4,2,sea);
    }else if(kind==='bag'){
        rect(c,-10,-9,20,20,4,'#d1aa63');c.stroke();
        rect(c,-6,1,12,7,1,paper);c.stroke();line(c,-4,-12,4,-12,sea);
        line(c,-7,-5,7,-5,sea);
    }else if(kind==='fish'){
        c.beginPath();c.moveTo(-12,0);c.quadraticCurveTo(-6,-12,6,-2);c.lineTo(12,-6);c.lineTo(12,6);
        c.lineTo(6,2);c.quadraticCurveTo(-6,12,-12,0);c.fillStyle='#88bcb1';c.fill();c.stroke();
        rect(c,-7,-2,3,3,1,sea);
    }else if(kind==='ore'){
        c.save();c.translate(-4,-2);gem(c,false);c.restore();c.translate(5,4);c.scale(.72,.72);gem(c,true);
    }else{
        c.rotate(.28);rect(c,-6,-10,12,22,5,kind==='tank'?'#8abeb3':'#ecac56');c.stroke();
        line(c,0,-13,0,-10,sea);line(c,-3,-14,3,-14,sea);
        line(c,-5,-3,5,-3,sea);line(c,-5,6,5,6,sea);line(c,-3,0,-3,3,paper);
    }
    c.restore();
}
function box(){
    const side=Math.max(12,CONFIG.uiSafeLeft||0,CONFIG.uiSafeRight||0);
    const top=CONFIG.uiSafeTop||8,bottom=CONFIG.uiSafeBottom||12;
    const w=Math.min(470,logicW-2*side),h=Math.min(logicH-top-bottom,logicW>logicH?336:430);
    const x=(logicW-w)/2,y=top+(logicH-top-bottom-h)/2;
    const head=h<310?40:49,bar=h<310?34:39,foot=h<310?40:50;
    const start=y+head+bar;
    return {x,y,w,h,head,bar,start,end:y+h-foot};
}
export function campButtons():Button[]{
    const w=world()!,p=w.expedition!,b=box(),buttons:Button[]=[];
    const add=(id:string,label:string,x:number,y:number,width:number,h:number,disabled=false)=>
        buttons.push({id,label,x,y,w:width,h,disabled});
    const right=b.x+b.w,panel=w.panel,compact=b.w<340;
    if(panel==='travel'){
        const width=(b.w-46)/2;
        add('sites','返回',b.x+18,b.end-26,width,42);
        add('travel-ok','确认换洞',right-width-18,b.end-26,width,42);
        return buttons;
    }
    add('camp-close','×',right-43,b.y,43,b.head);
    tabs.forEach((s,i)=>add(s,titles[i],b.x+i*b.w/3,b.y+b.head,b.w/3,b.bar));
    const n=panel==='sites'?SITES.length:3,row=(b.end-b.start)/n;
    for(let i=0;i<n;i++){
        const y=b.start+row*i;
        if(panel==='sites'){
            add('site-'+i,gate(p,i)||(i===p.site?'下潜':complete(p,i)?'重访':'前往'),b.x+6,y,b.w-12,row,!!gate(p,i));
        }else{
            const width=compact?87:106,height=Math.min(40,row-6),bx=right-width-14,by=y+(row-height)/2;
            if(panel==='equipment'){
                const k=gearKeys[i],price=GEAR[k].cost[p.gear[k]];
                add('gear-'+k,price===undefined?'已满级':price>p.coins?'差 '+(price-p.coins)+' 金':'升级  '+price+' 金',bx,by,width,height,!price||price>p.coins);
            }else if(i===0)add('sell','卖出  '+value(p)+' 金',bx,by,width,height,!value(p));
            else if(i===1)add('craft',p.reserve===2?'已备满':'制作  2 荧石',bx,by,width,height,p.reserve>=2||p.ore<2);
            else {
                const fish=quoteCatch();
                add(fish?'fish-'+fish.id:'no-fish',fish?'交鱼  '+fish.price+' 金':'等待牵回',bx,by,width,height,!fish);
            }
        }
    }
    return buttons;
}
export function handleCampButton(id:string){
    if(id==='camp-close')closeWorldPanel();
    if(id==='depart')depart();
    if(tabs.includes(id))openCamp(id);
    if(id==='travel-ok')confirmSite();
    if(id.indexOf('site-')===0)selectSite(Number(id.slice(5)));
    if(id==='sell')sellOre();
    if(id==='craft')craftReserve();
    if(id.indexOf('fish-')===0)tradeFish(id.slice(5));
    for(const k of gearKeys)if(id==='gear-'+k)upgrade(k);
}
export function drawCampPanel(c:Context,pressed:(id:string)=>boolean){
    const w=world()!,p=w.expedition!,panel=w.panel,b=box(),{x,y,h,head,start,end}=b,right=x+b.w;
    const small=b.w<355,mid=x+b.w/2,compact=h<310;
    c.save();c.fillStyle='rgba(4,17,22,.64)';c.fillRect(0,0,logicW,logicH);
    rect(c,x,y,b.w,h,15,paper);c.save();c.clip();
    c.fillStyle='#102f31';c.fillRect(x,y,b.w,head);
    const total=complete(p,SITES.length-1);
    label(c,panel==='travel'?'变更潜点':('0'+(p.site+1)+'   '+SITES[p.site].name),x+16,y+head/2,16,paper,true);
    label(c,p.coins+' 金',right-49,y+head/2,14,amber,true,'right');
    c.restore();
    const buttons=campButtons();
    if(panel==='travel'){
        const site=SITES[w.selectedSite!];
        label(c,site.name,mid,y+head+41,23,ink,true,'center');
        label(c,site.rule,mid,y+head+74,small?11:13,sea,true,'center');
        label(c,'保留金币、装备、仓库和岩芯记录。',mid,y+head+109,12,dim,false,'center');
        label(c,'当前洞穴的鱼、绳网和探索轨迹会重置。',mid,y+head+130,12,dim,false,'center');
    }else{
        const row=(end-start)/(panel==='sites'?SITES.length:3);
        for(let i=0;i<(panel==='sites'?SITES.length:3);i++){
            const cy=start+row*(i+.5);
            if(i)line(c,x+15,cy-row/2,right-15,cy-row/2,'#ced0ba');
            if(panel==='sites'){
                const site=SITES[i],locked=!!gate(p,i),current=p.site===i;
                if(current||pressed('site-'+i))rect(c,x+5,cy-row/2+1,b.w-10,row-2,6,'#d9e4cf');
                if(i)line(c,x+22,cy-row+10,x+22,cy-10,'#a7b39e');
                rect(c,x+12,cy-10,20,20,10,complete(p,i)?sea:locked?'#d9dac9':'#e6b56e');
                label(c,String(i+1),x+22,cy+1,11,complete(p,i)?paper:ink,true,'center');
                const brief=site.depths[site.depths.length-1]+' m   '+(complete(p,i)?'已完成   复测 '+p.returns[i]+' 次':'岩芯 '+p.cores[i]+'/'+site.depths.length+'   +'+site.reward+' 金');
                label(c,site.name,x+43,cy-8,13,locked?dim:ink,true);
                label(c,brief,x+43,cy+8,10.5,dim);
                const btn=buttons.find(q=>q.id==='site-'+i)!;
                label(c,btn.label+(locked?'':'  ›'),right-15,cy,locked?11:14,locked?dim:sea,true,'right');
                continue;
            }
            const k=gearKeys[i],item=GEAR[k],lvl=p.gear[k];
            let title='',desc='';
            if(panel==='equipment'){
                title=item.name+'   '+lvl+' 级';
                desc=item.effect+'  '+stat(p,k)+(lvl<3?'  →  '+item.value[lvl+1]:'  ·  已完成');
            }else if(i===0){
                title='荧石 '+p.ore+'  ·  金砂 '+p.sand;
                desc='单价 '+ORE_PRICE+' 金 / '+SAND_PRICE+' 金';
            }else if(i===1){
                title='备用气   '+p.reserve+' / 2';desc='余量 20% 时自动补 '+RESERVE;
            }else{
                const fish=quoteCatch();
                title=fish?fish.name+'  ·  已靠岸':'鱼档   已交 '+p.fishSold+' 条';
                desc=fish?'交货后解除牵引':'用腰绳牵回浅滩，勿快返';
            }
            const left=x+(small?44:56);
            emblem(c,panel==='equipment'?k:['ore','gas','fish'][i],x+(small?22:29),cy);
            label(c,title,left,cy-9,small?12:14,ink,true);
            label(c,desc,left,cy+10,small?10:11,dim);
        }
        c.save();rect(c,x,y,b.w,h,15,'rgba(0,0,0,0)');c.clip();
        c.fillStyle='#dce2cc';c.fillRect(x,end,b.w,h-(end-y));c.restore();
        const next=p.site+1;
        let hint=SITES[p.site].rule;
        if(complete(p)&&next<SITES.length)hint=gate(p,next)?gate(p,next)+'，解锁'+SITES[next].name:'已解锁'+SITES[next].name+' · 去「潜点」换洞';
        if(total)hint='全域调查完成 · 重访可接复测委托';
        if(panel==='sites'&&complete(p))hint='复测 · 带蓝色样本游回岸上，另得 '+bonus(p.site)+' 金';
        const report=w.saveOK?w.report:'保存失败 · 请检查存储空间后重试';
        if(report)label(c,report,mid,end+(compact?11:14),small?11:12,w.saveOK?sea:'#a44828',true,'center');
        label(c,hint,mid,report?y+h-(compact?11:14):(end+y+h)/2,small?10.5:12,dim,false,'center');
    }
    for(const q of buttons){
        const cx=q.x+q.w/2,cy=q.y+q.h/2;
        if(q.id==='camp-close'){label(c,'×',cx,cy,22,paper,false,'center');continue;}
        if(q.id.indexOf('site-')===0)continue;
        if(tabs.includes(q.id)&&panel!=='travel'){
            const active=panel===q.id;
            c.fillStyle=active?'#e6d8b3':'#d6dac8';c.fillRect(q.x,q.y,q.w,q.h);
            if(active){c.fillStyle='#be7533';c.fillRect(q.x,q.y+q.h-3,q.w,3);}
            label(c,q.label,cx,cy,13,active?ink:dim,true,'center');continue;
        }
        const muted=q.disabled||q.id==='sites';
        rect(c,q.x,q.y,q.w,q.h,7,muted?'#d7d9c8':pressed(q.id)?'#0a3535':sea);
        label(c,q.label,cx,cy,small?11:12,muted?dim:paper,true,'center');
    }
    c.restore();
}
// 微信胶囊不一定包含在系统刘海安全区内。按屏幕方向缓存，绘制和点击使用相同边界。
let viewport='',capsuleBottom=0;
export function surveyTop(){
    const key=logicW+'x'+logicH;
    if(key!==viewport){
        viewport=key;capsuleBottom=0;
        try {
            const r=typeof wx!=='undefined'&&(wx as any).getMenuButtonBoundingClientRect?.();
            if(r&&r.bottom>0&&r.bottom<logicH*.3) capsuleBottom=r.bottom+6;
        }catch(_){ /* 旧版微信仅用系统安全区 */ }
    }
    return Math.max(CONFIG.uiSafeTop||8,capsuleBottom);
}
export function expeditionButtons():Button[]{
    if(!atCamp())return [];
    const top=surveyTop(),right=logicW-(CONFIG.uiSafeRight||6)-5;
    return [{id:'workshop',label:'营地',x:right-135,y:top,w:72,h:43},{id:'depart',label:'下潜',x:right-61,y:top,w:61,h:43}];
}
export function surveyBounds(){
    const right=logicW-(CONFIG.uiSafeRight||6)-5;
    const compact=logicW>logicH&&logicW<605;
    const width=compact?135:179,y=surveyTop()+(atCamp()?47:0);
    return {left:right-width,right,top:0,bottom:y+46,width,y,compact};
}
export function drawSurveyHUD(c:Context,pressed:(id:string)=>boolean){
    const w=world()!,p=w.expedition;if(!p)return;
    const site=SITES[p.site],idx=p.cores[p.site]+p.tubes,depth=depthMeters(player.y),camp=atCamp();
    const {left:x,right,width,y,compact}=surveyBounds();
    const fish=camp?quoteCatch():null;
    const tide=surge(p,depth,w.elapsed);
    c.save();
    for(const b of expeditionButtons()){
        const start=b.id==='depart';
        rect(c,b.x,b.y,b.w,b.h,9,pressed(b.id)?sea:start?'#f3c377':'#133738');
        label(c,start?'下潜 ↓':fish?'交鱼 ›':'营地 ›',b.x+b.w/2,b.y+22,14,start?ink:paper,true,'center');
    }
    rect(c,x,y,width,46,8,tide?'rgba(99,37,29,.95)':'rgba(9,34,38,.88)');
    const target=p.sample?'游回岸':complete(p)?(camp?'已完成':'复测 '+site.depths[site.depths.length-1]+' m'):idx===site.depths.length?'回岸交付':(compact?'':'岩芯 ')+site.depths[idx]+' m';
    label(c,(compact?'':'0'+(p.site+1)+'  ')+site.name,x+9,y+14,compact?10:12,paper,true);
    label(c,target,right-9,y+14,compact?10:11,amber,true,'right');
    if(camp){
        label(c,fish?fish.name+'  +'+fish.price+' 金':p.coins+' 金    '+(compact?'':'岩芯 ')+p.cores[p.site]+'/'+site.depths.length,x+9,y+33,11,mint);
        label(c,'气 '+Math.ceil(player.o2),right-9,y+33,10.5,mint,false,'right');
    }else{
        const pressure=tide?'涌潮 · 停游':p.site===3&&depth>=10?'涌潮 '+Math.ceil(9-w.elapsed%12)+'s':p.site===2&&depth>10?'冷泉':p.reserve?'备用 '+p.reserve:p.tubes?'岩芯 '+p.tubes:'';
        label(c,(compact?'矿 ':'矿袋 ')+p.cargo.length+'/'+stat(p,'bag')+'   气 '+Math.ceil(player.o2),x+9,y+33,compact?10:11,player.o2<=player.o2Max*.25?'#ffa87a':mint);
        label(c,pressure,right-8,y+33,compact?9:11,tide?paper:amber,true,'right');
    }
    if(!w.saveOK)label(c,'存档写入失败',right,logicH-12,11,'#f99471',true,'right');
    c.restore();
}
