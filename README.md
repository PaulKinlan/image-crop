# Image Crop

Privacy-first browser image cropper built with Preact, TypeScript, and Custom Elements. All image decoding, panning, zooming, cropping, and exporting runs locally in your browser with zero server uploads.

## Features

- **Flexible image input**: Choose via file picker, drag-and-drop onto the stage, or paste directly from the clipboard (`Ctrl+V` / `Cmd+V`). Supports PNG, JPEG, WebP, GIF, AVIF, and SVG.
- **Interactive pan & zoom**: Drag with mouse or touch, pinch-to-zoom on touchscreens or trackpads, scroll to zoom around the cursor, or use toolbar controls (`−`, `+`, `Fit`).
- **Keyboard accessible**: Focus the canvas stage and use Arrow keys (`Shift` for larger steps) to pan, `+`/`-` to zoom, and `0` to reset framing.
- **Aspect ratios & export formats**: Crop to `1:1` (Square), `4:3`, `3:4`, `16:9`, `3:2`, or `Original` aspect ratio, and download as PNG, JPEG, or WebP.

## Requirements

- Node.js `>= 20` (tested on Node 25)
- npm

## Development

```sh
npm ci
npm run dev
```

## Scripts

- `npm run dev` — Start the Vite development server
- `npm run build` — Build the production bundle into `build/`
- `npm run preview` — Preview the production build locally
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run lint` — Run ESLint checks
- `npm test` — Run automated Vitest suite
