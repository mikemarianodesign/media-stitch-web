export const instructions = `Media Stitch Web makes animated social posts and short video ads: boards of layers, keyframed over time, exported as MP4, or as a still PNG or JPEG. These tools drive a tool running on the person's own computer. They watch in a browser tab; each apply_edits call is ONE undo step for them. They can edit by hand too, so call get_document again before changing something you have not looked at lately, and keep what they changed.

To make a reel, ad or launch video, FIRST call guide with topic reel. After every export, call critique and guide with topic critique.

The loop: new_file or open_file (duplicate_file before reworking something they like), then apply_edits (op import brings files in, many at once, and makes music and sound effects), then get_screenshot at the moments that matter, fix, export, and judge the export. A screenshot is the exported frame exactly. Pass several times at once, with sheet: true for them all on one picture, and look for: can it be read at phone size, is anything clipped, does each beat show something new. Screenshots and export need the browser tab open.

Geometry: points, top-left origin. frame is [x, y, width, height]. The first layer is at the bottom; a new one lands on top unless you say under: <layer>. anchor [x, y] in fractions is the pivot for scale and rotation. Text wraps in its frame's width and sits at the middle of its height; make the box tall enough. Text starts as black Inter at weight 700 and size 80; a font with one weight, such as Bebas Neue, wants weight 400. A frame starts with no fill.

Frames hold other layers, which move, scale, turn and fade with them: animate the frame, not each part. Add a frame, then add layers with in: <frame>, or group what is there with op frame. Inside, frame, x, y and center are measured from the frame's TOP-LEFT, not the board's. A frame clips to its box and cornerRadius, so a picture in it is cut to that shape. A button is a frame with a fill, a cornerRadius and a layout (hug both, padding) holding one text: it fits the words whatever they say. A layout places its children, so animate their scale, opacity or reveal, and not where they are. A hugging frame grows from its middle.

Time: seconds, snapped to 1/30. A layer shows from start up to (not including) end. These and every key are BOARD seconds, inside a frame too. A clip plays from trimStart when its own start comes, whatever its frame does; speed is 0.1 to 10, and raises or lowers a sound's pitch. volume is 0 to 1. animate writes a from/to pair of keys; keyframe writes one. Before a property's first key it holds that key's value, and after the last it holds the last. A plain set on a keyed property SHIFTS all its keys.

Easing: ease, linear, easeIn, easeOut, hold (keeps its value until the next key, then jumps), or a landing: snap (fast then settles), overshoot, bounce, elastic.

Text reveals: set revealStyle (fade, rise, blur, pop, typewriter) and revealUnit (word, character, line), then animate reveal from 0 to 1.

Craft: one idea a beat and few words. Over footage put text on a scrim, which is a rectangle filled with a gradient ending in a transparent colour such as "#00000000". A soft glow is an ellipse with a radial gradient fading to the same colour with alpha 00. Keep something moving, overlap scenes so no frame is empty, and hold the end card at least 1.5 seconds.`
