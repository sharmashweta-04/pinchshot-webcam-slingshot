# PinchShot — Webcam Slingshot Game

A desktop browser slingshot game controlled by webcam hand-pinch gestures (via MediaPipe Tasks Vision) or mouse drag, with Matter.js rigid-body physics rendered on a full-window HTML5 Canvas over a mirrored webcam backdrop.

## Setup & Run

### Prerequisites
- Node.js 20+ and npm
- A desktop browser with webcam access (optional—mouse control always works)

### Install Dependencies
```bash
npm install
```

### Start Development Server
```bash
npm run dev
```
Open the printed local URL (by default `http://localhost:5173/`) in your browser.

### Production Build & Preview
```bash
npm run build
npm run preview
```

## Controls
- **Hand (Webcam)**: Click **Enable Camera**, allow webcam access, pinch your thumb and index finger within the dashed ring around the orb, pull back (up to 150 px), and open your fingers to launch.
- **Mouse**: Click **Play with Mouse** (or drag the orb at any time), pull back, and release to launch.
- **HUD**: Track Level, Score, Shots Left, Targets Left, **Restart**, **Sound: On/Off**, and **Debug: On/Off** (toggles the 21-landmark hand skeleton and pinch-ratio overlay).

## Project Structure
- `src/camera.ts` — Webcam stream lifecycle, permission/error states, and mirrored cover-fit coordinate transforms
- `src/handTracker.ts` — MediaPipe `HandLandmarker` (`VIDEO` mode, 1 hand)
- `src/pinchDetector.ts` — Scale-invariant pinch ratio (`d(4,8) / d(0,9)`), hysteresis (`< 0.35` / `> 0.50`), adaptive smoothing, and 300 ms hand-lost hold
- `src/input.ts` — Unified pointer interface shared by mouse and hand pinch
- `src/slingshot.ts` — Grab radius (80 px), pull clamping (150 px), short-pull cancel, trajectory preview, and 4-shot reload logic
- `src/physics.ts` — Fixed-timestep (`1000/60` ms) Matter.js world, impact-threshold breakage, and off-screen pruning
- `src/levels.ts` — Three progressive levels (*Timber Gate*, *Twin Pillars*, *Citadel Keep*)
- `src/renderer.ts` — Full-window DPR-aware canvas rendering, original art, particles, and optional debug overlay
- `src/audio.ts` — Synthesized Web Audio API sound effects
- `src/ui.ts` — Start screen, HUD, status pills, and win/lose/completion overlays
- `src/gameState.ts` — Level progression, scoring, and win/lose evaluation
- `src/main.ts` — Application entry point and main loop
