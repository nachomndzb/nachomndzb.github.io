# nachomndzb.github.io

Personal site, served by GitHub Pages at https://nachomndzb.github.io.

Two views of the same content, no build step on the server:

- `index.html` holds the writing (the plain "reading" page) and the HUD for the room.
- The room's computer has a games menu (`arcade.js`; click the screen, the Play button or press G), with three original games drawn onto the CRT:
  - `game.js`, DIALUP.EXE: a 56k download race across three phone lines.
  - `mudanza.js`, MUDANZA.EXE: a box-pushing puzzle, one flat per city on the poster; every level is checked solvable.
  - `bajada.js` + `bajada3d.js`, BAJADA.EXE: a longboard race down an Asturian coast road at dusk, a real three.js 3D scene rendered into the CRT (loaded only when someone plays).
- `scene.js` is the room: a three.js night scene of a bedroom desk in Asturias around 2001 (beige tower PC, CRT running a live terminal, rain and sodium streetlights out of the window). It loads only when WebGL 2 is available and the visitor hasn't picked the lo-fi version or asked for less motion. `?view=reading` or `?view=room` forces either.
- `assets/` is the room as Blender made it: `room.glb` (the geometry) plus, for the two halves of the room (`shell` and `desk`), an albedo texture and a light texture at 2048 and 1024 px. The light texture holds three baked light layers, one per channel: R the desk lamp, G the window, B the CRT. `scene.js` mixes them live, which is how the lamp switches (L), the screen flickers onto the desk and lightning flashes through the window. `hero.jpg` is the share image and the loading backdrop.

## Rebuilding the room

Only needed after changing `blender/room.py`. Needs Blender 5.3 and Node.

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup -P blender/room.py -- --preview /tmp/room.png            # quick Cycles look
$B -b --factory-startup -P blender/room.py -- --bake /tmp/bake --size 2048 --samples 96   # ~15 min on an M-series GPU
$B -b --factory-startup -P blender/encode.py -- /tmp/bake assets --sizes 2048,1024       # denoise + pack
npx -y @gltf-transform/cli meshopt /tmp/bake/room.glb assets/room.glb
```

Everything in `room.py` is written in three.js coordinates (y up, metres), so its numbers match `scene.js`. Objects in the `dynamic` collection (the CRT tube, the bulb, the LEDs, the portrait) are exported unbaked and get live materials in `scene.js`.

Fonts in `blender/fonts` are Bricolage Grotesque and VT323, both under the SIL Open Font License (`OFL.txt`).

Edit, commit, push to `main`.
