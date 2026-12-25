# Data generation scripts

These scripts produced the sample data in `../data` and `../docs/data`. They are kept for reference.

Run order: `generate_edm.py` (artists, venues, shows) -> `prep.py` (trim to 20 artists, rename to "Artist A" to "Artist T", genre summaries) -> `build_final.py` (weekly-sales workbook and long CSV). `geo.mjs` builds the simplified basemap outline from the `world-atlas` npm package.

Notes:
- Paths are hard-coded to the original working folders; edit them before running.
- `generate_edm.py` also simulated ticket prices and revenue. Those columns were removed from every published file afterwards, so re-running the scripts will bring them back.
- Everything is simulated. See the main README.
