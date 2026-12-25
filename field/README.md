# Field

A rose garden in the browser that you can walk through. The field has no edges: paths, hills and drifts of colour are worked out from your position as you go.

## Run it

```sh
npm install
npm run dev      # development server
npm run build    # type-check and build into dist/
npm run preview  # serve the built site
```

## Deploy it

The deployment files are in the root of the repository, one level up, and follow the [NEXUS standard](https://vigil.wandercode.co/standard/). On the server:

```sh
make deploy      # build the image, start it, wait until it is healthy
```

The container answers on `127.0.0.1:3230` only. `nginx_production.conf` puts it on its domain; the comment at the top of that file says how to install it. To publish a new version, run `git pull && make deploy`. Run `make` for the other commands.

The server needs no graphics card, because visitors' own devices draw the garden.

## Getting around

| | Mouse and keyboard | Touch |
| --- | --- | --- |
| Walk | W A S D, or up and down arrows | Drag on the left side |
| Look | Mouse, or left and right arrows | Drag on the right side |
| Hurry | Hold Shift | |
| Stop | Esc | Stop button |

## Detail levels

The garden is drawn by the computer or phone that opens the page, not by the one that serves it. It picks a level to suit that device's graphics card:

| Level | For | Adds |
| --- | --- | --- |
| `ultra` | RTX 3080 and up, and similar | The finest flowers and leaves, long shadows, 130,000 tufts of grass |
| `high` | Other graphics cards | A camera pass: crevice shading, sun glow, close-up blur; surface normals and reflections |
| `medium` | Built-in graphics | |
| `handheld` | iPhone 14 Pro and later | The camera pass and surface detail, over a smaller area |
| `light` | Other phones and tablets | |

Add `?detail=ultra` (or any other level) to the address to choose one yourself. Sharpness drops a little on its own if frames run long.

## How it is put together

Built with [Three.js](https://threejs.org), TypeScript and Vite. The plants are generated in code and textured with public domain photographs, listed in `public/textures/CREDITS.md`.

- `src/world/terrain.ts` decides the height of the ground, where paths run and which variety grows where. It exists in TypeScript and GLSL, and the two must match. Flower colours are the `ROSES` and `ACCENTS` lists.
- `src/plants/rose.ts` builds a bloom petal by petal, plus leaves, canes and thorns. `emperor.ts` is the large red rose, and `bush.ts` and `arch.ts` assemble them. `tulip.ts`, `lavender.ts` and `src/world/daisies.ts` are the other flowers.
- `src/plants/beds.ts` plants the field around the visitor. Near bushes are models at several levels of detail; far ones are cards photographed from the same models by `impostor.ts`.
- `src/shaders/common.ts` holds the light, haze, wind and film response that every material shares.
- `src/world/sky.ts` projects the photographed sky, which also lights the plants and colours the haze.
- `src/camera-pass.ts` is the camera used at the two higher levels.
- `src/quality.ts` defines the levels. `src/garden.ts` puts the scene together.
- `src/visitor.ts` handles walking and looking.
- `tools/build-textures.mjs` makes the files in `public/textures` from the original scans.
