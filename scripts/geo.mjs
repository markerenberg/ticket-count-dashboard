import fs from "fs"; import * as topo from "topojson-client";
const t = JSON.parse(fs.readFileSync("node_modules/world-atlas/countries-50m.json"));
const fc = topo.feature(t, t.objects.countries);
const keep = {"124":"Canada","840":"United States of America"};
const W=[-135,-48,40,62]; // lonmin lonmax latmin latmax
const r=n=>Math.round(n*100)/100;
const out=[];
for (const f of fc.features){ if(!keep[f.id]) continue;
  const polys = f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
  const kept=[];
  for (const p of polys){ const ring=p[0]; let lo=1e9,hi=-1e9,la=1e9,lb=-1e9;
    for(const [x,y] of ring){lo=Math.min(lo,x);hi=Math.max(hi,x);la=Math.min(la,y);lb=Math.max(lb,y);}
    if(hi<W[0]||lo>W[1]||lb<W[2]||la>W[3]) continue;
    kept.push(p.map(rg=>rg.map(([x,y])=>[r(x),r(y)]).filter((c,i,a)=>i===0||c[0]!==a[i-1][0]||c[1]!==a[i-1][1])));
  }
  out.push({type:"Feature",properties:{name:keep[f.id]},geometry:{type:"MultiPolygon",coordinates:kept}});
}
fs.mkdirSync("/home/claude/app/data",{recursive:true});
fs.writeFileSync("/home/claude/app/data/basemap.geojson",JSON.stringify({type:"FeatureCollection",features:out}));
console.log(fs.statSync("/home/claude/app/data/basemap.geojson").size);
