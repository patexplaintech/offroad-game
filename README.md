# Black Pass

A 2 km offroad time trial that runs in your browser. One truck, one wet volcanic mountain road, and the ghost of your best run.

The game code and the truck were written by GPT-6.3 Astra, step by step, with human playtesting in between. The terrain, rocks, sky and sound are generated in code.

## Play

**[Play it in your browser](https://patexplaintech.github.io/offroad-game/)**, on a computer or a phone. On a phone, turn the screen sideways: your left thumb steers, your right thumb drives.

## Run it locally

```sh
git clone https://github.com/patexplaintech/offroad-game.git
cd offroad-game
python3 -m http.server
```

Open <http://localhost:8000> in a browser with WebGL 2. There is nothing to install or build.

| Key | Action |
| --- | --- |
| W A S D or arrows | Drive |
| Space | Handbrake |
| R | Back on the road (+2 s) |
| Esc | Pause |
| M | Mute |
| 1 to 6 | Turn a graphics layer off: surfaces, shadows, haze, plants, spray, finishing |

Add `?dev=1` for live handling sliders, or `?look=grey&truck=box` to drive the plain grey version of the same road.

## Look inside

- `physics.mjs`: suspension, tyres and collisions, at a fixed 60 Hz
- `terrain.mjs`: the road
- `landscape.mjs`, `geology.mjs`, `roadside.mjs`: cliffs, rocks and plants
- `tools/build_truck.py`: builds the truck in Blender
- `tests/`: run with `node --test tests/*.mjs` (Node 22.19 or newer)

## License

[MIT](LICENSE) for the game code, the truck and the course. Build your own truck or road and share it. The libraries in `vendor/` keep their own licenses. The Pat Explains Tech name and mascot are not included.

## Credits

See [CREDITS.md](CREDITS.md). An independent project by Pat Explains Tech, not affiliated with OpenAI.
