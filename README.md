# Ticket Count Dashboard

A marketing analytics dashboard for touring music, built to answer one question: **where should the next show go?**

> **Sample data only.** Every artist, show, ticket count and sell-through figure in this project is simulated for prototyping. Nothing here is related to any specific artist or to any show that actually took place in 2026. Venue names are real Canadian venues used for realism; capacities are approximate, and no venue has hosted, booked or confirmed any of these shows.

## What it does

A four-page web app that turns ticket count data into a picture of what is working:

- **Overview:** year-in-review totals, top venues and markets (by tickets, sell-through or tickets per show), and which genre each venue and market books most.
- **Venue map:** every venue on a map, colored by sell-through, with filters for genre, artist and venue capacity.
- **Sales trends:** tickets sold by month, and how sales build in the 17 weeks before a show, filterable by artist, genre and market.
- **Artists:** artists ranked by tickets sold, filterable by genre, city and venue capacity.

## The sample data

20 anonymized artists ("Artist 1" to "Artist 20") across 15 EDM subgenres, 20 Canadian venues in 9 markets, and 112 shows in 2026. Weekly ticket counts lead up to each show, with day-of-show and final tickets (comps excluded).

## Repo layout

- `docs/` is the website (plain HTML, CSS and JavaScript, plus CSV data). It is what GitHub Pages serves.
- `data/` holds the full sample data exports, including the weekly ticket tracker workbook (`EDM_Weekly_Ticket_Tracker_2026.xlsx`).
- `scripts/` holds the scripts that generated the sample data (reference only).

## Run it locally

Browsers block reading the CSV files when you open `index.html` straight from disk, so serve the folder:

```
cd docs
python -m http.server 8000
```

Then open http://localhost:8000.

## Deploy with GitHub Pages

In the repository, go to **Settings > Pages**, set the source to **Deploy from a branch**, choose the `main` branch and the `/docs` folder, and save. The site is then available at `https://<your-username>.github.io/ticket-count-dashboard/`. A custom domain can be added under the same settings page.

## Credits

Charts and map projection use [d3](https://d3js.org) (loaded from a CDN). The basemap outline is adapted from [Natural Earth](https://www.naturalearthdata.com) via the `world-atlas` package (public domain), simplified.
