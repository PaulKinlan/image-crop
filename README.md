# Image Crop

Privacy-first browser image cropper built with Preact, TypeScript, Custom Elements, and Vite. All image decoding, panning, zooming, cropping, and exporting runs locally in your browser with zero server uploads.

- **Live site:** [https://crop.plus/](https://crop.plus/)

## Features

- **Flexible image input:** Load images via file picker, drag-and-drop (`<file-drop>`), or clipboard paste (`Ctrl+V` / `Cmd+V`). Supports PNG, JPEG, WebP, GIF, AVIF, and SVG.
- **Interactive pan & zoom:** Drag with mouse or touch, pinch-to-zoom on touchscreens or trackpads, scroll to zoom around the cursor, or use toolbar controls (`−`, `+`, `Fit`).
- **Keyboard accessible:** Focus the canvas stage and use Arrow keys (`Shift` for larger steps) to pan, `+`/`-` to zoom, and `0` to reset framing.
- **Aspect ratios & export formats:** Crop to `1:1` (Square), `4:3`, `3:4`, `16:9`, `3:2`, or `Original` aspect ratio (`cropMath.ts`), preview live pixel dimensions, and download as PNG, JPEG, or WebP.

## Requirements

- Node.js `>= 20`
- npm

## Quick Start

```sh
npm ci
npm run dev
```

### Scripts

- `npm run dev` — Start the Vite development server
- `npm start` — Start the Vite development server bound to network host (`vite --host`)
- `npm run build` — Build the production bundle into `build/`
- `npm run preview` — Preview the production build locally
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run lint` — Run ESLint checks (`eslint .`)
- `npm run lint:fix` — Auto-fix ESLint issues (`eslint . --fix`)
- `npm test` — Run the Vitest suite (`vitest run`)

## Project Layout

- `index.html`, `src/index.tsx` — Entry HTML and Preact mount point
- `src/components/App/` — Main `App` component and custom elements (`CropOverlay`, `FileDrop`, `PinchZoom`)
- `src/lib/` — Pure crop/fit geometry (`cropMath.ts`), `PointerTracker`, and canvas/file helpers (`util.ts`)
- `tests/` — Vitest unit and DOM tests (`cropMath.test.ts`, `customElements.test.ts`, `utilAndApp.test.tsx`)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for Contributor License Agreement (CLA) and pull request guidelines.

## License

Licensed under the [Apache License 2.0](LICENSE).
