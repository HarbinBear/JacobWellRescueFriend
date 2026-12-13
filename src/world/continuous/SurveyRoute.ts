import { player, state } from '../../core/state';
import { ShoreWorld,circleCollision } from './Geometry';
import { closestWorldSurface,worldSegmentClear } from './Routes';
import { SITES,cargoCount,complete,isSand,stat,spareOre } from './Expedition';

interface Point {x:number;y:number}
export interface Deposit extends Point {kind:'ore'|'sand'|'core';id:number;step:number}
export interface Survey {path:Point[];deposits:Deposit[];cores:Deposit[]}
const surveys=new WeakMap<ShoreWorld,Survey>();
const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.y-a.y);

// 从井口按真实角色碰撞做连通搜索，不假定迷宫的空格中心一定能穿过三维岩壁。
// 只在首次靠近水面时计算，固定步长、邻接次序和起点保证同一张图续档结果一致。
function trace(w:ShoreWorld,depth:number,step:number):Point[] {
    const ts=state.mazeRescue!.mazeTileSize,goal=w.surfaceY+depth*ts;
    const start={x:w.originX,y:w.surfaceY+360};
    const queue=[start],parent=[-1],visited=new Set<number>();
    const dirs=[[0,1],[1,0],[-1,0],[0,-1]];
    let last=0;
    for(let i=0;i<queue.length&&i<35000;i++){
        const from=queue[i];
        if(from.y>queue[last].y)last=i;
        if(from.y>=goal)break;
        for(const [dx,dy] of dirs){
            const x=from.x+dx*step,y=from.y+dy*step,key=y*65536+x;
            if(y<start.y||visited.has(key))continue;
            if(circleCollision(x,y,23)){visited.add(key);continue;}
            if(!worldSegmentClear(from,{x,y},24))continue;
            visited.add(key);parent.push(i);queue.push({x,y});
        }
    }
    const points:Point[]=[];
    for(let i=last;i>=0;i=parent[i])points.push(queue[i]);
    return [{x:w.originX-155,y:w.surfaceY+83},{x:w.originX-48,y:w.surfaceY+156},
        {x:w.originX,y:w.surfaceY+240},...points.reverse()];
}
export function survey(w:ShoreWorld):Survey {
    const cached=surveys.get(w);if(cached)return cached;
    const site=w.expedition!.site,depths=SITES[site].depths,depth=depths[depths.length-1];
    let path=trace(w,depth,60);
    const ts=state.mazeRescue!.mazeTileSize;
    if(path[path.length-1].y<w.surfaceY+depth*ts)path=trace(w,depth,30);
    const cores=depths.map((d,id):Deposit=>{
        const i=path.findIndex(q=>q.y>=w.surfaceY+ts*d);
        // 兼容旧版种子中意外封死的通道，永远只在可达的一侧落点。
        const step=i<0?Math.round((path.length-1)*d/depth):i;
        return {...path[step],step,id,kind:'core'};
    });
    const deposits:Deposit[]=[],n=cargoCount(site);
    for(let id=0;id<n;id++){
        const step=id<3?id+1:Math.round(4+(path.length-6)*(id-3)/(n-3));
        const source=path[step],side=id%2?-1:1;
        const offsets=id===0?[24,0]:[side*40,-side*40,side*25,0];
        const dx=offsets.find(x=>worldSegmentClear(source,{x:source.x+x,y:source.y},12)&&!circleCollision(source.x+x,source.y,14))||0;
        deposits.push({x:source.x+dx,y:source.y,step,id,kind:isSand(id)?'sand':'ore'});
    }
    const route={path,cores,deposits};surveys.set(w,route);return route;
}
export function collectable(w:ShoreWorld,d:Deposit){
    const p=w.expedition!;
    if(d.kind==='core'){
        if(d!==surveyTarget(w))return false;
    }else{
        if(p.cargo.includes(d.id))return false;
        if(p.cargo.length>=stat(p,'bag')&&(d.kind!=='sand'||!spareOre(p)))return false;
    }
    return distance(d,player)<=stat(p,'probe')&&worldSegmentClear(player,d,1);
}
export function nextCore(w:ShoreWorld){
    const p=w.expedition!;return survey(w).cores[p.cores[p.site]+p.tubes];
}
export function surveyTarget(w:ShoreWorld) {
    const p=w.expedition!;
    if(!complete(p))return nextCore(w);
    const cores=survey(w).cores;
    return p.sample?undefined:cores[cores.length-1];
}
// 指向可见的下一段而非穿墙直指终点。偏离路线时从最近的可见路段重新接入。
export function guidePoint(w:ShoreWorld,d:Deposit,back=false){
    const path=survey(w).path;
    let nearest=0,best=Infinity;
    for(let i=back?path.length-1:d.step;i>=0;i--){
        const dist=distance(player,path[i]);
        if(dist<best&&dist<400&&worldSegmentClear(player,path[i],10)){best=dist;nearest=i;}
    }
    const bank={x:w.originX-390,y:w.surfaceY-16};
    const goal=back?bank:d;
    let point=Number.isFinite(best)?path[nearest]:goal;
    if(back&&nearest===0&&player.y<w.surfaceY+190&&player.x<w.originX-50)return bank;
    const direction=back?-1:1;
    const end=back?Math.max(0,nearest-5):Math.min(nearest+5,d.step);
    if(Number.isFinite(best))for(let i=end;i!==nearest;i-=direction){
        if(worldSegmentClear(player,path[i],22)){point=path[i];break;}
    }
    const wall=closestWorldSurface(player.x,player.y,48);
    if(wall.dist>=48)return point;
    const pull=(48-wall.dist)/24*Math.max(60,distance(player,point));
    return {x:point.x+wall.nx*pull,y:point.y+wall.ny*pull};
}
