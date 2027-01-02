# Display-reading bench

Draws the game's text block (made-up values) over made-up backgrounds and measures how often it is read. Needs
Python with Pillow and DejaVu Sans Mono. `npm run bench:hud` runs it all; each part can be run alone from
`test/hud-bench/.out` once built.

`misread` puts wrong digits into what the check is handed; `gap` loses the text for minutes and measures how long
until there is a position again, and what the looking costs.
