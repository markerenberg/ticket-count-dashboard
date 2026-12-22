# Ticket Count Dashboard

A marketing analytics dashboard for touring music, built to answer one question: **where should the next show go?**

The application lives here: https://markerenberg.github.io/ticket-count-dashboard/

> **Sample data only.** Every artist, show, ticket count and sell-through figure in this project is simulated for prototyping. Nothing here is related to any specific artist or to any show that actually took place in 2026. Venue names are real Canadian venues used for realism; capacities are approximate, and no venue has hosted, booked or confirmed any of these shows.

## What it does

A four-page web app that turns ticket count data into a picture of what is working:

| Page | Route | What it shows | Filters |
|---|---|---|---|
| Overview | `#overview` | Plain-language year in review: headline tiles, standouts, a map of every venue (size = tickets sold, shade = seats filled), a cumulative weekly sales line chart per artist, a top-artists bar chart colored by genre, and genre icons that fill to each genre's seats-filled share and expand to show their artists | Click-to-isolate index on the line and bar charts, venues/cities toggle, metric toggle |
| Venues | `#venues` | Every venue (or market) on a map, colored by sell-through, sized by capacity, with a ranked list and a details panel | Genre, artist, venue capacity |
| Sales trends | `#trends` | Tickets sold by month, and sales pace over the 17 weeks before a show (cumulative % of final, or new tickets per week) | Artist, genre, market; group by total, genre or market |
| Artists | `#artists` | Artists ranked by tickets sold, sell-through or tickets per show, with a table | Genre, city, venue capacity |

## Technical overview

### Architecture

A static, client-side single-page app. There is no server, database, API or build step: the browser loads `index.html`, fetches CSV/GeoJSON files, and computes everything in memory.

- **Language and libraries:** vanilla JavaScript (no framework or bundler) plus [d3](https://d3js.org) v7, loaded from the cdnjs CDN. d3 is used for scales, aggregation (`d3.rollup`/`d3.group`), formatting, line charts, the map projection and pan/zoom.
- **Rendering:** SVG for the map and line charts; plain HTML/CSS for ranked bars and tables.
- **Routing:** hash-based (`#overview`, `#venues`, `#trends`, `#artists` (the old `#map` link redirects to `#venues`)). Each route has a render function that rebuilds the page; the router clears page observers before switching.
- **State:** one in-memory filter object per page, so filters survive moving between pages but reset on reload. Nothing is persisted.
- **Files:**
  - `docs/index.html` is the page shell and navigation.
  - `docs/app.css` holds the design tokens, the dark theme and layout.
  - `docs/app.js` holds data loading, aggregation, the filter bar, the charts, the map, the four pages, routing and theming.

### Data model

All data lives in `docs/data/` and is loaded once on startup.

| File | Grain | Key columns |
|---|---|---|
| `shows_flat.csv` | one row per show (112) | `show_id`, `show_date`, `artist_name`, `primary_subgenre`, `genre_family`, `popularity_tier`, `venue_name`, `market`, `city`, `capacity`, `tickets_sold`, `comps`, `sell_through_pct`, `sold_out`, `latitude`, `longitude` |
| `weekly_sales_long.csv` | one row per show per time point (112 x 19) | `show_id`, `weeks_out` (17 to 1, then `0`, then `DOS`), `cumulative_tickets`, `new_tickets` |
| `venues.csv` | one row per venue (20) | `venue_name`, `market`, `city`, `province`, `venue_type`, `capacity`, `latitude`, `longitude` |
| `artists.csv` | one row per artist (20) | `artist_name`, `primary_subgenre`, `genre_family`, `act_type`, `bpm_min`, `bpm_max`, `energy_level`, `popularity_tier` |
| `basemap.geojson` | map outline | Canada and the US border region, from Natural Earth 1:50m, clipped to the map window, coordinates rounded to 0.01 degrees (about 170 KB) |

Ticket counts exclude comps. `weeks_out = 0` is the cumulative count through the day before the show (the final week), and `DOS` is the cumulative count including day-of-show sales, which equals `tickets_sold`.

### Metrics

- **Tickets sold:** sum of `tickets_sold` for the filtered shows.
- **Sell-through:** total tickets sold divided by total capacity (capacity-weighted, not an average of per-show percentages).
- **Tickets per show:** tickets sold divided by number of shows.
- **Most-booked genre:** the subgenre with the most shows at a venue or in a market (ties broken alphabetically), with its share of that entity's shows.
- **Sales pace:** for each show, `cumulative / final` at each time point, averaged across the filtered shows. The "new tickets per week" view averages `new_tickets` per show.
- **Minimum sample:** sell-through rankings and callouts require at least 3 shows (`MIN_SHOWS_ST` in `app.js`), because single-show venues are noisy.
- **Capacity bands:** under 1,000; 1,000 to 2,499; 2,500 to 7,499; 7,500+. Bands are multi-select.

### Map

- Projection: `d3.geoConicConformal` with parallels at 49 and 60 degrees and a central meridian of -96, fitted to the venue extent with `fitExtent`.
- Pan and zoom: `d3.zoom` (1x to 60x). Marker radius grows more slowly than the map scale (radius divided by `zoom^0.65`) so clusters, such as the six Toronto venues, separate as you zoom in.
- Encoding: color is sell-through on a one-hue blue ramp (50% to 100%); circle size is capacity in venue mode or tickets sold in market mode.
- There are no map tiles. Hosted previews block third-party images, so the basemap is a bundled outline. A production version could use a tile provider such as MapTiler or Mapbox (usually requires an API key).

### Design and accessibility

- **Theming:** CSS custom properties with light, dark and auto modes (a toggle in the header; auto follows the OS setting).
- **Color:** a cool palette of two shades each of blue, teal and purple for the six genre families, plus a muted gray for "Other". The palette was validated for color-blind separation and contrast in both light and dark modes. A genre keeps the same color on every page.
- **Charts:** every line chart has a legend, a crosshair tooltip and a "View as table" toggle, so values never rely on color alone. Filter controls are native `select` elements and toggle buttons (`aria-pressed`) with visible focus states.
- **Typography:** Helvetica Neue, then Helvetica, then Arial.

### Known limitations

- Simulated data only; patterns in it (genre affinity by market, seasonality, sell-out rates) were built in by the generator.
- Several venues and markets have only one or two shows, so their genre mix and sell-through are thin.
- Ticket revenue and pricing are intentionally not modelled.
- The basemap is a simplified outline without provinces or lakes.
- d3 loads from a CDN, so the page needs internet access to load the library.

### Using real data

Replace the files in `docs/data/` with real exports that keep the same column names (the app reads `shows_flat.csv`, `weekly_sales_long.csv`, `venues.csv`, `artists.csv`). If a new market or genre appears, check the genre/market color and capacity band logic in `app.js` (`FAMILIES`, `FAMILY_COLOR`, `BANDS`).

## The sample data

20 anonymized artists ("Artist 1" to "Artist 20") across 15 EDM subgenres, 20 Canadian venues in 9 markets (Toronto, Montreal, Vancouver, Calgary, Edmonton, Winnipeg, Ottawa, Halifax and Quebec City), and 112 shows in 2026. Weekly ticket counts lead up to each show, with day-of-show and final tickets.

## Repo layout

- `docs/` is the website (what GitHub Pages serves).
- `data/` holds the full sample data exports, including the weekly ticket tracker workbook (`EDM_Weekly_Ticket_Tracker_2026.xlsx`: one tab per artist, an All Shows tab and an Artist Summary).
- `scripts/` holds the scripts that generated the sample data (reference only; paths are hard-coded).

## Run it locally

Browsers block reading the CSV files when you open `index.html` straight from disk, so serve the folder:

```
cd docs
python -m http.server 8000
```

Then open http://localhost:8000.

## Deploy with GitHub Pages

In the repository, go to **Settings > Pages**, set the source to **Deploy from a branch**, choose the `main` branch and the `/docs` folder, and save. The site is then available at `https://markerenberg.github.io/ticket-count-dashboard/`. A custom domain can be added under the same settings page.

## Credits

Charts and map projection use [d3](https://d3js.org). The basemap outline is adapted from [Natural Earth](https://www.naturalearthdata.com) via the `world-atlas` package (public domain), simplified.
