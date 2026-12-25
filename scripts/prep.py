import pandas as pd
S="/home/claude/out_edm"; O="/home/claude/final"
keep=["A01","A02","A03","A04","A05","A06","A07","A09","A10","A11","A13","A15","A16","A18","A19","A20","A23","A24","A25","A26"]
ar=pd.read_csv(f"{S}/artists.csv"); ar=ar[ar.artist_id.isin(keep)].sort_values("artist_id").reset_index(drop=True)
idmap={o:f"A{i+1:02d}" for i,o in enumerate(ar.artist_id)}
ar["artist_id"]=ar.artist_id.map(idmap); ar["artist_name"]=[f"Artist {chr(65+i)}" for i in range(len(ar))]
ar["tour_name"]=None
ar=ar.drop(columns=["tour_name"])
sh=pd.read_csv(f"{S}/shows.csv"); sh=sh[sh.artist_id.isin(keep)].copy(); sh["artist_id"]=sh.artist_id.map(idmap)
ve=pd.read_csv(f"{S}/venues.csv")[["venue_id","venue_name","market","city","province","venue_type","capacity","latitude","longitude"]]
f=sh.merge(ar,on="artist_id").merge(ve.rename(columns={"capacity":"venue_capacity"}),on="venue_id")
def summary(df,name_cols):
    g=(df.groupby(name_cols+["primary_subgenre","genre_family"]).agg(shows=("show_id","count"),tickets_sold=("tickets_sold","sum"),
       gross_revenue_cad=("gross_revenue_cad","sum"),avg_sell_through_pct=("sell_through_pct","mean")).reset_index())
    g["share_of_shows_pct"]=(100*g["shows"]/g.groupby(name_cols)["shows"].transform("sum")).round(1)
    g["rank_by_shows"]=g.sort_values(["shows","tickets_sold"],ascending=False).groupby(name_cols).cumcount()+1
    g["avg_sell_through_pct"]=g.avg_sell_through_pct.round(1); g["gross_revenue_cad"]=g.gross_revenue_cad.round(2)
    return g.sort_values(name_cols+["rank_by_shows"])
def top(df,k,col):
    t=df.groupby([k,col]).size().reset_index(name="n").sort_values([k,"n",col],ascending=[True,False,True]); return t.groupby(k).first()
vdf=ve.set_index("venue_id"); vdf["total_shows"]=f.groupby("venue_id").size(); vdf["total_shows"]=vdf.total_shows.fillna(0).astype(int)
ts=top(f,"venue_id","primary_subgenre"); tf=top(f,"venue_id","genre_family")
vdf["top_subgenre"]=ts["primary_subgenre"]; vdf["top_subgenre_shows"]=ts["n"]; vdf["top_subgenre_share_pct"]=(100*vdf.top_subgenre_shows/vdf.total_shows).round(1)
vdf["top_genre_family"]=tf["genre_family"]; vdf=vdf.reset_index()
tm=f.groupby("market").size(); ms=top(f,"market","primary_subgenre"); mf=top(f,"market","genre_family")
mdf=pd.DataFrame({"total_shows":tm,"top_subgenre":ms["primary_subgenre"],"top_subgenre_shows":ms["n"],"top_genre_family":mf["genre_family"]}).reset_index()
mdf["top_subgenre_share_pct"]=(100*mdf.top_subgenre_shows/mdf.total_shows).round(1)
flat=["show_id","show_date","artist_name","genre_category","primary_subgenre","genre_family","secondary_subgenre","act_type","bpm_min","bpm_max","energy_level","popularity_tier","venue_name","market","city","province","venue_type","capacity","tickets_sold","comps","sell_through_pct","sold_out","avg_ticket_price_cad","gross_revenue_cad","on_sale_date","latitude","longitude"]
ar.to_csv(f"{O}/artists.csv",index=False); sh.to_csv(f"{O}/shows.csv",index=False); vdf.to_csv(f"{O}/venues.csv",index=False)
mdf.to_csv(f"{O}/markets.csv",index=False); f.sort_values("show_id")[flat].to_csv(f"{O}/shows_flat.csv",index=False)
summary(f,["venue_id","venue_name","market"]).to_csv(f"{O}/venue_genre_summary.csv",index=False)
summary(f,["market"]).to_csv(f"{O}/market_genre_summary.csv",index=False)
print(len(ar),len(sh),"| venues with 0 shows:",(vdf.total_shows==0).sum())
print(vdf[["venue_name","total_shows","top_subgenre"]].to_string()); print(mdf.to_string())
