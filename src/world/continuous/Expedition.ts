// 连续世界独立的调查记录。洞穴种子只决定本轮的地点，已交付的岩芯按关卡编号登记。
export const SITES = [
    { name:'林泉井口', seed:26110941, depths:[6], reward:40, rule:'沿光点下潜，靠近金色岩芯即可收集' },
    { name:'回声长廊', seed:7391, depths:[7,14], reward:80, rule:'两处岩芯可分趟带回，沿途金砂更值钱' },
    { name:'冷泉断层', seed:20261213, depths:[12,23], reward:140, rule:'水深超过 10 米，冷泉加快耗气' },
    { name:'黑潮深井', seed:136709, depths:[13,29,48], reward:240, rule:'深处每 12 秒涌潮，红灯时停游可省气' },
];
export const GEAR = {
    tank: { name:'气瓶', effect:'容量', value:[120,180,260,360], cost:[40,110,220] },
    bag: { name:'矿袋', effect:'格数', value:[3,5,8,12], cost:[35,90,165] },
    probe: { name:'采集器', effect:'半径', value:[62,84,108,136], cost:[30,75,150] },
};
export type Gear = keyof typeof GEAR;
export const gearKeys = Object.keys(GEAR) as Gear[];
export const RESERVE = 60;
export const ORE_PRICE = 12, SAND_PRICE = 32;
export interface Expedition {
    site: number;
    coins: number;
    gear: Record<Gear,number>;
    ore: number;
    sand: number;
    reserve: number;
    cores: number[];
    // 正在运送的货物用索引标识，续档不重复生成。岩芯使用独立的密封筒。
    cargo: number[];
    tubes: number;
    sample: boolean;
    returns: number[];
    trips: number;
    fishSold: number;
}
export function freshExpedition(): Expedition {
    return {site:0,coins:0,gear:{tank:0,bag:0,probe:0},ore:0,sand:0,reserve:0,
        cores:SITES.map(()=>0),cargo:[],tubes:0,sample:false,returns:SITES.map(()=>0),trips:0,fishSold:0};
}
export function stat(p:Expedition,k:Gear){return GEAR[k].value[p.gear[k]];}
export function complete(p:Expedition,i=p.site){return p.cores[i]===SITES[i].depths.length;}
export function gate(p:Expedition,i:number):string {
    if(i>0&&!complete(p,i-1))return '完成上一站';
    if(i>=1&&p.gear.tank<1)return '气瓶升到 1 级';
    if(i>=2&&p.gear.bag<1)return '矿袋升到 1 级';
    if(i>=3&&p.gear.tank<2)return '气瓶升到 2 级';
    return '';
}
export function value(p:Expedition){return p.ore*ORE_PRICE+p.sand*SAND_PRICE;}
export function cargoCount(site:number){return SITES[site].depths.slice(-1)[0]+1;}
export function isSand(id:number){return id>=4&&id%3!==0;}
export function spareOre(p:Expedition){return p.cargo.filter(id=>!isSand(id)).length>2;}
export function bonus(site:number){return SITES[site].reward/2;}
export function validExpedition(p:Expedition):boolean {
    const count=(v:number,max=1e9)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
    return !!p&&count(p.site,SITES.length-1)&&count(p.coins)&&count(p.ore)&&count(p.sand)&&count(p.trips)&&count(p.fishSold)
        &&count(p.reserve,2)&&!!p.gear&&gearKeys.every(k=>count(p.gear[k],GEAR[k].cost.length))
        &&Array.isArray(p.cores)&&p.cores.length===SITES.length&&SITES.every((s,i)=>count(p.cores[i],s.depths.length)
            &&(!p.cores[i]||!gate(p,i)))&&!gate(p,p.site)&&count(p.tubes,SITES[p.site].depths.length-p.cores[p.site])
        &&typeof p.sample==='boolean'&&(!p.sample||complete(p))
        &&Array.isArray(p.returns)&&p.returns.length===SITES.length&&SITES.every((_,i)=>count(p.returns[i],p.trips)&&(!p.returns[i]||complete(p,i)))
        &&Array.isArray(p.cargo)&&p.cargo.length<=stat(p,'bag')&&new Set(p.cargo).size===p.cargo.length
        &&p.cargo.every(id=>count(id,cargoCount(p.site)-1));
}
export function landCargo(p:Expedition,lost:boolean,quick:boolean) {
    const ore=p.cargo.filter(id=>!isSand(id)).length,sand=p.cargo.length-ore,tubes=p.tubes;
    const returned=!lost&&!quick&&p.sample;
    if(returned)p.returns[p.site]++;
    p.sample=false;p.trips++;
    p.cargo=[];p.tubes=0;
    if(lost)return {ore,sand,tubes,reward:0};
    p.ore+=ore;p.sand+=sand;p.cores[p.site]+=tubes;
    const reward=returned?bonus(p.site):tubes>0&&complete(p)?SITES[p.site].reward:0;
    p.coins+=reward;
    return {ore,sand,tubes,reward};
}
export function surge(p:Expedition,depth:number,time:number){
    return p.site===3&&depth>=10&&time%12>=9;
}
// 每秒的环境耗气，独立于原有的呼吸、气囊和碰撞消耗。
export function drain(p:Expedition,depth:number,time:number,moving:boolean){
    const base=[.75,1.25,1.5,2][p.site]+Math.min(2,depth*.065);
    if(p.site===2&&depth>10)return base+2.3;
    return base+(moving&&surge(p,depth,time)?9:0);
}
