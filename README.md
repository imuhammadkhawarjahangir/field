# Field

A rose garden in the browser that you can walk through. The field has no edges: paths, hills and drifts of colour are worked out from your position as you go.

## Run it

```sh
npm install
npm run dev      # development server
npm run build    # type-check and build into dist/
npm run preview  # serve the built site
```

## Getting around

| | Mouse and keyboard | Touch |
| --- | --- | --- |
| Walk | W A S D, or up and down arrows | Drag on the left side |
| Look | Mouse, or left and right arrows | Drag on the right side |
| Hurry | Hold Shift | |
| Stop | Esc | Stop button |

## How it is put together

Built with [Three.js](https://threejs.org), TypeScript and Vite. Nothing is modelled by hand or downloaded: every rose, leaf and arch is generated in code.

- `src/world/terrain.ts` decides the height of the ground, where paths run and which variety grows where. It exists in TypeScript and GLSL, and the two must match. Rose colours are the `VARIETIES` list.
- `src/plants/rose.ts` builds a bloom petal by petal, plus leaves and canes. `bush.ts` and `arch.ts` assemble them.
- `src/plants/beds.ts` plants the field around the visitor. Near bushes are models at three levels of detail; far ones are cards photographed from the same models by `impostor.ts`.
- `src/shaders/common.ts` holds the light, haze and wind that every material shares.
- `src/garden.ts` sets up the scene and the quality tiers for desktops, integrated graphics and phones.
- `src/visitor.ts` handles walking and looking.
