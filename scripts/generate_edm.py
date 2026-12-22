import random, os
from datetime import date, timedelta
import pandas as pd

random.seed(4242)
OUT = "/home/claude/out_edm"
os.makedirs(OUT, exist_ok=True)

# ---------------- Venues: (id, name, market, city, province, type, capacity, lat, lon) ----------------
# Real Canadian venues with a history of hosting EDM / DJ events. Capacities are approximate sample values.
venues = [
 ("V01","REBEL","Toronto","Toronto","ON","Nightclub / Concert Hall",5000,43.6425,-79.3540),
 ("V02","History","Toronto","Toronto","ON","Concert Hall",2500,43.6783,-79.3126),
 ("V03","Danforth Music Hall","Toronto","Toronto","ON","Theatre",1400,43.6770,-79.3513),
 ("V04","Echo Beach","Toronto","Toronto","ON","Outdoor Amphitheatre",5000,43.6286,-79.4157),
 ("V05","Coca-Cola Coliseum","Toronto","Toronto","ON","Arena",7500,43.6354,-79.4177),
 ("V06","Phoenix Concert Theatre","Toronto","Toronto","ON","Concert Hall",1300,43.6663,-79.3704),
 ("V07","New City Gas","Montreal","Montreal","QC","Nightclub / Concert Hall",2500,45.4812,-73.5604),
 ("V08","MTELUS","Montreal","Montreal","QC","Concert Hall",2300,45.5088,-73.5602),
 ("V09","Parc Jean-Drapeau","Montreal","Montreal","QC","Festival Grounds",30000,45.5122,-73.5340),
 ("V10","Pacific Coliseum","Vancouver","Vancouver","BC","Arena",15000,49.2827,-123.0426),
 ("V11","Commodore Ballroom","Vancouver","Vancouver","BC","Ballroom",990,49.2806,-123.1210),
 ("V12","Fortune Sound Club","Vancouver","Vancouver","BC","Nightclub",600,49.2800,-123.1005),
 ("V13","Vogue Theatre","Vancouver","Vancouver","BC","Theatre",1150,49.2807,-123.1215),
 ("V14","Palace Theatre","Calgary","Calgary","AB","Theatre / Nightclub",1000,51.0452,-114.0654),
 ("V15","Hifi Club","Calgary","Calgary","AB","Nightclub",1000,51.0440,-114.0705),
 ("V16","Edmonton EXPO Centre","Edmonton","Edmonton","AB","Exhibition Hall",6000,53.5792,-113.4510),
 ("V17","Burton Cummings Theatre","Winnipeg","Winnipeg","MB","Theatre",1600,49.8951,-97.1385),
 ("V18","Bronson Centre","Ottawa","Ottawa","ON","Theatre / Event Hall",900,45.4086,-75.6902),
 ("V19","Marquee Ballroom","Halifax","Halifax","NS","Ballroom",900,44.6560,-63.5830),
 ("V20","Imperial Bell","Quebec City","Quebec City","QC","Theatre",1800,46.8120,-71.2190),
]
V = {v[0]: v for v in venues}

# venue booking profile: subgenre-family weights (drives which genres each venue books most)
H,T,TR,B,BR,HD = "House","Techno","Trance","Bass","Big Room","Hard Dance"
profile = {
 "V01":{H:3.0,TR:2.0,BR:2.5,T:1.2,B:1.0,HD:1.0},
 "V02":{H:2.5,T:1.5,B:1.5,TR:1.0,BR:0.5,HD:0.4},
 "V03":{H:1.5,T:1.5,B:2.0,TR:0.8,BR:0.3,HD:0.3},
 "V04":{H:3.0,T:2.0,TR:1.0,B:0.6,BR:0.5,HD:0.2},
 "V05":{BR:3.0,B:3.0,H:1.5,TR:1.5,HD:1.5,T:0.5},
 "V06":{B:3.0,H:1.2,T:1.0,TR:0.6,BR:0.4,HD:1.0},
 "V07":{T:3.0,H:2.5,TR:1.5,B:0.8,BR:0.4,HD:0.4},
 "V08":{H:2.0,B:2.0,T:2.0,TR:1.2,BR:0.8,HD:0.5},
 "V09":{H:2.0,T:2.0,TR:2.0,B:2.0,BR:3.0,HD:2.0},
 "V10":{BR:3.0,B:3.0,TR:2.0,H:1.2,HD:1.5,T:0.5},
 "V11":{B:3.5,H:1.2,T:1.0,TR:0.5,BR:0.2,HD:0.5},
 "V12":{T:3.5,H:3.0,B:0.6,TR:0.5,BR:0.1,HD:0.1},
 "V13":{H:2.0,B:1.5,T:1.5,TR:1.2,BR:0.2,HD:0.3},
 "V14":{B:2.5,H:1.5,TR:1.5,T:1.0,BR:1.0,HD:1.2},
 "V15":{B:3.0,BR:1.0,H:1.5,T:0.8,TR:0.8,HD:1.5},
 "V16":{HD:3.0,BR:2.5,B:2.5,TR:1.5,H:1.0,T:0.3},
 "V17":{H:2.0,TR:2.0,B:1.5,T:0.8,BR:0.4,HD:0.4},
 "V18":{T:2.5,H:2.0,B:1.5,TR:0.8,BR:0.2,HD:0.4},
 "V19":{H:2.0,B:2.0,TR:1.0,T:0.8,BR:0.3,HD:0.5},
 "V20":{H:2.0,T:1.5,TR:1.2,B:1.0,BR:0.4,HD:0.4},
}

# ---------------- Artists (fictional) ----------------
# subgenre -> (family, bpm_min, bpm_max, base_energy)
sub = {
 "Deep House":(H,118,124,2),"Tech House":(H,124,128,3),"Progressive House":(H,122,128,3),
 "Afro House":(H,118,124,3),"House":(H,120,128,3),
 "Techno":(T,128,140,4),"Melodic Techno":(T,120,128,3),
 "Trance":(TR,136,142,4),"Psytrance":(TR,140,150,5),
 "Dubstep":(B,140,150,5),"Drum & Bass":(B,170,178,5),"Future Bass":(B,130,160,4),"Trap":(B,140,150,4),
 "Big Room / Electro House":(BR,126,132,5),"Hardstyle":(HD,150,160,5),
}
# name, subgenre, secondary, act_type, tier(1-5), home_base
artists_raw = [
 ("Kaia Meridian","Progressive House","Melodic Techno","DJ/Producer",5,"Toronto, ON"),
 ("SOLENNE","Melodic Techno","Progressive House","Live Act",4,"Montreal, QC"),
 ("Brickhouse Bruno","Tech House","House","DJ",4,"Vancouver, BC"),
 ("Halcyon Drift","Deep House","Afro House","DJ/Producer",3,"Toronto, ON"),
 ("Voltage Kid","Dubstep","Trap","Producer",5,"Los Angeles, CA"),
 ("Marlow & Vance","House","Tech House","Duo",3,"Ottawa, ON"),
 ("Rune Atlas","Techno","Melodic Techno","DJ",4,"Berlin, DE"),
 ("Sunday Ghost","Deep House","House","DJ",2,"Halifax, NS"),
 ("Paradox Pulse","Trance","Progressive House","DJ/Producer",4,"Amsterdam, NL"),
 ("Neon Cathedral","Future Bass","Trap","Producer",4,"Vancouver, BC"),
 ("DJ Tundra","Drum & Bass","Dubstep","DJ",3,"Winnipeg, MB"),
 ("Lyra Flux","Melodic Techno","Deep House","Live Act",3,"Montreal, QC"),
 ("Iron Saint","Hardstyle","Big Room / Electro House","DJ/Producer",3,"Rotterdam, NL"),
 ("Cass Vermilion","Tech House","Techno","DJ",3,"Toronto, ON"),
 ("Zenith Zero","Big Room / Electro House","Trance","DJ/Producer",5,"Miami, FL"),
 ("Okoro","Afro House","Deep House","DJ/Producer",4,"Lagos, NG / Toronto, ON"),
 ("The Static Orchard","Progressive House","Trance","Duo",2,"Calgary, AB"),
 ("Dr. Wobble","Dubstep","Drum & Bass","Producer",3,"Calgary, AB"),
 ("Echo Tide","Trance","Psytrance","DJ",3,"Vancouver, BC"),
 ("Ferro","Techno","Tech House","DJ",3,"Montreal, QC"),
 ("Blaze Montclair","Big Room / Electro House","House","DJ",4,"Las Vegas, NV"),
 ("Mireille Laurent","House","Deep House","DJ",3,"Quebec City, QC"),
 ("Glitch Parade","Trap","Future Bass","Producer",3,"Edmonton, AB"),
 ("Anubis Rising","Psytrance","Trance","Live Act",2,"Victoria, BC"),
 ("Kilo Kingdom","Drum & Bass","Techno","DJ/Producer",4,"London, UK"),
 ("Sable Hartley","Tech House","House","DJ",5,"Ibiza, ES"),
 ("Frostbyte","Dubstep","Future Bass","Producer",4,"Denver, CO"),
 ("Opal Harbour","Deep House","Progressive House","DJ",2,"Vancouver, BC"),
 ("Titan Hex","Hardstyle","Techno","DJ/Producer",2,"Edmonton, AB"),
 ("Juno Caldwell","Future Bass","Dubstep","Producer",3,"Toronto, ON"),
 ("Quartz Nomad","Melodic Techno","Techno","DJ",2,"Ottawa, ON"),
 ("Pixel Rain","Trap","Dubstep","Producer",2,"Winnipeg, MB"),
 ("Vesper Lane","Progressive House","Deep House","DJ",3,"Montreal, QC"),
 ("Bassline Betty","Drum & Bass","Tech House","DJ",2,"Halifax, NS"),
 ("Cobalt Syndicate","Techno","Hardstyle","DJ",3,"Detroit, MI"),
 ("Starlit Odyssey","Trance","Big Room / Electro House","DJ/Producer",3,"Toronto, ON"),
]
artists = []
for i,(nm,s,s2,at,tier,home) in enumerate(artists_raw,1):
    fam,lo,hi,en = sub[s]
    energy = max(1,min(5,en + random.choice([-1,0,0,0,1]) if tier<5 else en))
    artists.append(dict(artist_id=f"A{i:02d}", artist_name=nm, genre_category="EDM", primary_subgenre=s,
        genre_family=fam, secondary_subgenre=s2, act_type=at, bpm_min=lo, bpm_max=hi, energy_level=energy,
        popularity_tier=tier, home_base=home))
A = {a["artist_id"]:a for a in artists}

# market x family demand affinity
mk = ["Toronto","Montreal","Vancouver","Calgary","Edmonton","Winnipeg","Ottawa","Halifax","Quebec City"]
aff = {
 H: dict(zip(mk,[1.20,1.15,1.05,0.95,0.90,0.95,1.10,1.05,1.05])),
 T: dict(zip(mk,[1.05,1.30,1.00,0.85,0.75,0.85,1.10,0.90,1.10])),
 TR:dict(zip(mk,[1.00,1.05,1.10,0.95,0.95,1.10,0.90,1.00,0.95])),
 B: dict(zip(mk,[1.00,0.95,1.20,1.20,1.15,1.10,0.95,1.05,0.85])),
 BR:dict(zip(mk,[1.15,0.95,1.10,1.10,1.10,0.95,0.90,0.90,0.85])),
 HD:dict(zip(mk,[0.95,0.85,0.95,1.10,1.25,1.00,0.85,0.95,0.80])),
}
market_price = dict(zip(mk,[1.15,1.05,1.12,1.00,0.97,0.92,1.00,0.92,0.95]))
base_price = {1:30,2:38,3:50,4:70,5:95}   # CAD
def vtype_mult(t):
    if "Festival" in t: return 1.15
    if "Nightclub" in t: return 0.85
    if "Arena" in t: return 1.0
    return 0.95
season = {1:.85,2:.88,3:.95,4:.98,5:1.05,6:1.12,7:1.15,8:1.12,9:1.05,10:1.0,11:.95,12:.98}
dow = {0:.8,1:.82,2:.88,3:.95,4:1.08,5:1.12,6:.92}

def eligible(tier):
    out=[]
    for v in venues:
        c=v[6]
        if tier==5 and c>=5000: out.append(v)
        elif tier==4 and 1000<=c<=15000: out.append(v)
        elif tier==3 and 600<=c<=7500: out.append(v)
        elif tier<=2 and c<=2500: out.append(v)
    return out

shows=[]; used=set()
start,end=date(2026,1,16),date(2026,12,19)
for a in artists:
    tier=a["popularity_tier"]
    n={5:7,4:6,3:5,2:5,1:4}[tier]+random.choice([-1,0,0,1])
    pool=eligible(tier)
    wts=[profile[v[0]][a["genre_family"]] for v in pool]
    for _ in range(n):
        v=random.choices(pool,weights=wts)[0]
        for _try in range(200):
            d=start+timedelta(days=random.randint(0,(end-start).days))
            if "Festival" in v[5] and d.month not in (6,7,8,9): continue
            if "Outdoor" in v[5] and d.month not in (5,6,7,8,9): continue
            if d.weekday() in (0,1,2) and random.random()<.7: continue
            if (v[0],d) in used: continue
            used.add((v[0],d)); break
        else: continue
        m,cap=v[2],v[6]
        demand=(0.50+0.08*tier)*aff[a["genre_family"]][m]
        demand*=season[d.month]*dow[d.weekday()]*random.gauss(1,.07)
        # small clubs fill more easily than giant rooms
        demand*= 1.06 if cap<=1500 else (0.96 if cap>=10000 else 1.0)
        sold=int(max(.3,min(1,demand))*cap)
        if demand>.9 and random.random()<.35: sold=cap
        price=round(base_price[tier]*vtype_mult(v[5])*market_price[m]*random.gauss(1,.06),2)
        shows.append(dict(artist_id=a["artist_id"],venue_id=v[0],show_date=d,capacity=cap,tickets_sold=sold,
                          comps=int(sold*random.uniform(.01,.03)),avg_ticket_price_cad=price,
                          on_sale_date=d-timedelta(days=random.randint(45,140))))
shows.sort(key=lambda s:(s["show_date"],s["venue_id"]))
for i,s in enumerate(shows,1):
    s["show_id"]=f"S{i:03d}"
    s["sell_through_pct"]=round(100*s["tickets_sold"]/s["capacity"],1)
    s["gross_revenue_cad"]=round(s["tickets_sold"]*s["avg_ticket_price_cad"],2)
    s["sold_out"]=s["tickets_sold"]==s["capacity"]

sh=pd.DataFrame(shows)
ar=pd.DataFrame(artists)
f=sh.merge(ar,on="artist_id").merge(
    pd.DataFrame(venues,columns=["venue_id","venue_name","market","city","province","venue_type","venue_capacity","latitude","longitude"]),on="venue_id")

# ---- genre-booking summaries (for sorting venues / markets by what they book most) ----
def summary(df,key,name_cols):
    g=(df.groupby(name_cols+["primary_subgenre","genre_family"])
         .agg(shows=("show_id","count"),tickets_sold=("tickets_sold","sum"),
              gross_revenue_cad=("gross_revenue_cad","sum"),avg_sell_through_pct=("sell_through_pct","mean"))
         .reset_index())
    tot=g.groupby(name_cols)["shows"].transform("sum")
    g["share_of_shows_pct"]=(100*g["shows"]/tot).round(1)
    g["rank_by_shows"]=g.groupby(name_cols)["shows"].rank(method="first",ascending=False).astype(int)
    g["avg_sell_through_pct"]=g["avg_sell_through_pct"].round(1)
    g["gross_revenue_cad"]=g["gross_revenue_cad"].round(2)
    return g.sort_values(name_cols+["rank_by_shows"])
vg=summary(f,"venue",["venue_id","venue_name","market"])
mg=summary(f,"market",["market"])
fam_v=(f.groupby(["venue_id","genre_family"]).size().reset_index(name="n"))
# venue-level top subgenre/family columns
def top(df,k,col):
    t=df.groupby([k,col]).size().reset_index(name="n").sort_values([k,"n",col],ascending=[True,False,True])
    return t.groupby(k).first()
tv_sub=top(f,"venue_id","primary_subgenre"); tv_fam=top(f,"venue_id","genre_family")
tot=f.groupby("venue_id").size()
vdf=pd.DataFrame(venues,columns=["venue_id","venue_name","market","city","province","venue_type","capacity","latitude","longitude"]).set_index("venue_id")
vdf["total_shows"]=tot; vdf["top_subgenre"]=tv_sub["primary_subgenre"]; vdf["top_subgenre_shows"]=tv_sub["n"]
vdf["top_subgenre_share_pct"]=(100*vdf.top_subgenre_shows/vdf.total_shows).round(1)
vdf["top_genre_family"]=tv_fam["genre_family"]
vdf=vdf.fillna({"total_shows":0}).reset_index()
tm_sub=top(f,"market","primary_subgenre"); tm_fam=top(f,"market","genre_family"); tm=f.groupby("market").size()
mdf=pd.DataFrame({"total_shows":tm,"top_subgenre":tm_sub["primary_subgenre"],"top_subgenre_shows":tm_sub["n"],"top_genre_family":tm_fam["genre_family"]}).reset_index()
mdf["top_subgenre_share_pct"]=(100*mdf.top_subgenre_shows/mdf.total_shows).round(1)

ordf=["show_id","show_date","artist_id","venue_id","on_sale_date","capacity","tickets_sold","comps","sell_through_pct","sold_out","avg_ticket_price_cad","gross_revenue_cad"]
sh[ordf].to_csv(f"{OUT}/shows.csv",index=False)
ar.to_csv(f"{OUT}/artists.csv",index=False)
vdf.to_csv(f"{OUT}/venues.csv",index=False)
flat=["show_id","show_date","artist_name","genre_category","primary_subgenre","genre_family","secondary_subgenre","act_type",
      "bpm_min","bpm_max","energy_level","popularity_tier","venue_name","market","city","province","venue_type",
      "capacity","tickets_sold","comps","sell_through_pct","sold_out","avg_ticket_price_cad","gross_revenue_cad",
      "on_sale_date","latitude","longitude"]
f[flat].to_csv(f"{OUT}/shows_flat.csv",index=False)
vg.to_csv(f"{OUT}/venue_genre_summary.csv",index=False)
mg.to_csv(f"{OUT}/market_genre_summary.csv",index=False)
mdf.to_csv(f"{OUT}/markets.csv",index=False)
print(len(sh),"shows;",len(ar),"artists;",len(vdf),"venues")
print(vdf[["venue_name","total_shows","top_subgenre","top_subgenre_share_pct","top_genre_family"]].to_string())
print(mdf.to_string())
print("dup venue/date:",f.duplicated(["venue_name","show_date"]).sum(),"sellouts:",int(sh.sold_out.sum()),"max date",sh.show_date.max())
print(f.groupby("primary_subgenre").size().sort_values(ascending=False).to_string())
