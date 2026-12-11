# Making a reel, ad or launch video

Work in this order. The person chooses the idea and signs off the shot list, unless they said to just make it.

## 1. Gather the real thing

The video is made OF the product: its own logo, colours, fonts, pictures and recorded screens. Generic type on a flat colour reads as a template, and as somebody else's product.

- Look in the project first: its art, icons, fonts, store listing, brand colours, release notes. Never invent a screen. If there is no footage, ask for a recording or say how to make one.
- For an app, the person's OWN content first: what they have already made in it, from their phone or their account, before simulator or test data. Test content reads as a demo, and they will reject it on sight.
- For a shot the product has no art for (the props of an idea, such as three cameras on a table, or a backdrop), generate_image makes one: brief it like a photographer, in the product's palette and light, and look at it before using it. It never replaces the real screens and footage. If the person has not set up pictures, say where (Settings › Pictures) and make the video without it.
- Its own font first. If that is on Google Fonts, just use the name (find_fonts). If not, put the .ttf or .otf files in the fonts folder inside the workspace list_files reports, and ask the person to reload the page. A game's font file may have been renamed, so go by the name inside it. Two typefaces at most: one for headlines, one for the rest.
- Watch the footage before planning: critique on its path with footage: true makes a contact sheet, and with from and to looks closely. Write down when each thing happens, to the tenth of a second.

## 2. One idea

Say it in a sentence: who it is for, what is different, what they should do next. Lead with what makes it different, never with setup. The idea decides whether they like it, so before building anything, show three to choose from that differ in kind. Make a file named for it with "Ideas", and a board for each: a still of its opening frame, made from the real thing, good enough to judge. Then show_ideas, which puts all three in front of them to choose from, and build the one they choose. At least one should simply show the best ten seconds of the real thing. If they said to go straight ahead, choose the one with the most real product in it, and beware of the clever one. A slogan over still pictures, or a string of captions (Build this, Win that), is a list and not an idea.

If it does several distinct things, give each its own section with a heading.

## 3. The grid

Cuts and landings sit on beats. With music, place and trim it first, then find_beat on its layer: after that every time can be in beats (at: "b8", duration: "b2"), which land on frames by themselves. Without, use 120 bpm, so a beat is 0.5 s and a bar 2 s. Snap every time to 1/30 s, or layers sharing a beat land a frame apart.

## 4. The shot list

A table: time, what is seen (name the ASSET), words on screen, how it moves. Rules:

- Frame 0 is already the hook: readable, and worth stopping for. No fade up from black.
- Something new every 2 to 4 seconds. The payoff lands on a strong beat.
- Anything shown gets at least 1 second and must show its motion; each feature about 3. If it does not fit, make the video longer or show less.
- Lead with the hero look once, then show it is not the only one: one look per scene, never the same style twice.
- A feature that starts with a choice (dates, a template, a setting) shows the choice being MADE, not only the result.
- Every number on screen comes from ONE source and one date range, and never sits over footage showing a different figure: a total over a slide that reads another total is the first thing a viewer who knows the app will see.
- Few words: a headline is 2 to 5.
- The end card, with name, one line and what to do, holds at least 2 seconds and is still for the last 1.5.

A shape that works in 10 to 25 seconds: hook (0 to 2), what it does (3 or 4 beats), payoff, end card.

## 5. Build, look, export, critique

Read guide "motion" before building and "critique" after exporting.

When they ask for a different feel, change the LAYOUT SYSTEM, not the colours: the same headline-over-a-card in new colours reads as the same video. When they dislike the design but cannot say why, show two layouts as stills, two frames each, before rebuilding anything. Compose each shape (9:16, 1:1, 16:9) for itself; never crop one into another.

## Sound

Best first: the product's own music and effects; a track the person gives you; the music and effects made here (op import with sound). Never use a song they have no rights to. Many people add sound where they post, so if they say so, silent is right.

With sound made here: pick the music's bpm and drop BEFORE the shot list, so that the first big cut lands on the drop and the rest on beats after it.

For a GAME: a whoosh on each whip, a hit on the payoff, a chime on the logo, and little else: five or six that stand out in 15 seconds. Soft ticks on small changes (swish, click, at volume 0.3) are on top of that. Music at volume 0.5, effects at 0.8.

For an APP or anything else, the music carries it: hits, chimes and clicks sound like a game. Keep only a soft whoosh on each whip, at volume 0.25, and a swish on a flip or a slide at 0.15. With other music, use find_beat, which also shows how hard each beat lands, where bars start, and where it builds and drops.

A recording whose own sound matters, such as a rhythm game, plays ONCE, whole and unbroken, under everything: bring it in as the first layer, covered by the scenes (hidden or muted would silence it). Every shot of it on top is a muted copy, synced to the same moment. Cutting the sound with the picture makes it stutter. For accents, trim a hit out of the product's own music before making one.

volume 1 is as recorded, and up to 10 turns a quiet one up; importing a sound says how loud it is and when its loudest moment comes. Land THAT on the beat, with sync, not the start of the file. Export brings the whole to -14 LUFS, so only the balance is yours. Import WAV when there is a choice, and fade the music at the end unless it was made here, which ends by itself.
