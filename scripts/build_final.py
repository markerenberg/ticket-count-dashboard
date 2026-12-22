import math, random
import pandas as pd
from datetime import date
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.comments import Comment

random.seed(77)
SRC = "/home/claude/final"
OUT = "/home/claude/out_edm/EDM_Weekly_Ticket_Tracker_2026.xlsx"

ar = pd.read_csv(f"{SRC}/artists.csv")
sh = pd.read_csv(f"{SRC}/shows.csv", parse_dates=["show_date", "on_sale_date"])
vn = pd.read_csv(f"{SRC}/venues.csv")[["venue_id", "venue_name", "market"]]

keep = [f"A{i:02d}" for i in range(1,21)]
ar = ar[ar.artist_id.isin(keep)].reset_index(drop=True)
sh = sh[sh.artist_id.isin(keep)].merge(vn, on="venue_id").sort_values(["artist_id", "show_date"]).reset_index(drop=True)

WEEKS = 17  # ~4 months
FONT = "Arial"
f_norm = Font(name=FONT, size=10)
f_bold = Font(name=FONT, size=10, bold=True)
f_hdr = Font(name=FONT, size=10, bold=True, color="FFFFFF")
f_input = Font(name=FONT, size=10, color="0000FF")      # hardcoded simulated values
f_link = Font(name=FONT, size=10, color="008000")       # cross-sheet links
f_title = Font(name=FONT, size=14, bold=True)
fill_hdr = PatternFill("solid", fgColor="1F3864")
fill_sub = PatternFill("solid", fgColor="D9E1F2")
fill_key = PatternFill("solid", fgColor="FFF2CC")
thin = Side(style="thin", color="BFBFBF")
box = Border(top=thin, bottom=thin, left=thin, right=thin)
center = Alignment(horizontal="center", vertical="center", wrap_text=True)

def simulate(row):
    F = int(row.tickets_sold); cap = int(row.capacity)
    sold_out = F >= cap
    dos = round(F * (random.uniform(0.01, 0.03) if sold_out else random.uniform(0.03, 0.09)))
    pre = F - dos
    lead = (row.show_date - row.on_sale_date).days
    Lw = min(lead // 7, 20)                      # weeks of on-sale before show (block m = Lw..0)
    a = random.uniform(4, 8); b = random.uniform(3, 6) * (1.25 if sold_out else 1.0)
    w = {m: 0.6 + a * math.exp(-(Lw - m) / 1.0) + b * math.exp(-m / 2.0) for m in range(Lw, -1, -1)}
    tot = sum(w.values())
    blocks = {m: pre * w[m] / tot for m in w}
    snaps = {}; run = 0.0
    for k in range(Lw, -1, -1):                   # cumulative as of k weeks out
        run += blocks[k]
        snaps[k] = run
    ints = {}; prev = 0
    for k in range(Lw, -1, -1):
        v = max(prev, int(round(snaps[k]))); ints[k] = v; prev = v
    ints[0] = pre
    for k in range(1, Lw + 1):                    # keep monotone vs. final
        ints[k] = min(ints[k], pre)
    cum = [ints.get(k, 0) if k <= Lw else 0 for k in range(WEEKS, 0, -1)]  # W-17 .. W-1
    if Lw > WEEKS:                                # on-sale before the 17-week window: pre-window sales carried in
        cum[0] = ints[WEEKS]
    return cum, pre, dos

def style_header(ws, r, c1, c2):
    for c in range(c1, c2 + 1):
        cell = ws.cell(r, c); cell.font = f_hdr; cell.fill = fill_hdr; cell.alignment = center; cell.border = box

wb = Workbook()
ws_n = wb.active; ws_n.title = "Notes"
ws_s = wb.create_sheet("Artist Summary")
ws_a = wb.create_sheet("All Shows")

used_names = set(); sheet_of = {}
sim_rows = []    # for long csv
META = 6         # columns A-F
C0 = 7           # first weekly col (G)
CLAST = C0 + WEEKS - 1   # W
CPRE, CDOS, CFIN, CST = CLAST + 1, CLAST + 2, CLAST + 3, CLAST + 4
for _, a in ar.iterrows():
    name = a.artist_name[:31]
    ws = wb.create_sheet(name); sheet_of[a.artist_id] = name
    ws["A1"] = f"{a.artist_name}"; ws["A1"].font = f_title
    ws["A2"] = (f"{a.primary_subgenre} (secondary: {a.secondary_subgenre})  |  {a.genre_family}  |  {a.act_type}  |  "
                f"Tier {a.popularity_tier}  |  {a.bpm_min}-{a.bpm_max} BPM  |  Energy {a.energy_level}/5  |  Home: {a.home_base}")
    ws["A2"].font = f_norm
    ws["A4"] = "Cumulative tickets sold (excl. comps) as of N weeks before show"; ws["A4"].font = f_bold
    hdr = ["Show ID", "Show Date", "Venue", "Market", "On-Sale Date", "Capacity"] + [f"W-{k}" for k in range(WEEKS, 0, -1)] + \
          ["Final Week (to day before)", "DOS Tickets Sold", "Final Tickets Sold (excl. comps)", "Sell-Through %"]
    HR = 5
    for i, h in enumerate(hdr, 1): ws.cell(HR, i, h)
    style_header(ws, HR, 1, len(hdr))
    shows = sh[sh.artist_id == a.artist_id].reset_index(drop=True)
    r0 = HR + 1
    for i, s in shows.iterrows():
        r = r0 + i
        cum, pre, dos = simulate(s)
        vals = [s.show_id, s.show_date.date(), s.venue_name, s.market, s.on_sale_date.date(), int(s.capacity)]
        for c, v in enumerate(vals, 1):
            cell = ws.cell(r, c, v); cell.font = f_norm
        ws.cell(r, 2).number_format = "yyyy-mm-dd"; ws.cell(r, 5).number_format = "yyyy-mm-dd"
        ws.cell(r, 6).number_format = "#,##0"
        for j, v in enumerate(cum):
            cell = ws.cell(r, C0 + j, v); cell.font = f_input; cell.number_format = "#,##0;(#,##0);-"
        c = ws.cell(r, CPRE, pre); c.font = f_input; c.number_format = "#,##0;(#,##0);-"
        c = ws.cell(r, CDOS, dos); c.font = f_input; c.number_format = "#,##0;(#,##0);-"
        c = ws.cell(r, CFIN, f"={L(CPRE)}{r}+{L(CDOS)}{r}"); c.font = f_bold; c.number_format = "#,##0"; c.fill = fill_key
        c = ws.cell(r, CST, f"=IFERROR({L(CFIN)}{r}/F{r},0)"); c.font = f_norm; c.number_format = "0.0%"
        sim_rows.append((s.show_id, a.artist_name, s.show_date.date(), cum, pre, dos))
    rN = r0 + len(shows) - 1
    rt = rN + 1
    ws.cell(rt, 1, "Total").font = f_bold
    for c in [6] + list(range(C0, CFIN + 1)):
        cell = ws.cell(rt, c, f"=SUM({L(c)}{r0}:{L(c)}{rN})"); cell.font = f_bold; cell.number_format = "#,##0"
    c = ws.cell(rt, CST, f"=IFERROR({L(CFIN)}{rt}/F{rt},0)"); c.font = f_bold; c.number_format = "0.0%"
    for c in range(1, len(hdr) + 1): ws.cell(rt, c).fill = fill_sub; ws.cell(rt, c).border = box

    # weekly new-sales block (formulas off the cumulative block)
    b0 = rt + 3
    ws.cell(b0 - 1, 1, "Weekly NEW tickets sold (calculated from the cumulative block above)").font = f_bold
    for i, h in enumerate(hdr[:-1] if False else hdr, 1): ws.cell(b0, i, h)
    ws.cell(b0, CPRE, "Final Week (to day before)"); ws.cell(b0, CFIN, "Total (check = Final Tickets Sold)")
    style_header(ws, b0, 1, len(hdr))
    for i in range(len(shows)):
        r = b0 + 1 + i; src = r0 + i
        for c in (1, 2, 3, 4):
            cell = ws.cell(r, c, f"={L(c)}{src}"); cell.font = f_norm
        ws.cell(r, 2).number_format = "yyyy-mm-dd"
        cell = ws.cell(r, 5, f"=E{src}"); cell.number_format = "yyyy-mm-dd"; cell.font = f_norm
        cell = ws.cell(r, 6, f"=F{src}"); cell.number_format = "#,##0"; cell.font = f_norm
        ws.cell(r, C0, f"={L(C0)}{src}")
        for c in range(C0 + 1, CPRE + 1):
            ws.cell(r, c, f"={L(c)}{src}-{L(c-1)}{src}")
        ws.cell(r, CDOS, f"={L(CDOS)}{src}")
        ws.cell(r, CFIN, f"=SUM({L(C0)}{r}:{L(CDOS)}{r})")
        for c in range(C0, CFIN + 1):
            ws.cell(r, c).number_format = "#,##0;(#,##0);-"; ws.cell(r, c).font = f_norm
        ws.cell(r, CFIN).font = f_bold
    # widths / freeze
    widths = {1: 8, 2: 11, 3: 24, 4: 14, 5: 11, 6: 10}
    for c, w in widths.items(): ws.column_dimensions[L(c)].width = w
    for c in range(C0, CLAST + 1): ws.column_dimensions[L(c)].width = 7.5
    for c, w in {CPRE: 13, CDOS: 11, CFIN: 16, CST: 11}.items(): ws.column_dimensions[L(c)].width = w
    ws.row_dimensions[HR].height = 42; ws.row_dimensions[b0].height = 42
    ws.freeze_panes = ws.cell(HR + 1, C0)
    ws.sheet_view.showGridLines = False
    ws.cell(HR, CFIN).comment = Comment("Final Tickets Sold = Final Week (to day before) + DOS. Comps are excluded.", "Data")
    ws.cell(HR, CDOS).comment = Comment("Tickets sold on the day of the show (walk-up / day-of online).", "Data")

# ------------- All Shows (links to artist tabs) -------------
hdrA = ["Show ID", "Artist", "Primary Subgenre", "Genre Family", "Tier", "Show Date", "Venue", "Market", "On-Sale Date", "Capacity"] + \
       [f"W-{k}" for k in range(WEEKS, 0, -1)] + ["Final Week (to day before)", "DOS Tickets Sold", "Final Tickets Sold (excl. comps)", "Sell-Through %"]
for i, h in enumerate(hdrA, 1): ws_a.cell(1, i, h)
style_header(ws_a, 1, 1, len(hdrA))
ws_a.row_dimensions[1].height = 42
A0 = 11  # first weekly col in All Shows (K)
r = 2
src_row = {}
for _, a in ar.iterrows():
    nm = sheet_of[a.artist_id]; q = f"'{nm}'"
    shows = sh[sh.artist_id == a.artist_id].reset_index(drop=True)
    for i, s in shows.iterrows():
        sr = 6 + i
        meta = [s.show_id, a.artist_name, a.primary_subgenre, a.genre_family, int(a.popularity_tier), s.show_date.date(), s.venue_name, s.market, s.on_sale_date.date(), int(s.capacity)]
        for c, v in enumerate(meta, 1): ws_a.cell(r, c, v).font = f_norm
        ws_a.cell(r, 6).number_format = "yyyy-mm-dd"; ws_a.cell(r, 9).number_format = "yyyy-mm-dd"; ws_a.cell(r, 10).number_format = "#,##0"
        for j in range(WEEKS + 3):
            cell = ws_a.cell(r, A0 + j, f"={q}!{L(C0 + j)}{sr}"); cell.font = f_link; cell.number_format = "#,##0;(#,##0);-"
        fcol = A0 + WEEKS + 2
        ws_a.cell(r, fcol).font = Font(name=FONT, size=10, bold=True, color="008000")
        ws_a.cell(r, fcol + 1, f"=IFERROR({L(fcol)}{r}/J{r},0)").number_format = "0.0%"
        ws_a.cell(r, fcol + 1).font = f_norm
        r += 1
lastA = r - 1
for c, w in {1: 8, 2: 22, 3: 22, 4: 12, 5: 6, 6: 11, 7: 24, 8: 14, 9: 11, 10: 10}.items(): ws_a.column_dimensions[L(c)].width = w
for c in range(A0, A0 + WEEKS): ws_a.column_dimensions[L(c)].width = 7.5
for c, w in {A0 + WEEKS: 13, A0 + WEEKS + 1: 11, A0 + WEEKS + 2: 16, A0 + WEEKS + 3: 11}.items(): ws_a.column_dimensions[L(c)].width = w
ws_a.freeze_panes = "C2"; ws_a.auto_filter.ref = f"A1:{L(len(hdrA))}{lastA}"
ws_a.sheet_view.showGridLines = False
FINc = L(A0 + WEEKS + 2); DOSc = L(A0 + WEEKS + 1)

# ------------- Artist Summary -------------
hs = ["Artist", "Primary Subgenre", "Genre Family", "Tier", "# Shows", "Total Capacity", "Total Final Tickets (excl. comps)", "Avg Sell-Through %", "Total DOS Tickets", "DOS % of Final", "Avg Final Tickets / Show"]
ws_s["A1"] = "Artist Summary (calculated from All Shows)"; ws_s["A1"].font = f_title
for i, h in enumerate(hs, 1): ws_s.cell(3, i, h)
style_header(ws_s, 3, 1, len(hs)); ws_s.row_dimensions[3].height = 42
rng = lambda col: f"'All Shows'!${col}$2:${col}${lastA}"
for i, (_, a) in enumerate(ar.iterrows()):
    r = 4 + i
    ws_s.cell(r, 1, a.artist_name); ws_s.cell(r, 2, a.primary_subgenre); ws_s.cell(r, 3, a.genre_family); ws_s.cell(r, 4, int(a.popularity_tier))
    ws_s.cell(r, 5, f"=COUNTIF({rng('B')},A{r})")
    ws_s.cell(r, 6, f"=SUMIF({rng('B')},A{r},{rng('J')})")
    ws_s.cell(r, 7, f"=SUMIF({rng('B')},A{r},{rng(FINc)})")
    ws_s.cell(r, 8, f"=IFERROR(G{r}/F{r},0)")
    ws_s.cell(r, 9, f"=SUMIF({rng('B')},A{r},{rng(DOSc)})")
    ws_s.cell(r, 10, f"=IFERROR(I{r}/G{r},0)")
    ws_s.cell(r, 11, f"=IFERROR(G{r}/E{r},0)")
    for c in range(1, 12): ws_s.cell(r, c).font = f_norm
    for c in (6, 7, 9, 11): ws_s.cell(r, c).number_format = "#,##0"
    ws_s.cell(r, 8).number_format = "0.0%"; ws_s.cell(r, 10).number_format = "0.0%"
rt = 4 + len(ar)
ws_s.cell(rt, 1, "Total").font = f_bold
for c in (5, 6, 7, 9):
    ws_s.cell(rt, c, f"=SUM({L(c)}4:{L(c)}{rt-1})").number_format = "#,##0"
ws_s.cell(rt, 8, f"=IFERROR(G{rt}/F{rt},0)").number_format = "0.0%"
ws_s.cell(rt, 10, f"=IFERROR(I{rt}/G{rt},0)").number_format = "0.0%"
ws_s.cell(rt, 11, f"=IFERROR(G{rt}/E{rt},0)").number_format = "#,##0"
for c in range(1, 12): ws_s.cell(rt, c).font = f_bold; ws_s.cell(rt, c).fill = fill_sub; ws_s.cell(rt, c).border = box
for c, w in {1: 22, 2: 24, 3: 13, 4: 6, 5: 9, 6: 13, 7: 18, 8: 12, 9: 12, 10: 11, 11: 14}.items(): ws_s.column_dimensions[L(c)].width = w
ws_s.freeze_panes = "B4"; ws_s.sheet_view.showGridLines = False

# ------------- Notes -------------
notes = [
 ("EDM Weekly Ticket Tracker - 2026 (SAMPLE DATA)", f_title),
 ("All artists, shows and ticket counts are fictional, generated for dashboard prototyping. Venues are real Canadian rooms; capacities are approximate.", f_norm),
 ("", f_norm),
 ("Workbook layout", f_bold),
 ("Artist Summary: one row per artist, calculated from All Shows.", f_norm),
 ("All Shows: every show for all 20 artists in one table (linked to the artist tabs). Good source for the dashboard.", f_norm),
 ("One tab per artist (20): one row per show with cumulative tickets sold at each week out, plus DOS and final tickets. A second block below shows weekly NEW tickets (formulas).", f_norm),
 ("", f_norm),
 ("Column definitions", f_bold),
 (f"W-17 ... W-1: cumulative tickets sold (comps excluded) as of 17 ... 1 weeks before the show (~4 months). Shows that went on sale later than 17 weeks out show 0 until on-sale.", f_norm),
 ("Final Week (to day before): cumulative tickets sold through the day before the show.", f_norm),
 ("DOS Tickets Sold: tickets sold on the day of the show.", f_norm),
 ("Final Tickets Sold (excl. comps) = Final Week (to day before) + DOS. Comps are not counted anywhere in this workbook.", f_norm),
 ("", f_norm),
 ("Simulation assumptions (hardcoded, blue text)", f_bold),
 ("Final ticket totals and capacities come from the earlier 2026 sample dataset (shows.csv); on-sale dates are from the same file.", f_norm),
 ("DOS share of final tickets: 3-9% of final for normal shows, 1-3% for sell-outs (random).", f_norm),
 ("Weekly sales curve: an on-sale spike in the first week, a flat baseline through the middle, and a final 2-3 week surge (stronger for sell-outs). Random variation per show.", f_norm),
 ("Color code: blue = simulated hardcoded values; black = formulas; green = links to other tabs; yellow fill = Final Tickets Sold.", f_norm),
]
for i, (t, f) in enumerate(notes, 1):
    ws_n.cell(i, 1, t).font = f
    ws_n.cell(i, 1).alignment = Alignment(wrap_text=True, vertical="top")
ws_n.column_dimensions["A"].width = 130; ws_n.sheet_view.showGridLines = False

wb.save(OUT)

# long-format csv for the dashboard
rows = []
for sid, an, sd, cum, pre, dos in sim_rows:
    prev = 0
    for k, v in zip(range(WEEKS, 0, -1), cum):
        rows.append((sid, an, sd, k, v, v - prev)); prev = v
    rows.append((sid, an, sd, 0, pre, pre - prev)); prev = pre
    rows.append((sid, an, sd, "DOS", pre + dos, dos))
pd.DataFrame(rows, columns=["show_id", "artist_name", "show_date", "weeks_out", "cumulative_tickets", "new_tickets"]).to_csv(f"{SRC}/weekly_sales_long.csv", index=False)
print(len(ar), "artists", len(sh), "shows")
