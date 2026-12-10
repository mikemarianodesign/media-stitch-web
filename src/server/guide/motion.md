# Motion and layout

A still device on a flat gradient with hard cuts looks unfinished. Build these in from the first export. Numbers are for a 1080x1920 board.

## Layout

- Apps cover the top 12% and bottom 20% of a 9:16 post. Keep words out of both (so from y 230 to y 1536), and 80 points in from the sides.
- Headlines 90 to 150 points, nothing under 40. Do not put every one in the same place. At most 850 wide at rest, since a landing at 1.16 in a scene that also scales gets wider than it looks.
- Leave 90 points clear between the words and whatever is under them, at its LARGEST after any push-in. One line from y 240 and a phone from y 480 works; two lines, from y 600.
- Resizing a frame does not resize what is in it. To make the whole thing bigger, set scale.
- A layer inside a frame is placed RELATIVE to that frame: [0, 0, w, h] fills it.
- Stacked all-caps display type needs lineHeight 1.0 or more, or the lines collide. A warning that text runs off the side or overflows its box is a bug to fix before export.
- A picture in a print or card needs room: a border of about 40 on every side, the same all round, and a screenshot whose content runs to its edges sits on a dark mat inside it so nothing touches the border. Never let one print cover another's content.
- Words over a busy picture: a thick outline (stroke, about 8% of fontSize) reads as a game or a sticker; a scrim reads as anything else.
- Crop footage symmetrically, so the screen sits centred in its card. An off-centre crop is noticed at once; check a frame before export.
- A phone screen is a video with cornerRadius about 60, in a dark frame with a cornerRadius about 72 and 12 points bigger all round. Animate the frame.
- No giant words behind the device.
- Over footage, words need a scrim: a tall rectangle with a gradient of several stops, dark to "#00000000". A short fade reads as a hard edge.

## Background

- A glow that answers the footage: one ellipse about 1600 wide, radial gradient to the same colour with alpha 00, or a solid with blur 170, at opacity 0.4. Key its fill to whatever is on screen.
- Motes: about 18 small ellipses, 6 to 16 points, opacity 0.25 to 0.6, each drifting up on one linear pair of keys.
- Each scene's background should echo its feature, and differ from the scene before: a drifting dot grid behind a calendar, speed streaks behind stats, rings pulsing out behind a ring. One glow on every scene reads as one long scene.
- A flat colour or paper behind everything is boring on its own: give it something that moves and echoes the feature, such as a route that draws itself in, week numbers, or a grid that drifts.
- Tint (duotone) photographs only, never footage whose screen, route or numbers must read.
- Lock them all so the person does not pick them up.

## Type

- In: blur 18 to 0, scale 1.18 to 1, opacity 0 to 1 over 0.32 s, easing overshoot. Out: blur 0 to 14 and opacity to 0 over 0.2 s.
- The HOOK headline is the exception: whole and sharp on frame 0, with only a small settle (scale 1.08 to 1).
- So is every headline on a HARD CUT: there on the cut's first frame, with scale 1.16 to 1 over 0.35 s, easing overshoot, and no fade. (snap is all but over in two frames.) Fading in from the cut leaves frames with no words.
- Two headlines are never readable at once. Crossfading scenes does that, so cut, slide or whip instead.
- Small lines: revealStyle "rise" by word. Kickers above a headline: "typewriter".
- Pair the type: a small tracked kicker typed on, then a serif line rising by word over a bold sans line. One font at one size in every caption reads as a template.

## Footage

- To land a moment of the source on a moment of the board, such as a tap on a beat: sync [source seconds, board seconds].
- A clip starts ON the action: within 0.3 s of something happening. Use speed to fit two or three of it in.
- Back-to-back clips share a time: one's end is the next one's start, since end is exclusive.
- Punch in: set anchor to the point that matters, then key scale 1 to 1.25 with snap. Or key crop, a push that leaves the frame where it is.
- Wide, then close. Gameplay or an app shown whole makes everything small, and one framing for over 4 s feels still even while things move in it. Show the set-up wide, cut ON the hit to a close-up of where it lands (cropPixels about half as wide, scale 1.14 to 1 with overshoot), and go wide again. A score or a title that stays put through the cuts ties them together.
- Slow the close-up to speed 0.5 or so. Below that, footage at 30 frames a second looks like stills.
- A hit: scale 0.94 to 1 with overshoot, plus three rotation keys over 0.3 s for a shake.
- Show the interesting part, not the whole phone, when the part that matters would be small. critique with footage, times and grid rules a frame of it in pixels; give that part as cropPixels, in a box of the same shape. Read the colour at the footage's edges with get_screenshot's colors and make the scene's fill that, and fade the join with a frame whose mask is on and whose fill is a gradient to transparent.
- Recordings seldom show the finger. Where a tap really happens, put a ring on it: an ellipse with a white stroke and no fill (fill "#00000000"), about 120 across, scale 0.4 to 1.4 and opacity 1 to 0 over 0.35 s. If the footage is dark, still or all one picture, say so and ask for a better recording: say what to open, and to leave a second between taps.
- An app's own pop-ups and status lines distract. Pick another moment (sync makes that one edit), crop them out, or put your words on the app's own banner over them, rather than a dark slab.
- Watch for a flash inside the footage: apps often whiten the screen for a reveal, and exposure turns that into a blank frame. Split the clip there: the last frame before it, then, on the beat, the first clear frame after. A coloured glow behind the cut is hit enough.
- Show only what the words say. If it says snow, snow must be plain to see.
- Leave out people's private details: names, places, dates, results.
- Hold a moment with freeze.
- A label must be true for every frame it is on. Check the first and last frame of each.

## 3D

rotateX tips a layer back, rotateY turns it, about its anchor; perspective is how far off the eye is. A frame tilts with everything in it, so put the parts in a frame and tilt that. Use it on one or two big moments, such as the product's entrance or a reveal, and leave the rest flat.

- A phone or card swings in: rotateY -88, rotateX 18, scale 0.8 to rotateY -26, rotateX 6, scale 1 over 0.65 s, easing overshoot, with perspective 1300. Then let it keep turning slowly, about 12 degrees a second, linear.
- It rests between 10 and 30 degrees. Past 40, nobody can read what is on it.
- A flip: the front goes rotateY 0 to 90 over 0.25 s, easing easeIn, and ends on that frame. The back starts there, in the same place, at rotateY -90, and goes to 0 over 0.3 s, easing snap. The back is another layer, so nothing comes out mirrored. A phone can flip into a card, and that into another.
- A wall: one unclipped frame, bigger than the board, full of posts, screens or cards in columns. rotateX 45, rotation -22, perspective 1900. Let the columns drift, alternately up and down. It takes a radial dark scrim before words go over it. Most tiles are pictures, as more than five or six videos at once stutter.
- A scene rises: the whole scene's frame from below the board with rotateX 40, to its place with rotateX 0, over 0.5 s, easing snap.
- Words that matter stay flat and in front. Tilt a word only as a decoration.
- Edge on, at 90, a thing vanishes for a frame. Make sure something else is in sight.

## Devices and scene changes

- Nothing is ever quite still: rotation plus or minus 1.4 degrees every 4 s, or a 2 to 4% push-in.
- A whip. Out: center -1100 in x, rotation -9, blur 0 to 22, over 0.33 s. In: from +820 with blur 20, over 0.36 s, easing ease, starting 0.1 s BEFORE the other finishes. Any later, or with overshoot, and a few frames are empty.
- With any rotation, go further than the board's width (-1400, easeIn) or a corner stays in sight.
- To change a colour ON a beat, keyframe the fill at each beat with easing hold: a held key keeps its value until the next key, then jumps. Two ordinary keys a frame apart show a muddy blend.
- The layer on its way out goes in FRONT, or the new backdrop hides it on the cut.

- No gimmick between scenes: no doors, curtains, or cards closing over the picture. A clean cut on the beat is nearly always better. Use a transition of the product's own only if that is how the product itself moves.

## Scenes

Make each scene one frame as big as the board, with everything in it, so that it whips, slides or zooms as one thing:

    {op:"add", type:"frame", to:"back", props:{name:"Scene 1", frame:[0,0,1080,1920], fill:"#101014", end:3.1}}
    {op:"add", type:"frame", to:"back", props:{name:"Scene 2", frame:[0,0,1080,1920], fill:"#7a1020", start:2.7}}
    {op:"animate", layer:"Scene 1", at:2.7, duration:0.4, from:{x:0}, to:{x:-1080}, easing:"ease"}

Each goes to the back, so the one on its way out is in front. The next is already there underneath; nothing is ever empty. Then add the rest with in: "Scene 1".

## The end

Store badges: the official artwork only, never redrawn, and only for the stores it is really in. A live store link or the person's word is proof; a build sent for review or in testing is not. If you cannot tell, ask, or end on its name and "Download free". Show EVERY store it is in, not only the first one found, side by side at the same height in matching artwork (both black, or both white).

The end card's main mark is there on its FIRST frame, settling in scale; fading it up from nothing leaves the cut blank.

A clip that ends before the video does (an end collage, a pull-back) goes blank: put its last frame underneath as a picture.

Everything lands by 1.1 s into the end card and stops moving 1.5 s before the end, sparkles and pulses included.
