[![WebGPU ripple](docs/banner.png)](https://kdingn.github.io/webgpu-ripple/)

A TypeScript library that simulates water ripples in real time. **[Open the demo](https://kdingn.github.io/webgpu-ripple/)**

## How it works

Linear water waves, including surface tension and viscosity, are solved in spectral space with an FFT. Each wavenumber is advanced exactly in time, based on eWave [1]. Near obstacles, a polynomial approximation handles the reflections.

The demo computes and draws the waves on a 512 × 512 grid with WebGPU. Browsers without WebGPU use a 256 × 256 grid on the CPU.

[1] J. Tessendorf, "eWave: Using an Exponential Solver on the iWave Problem," Technical Note, Clemson University, 2014. [link](https://jerrytessendorf.blogspot.com/2015/03/ewave-using-exponential-solver-on-iwave.html)

The derivation is in [docs/ewave.md](docs/ewave.md) (Japanese).

## Install

```sh
npm install github:kdingn/webgpu-ripple
```

The package contains TypeScript source, so use it with a bundler such as Vite, and turn on `allowImportingTsExtensions` in `tsconfig.json` (already on in Vite templates).

## Usage

```ts
import { RippleSim, TIME_STEP } from "webgpu-ripple";

const size = 256; // power of two
const sim = new RippleSim({ gridWidth: size, gridHeight: size });

sim.addDrop(160, 128); // position in cells

setInterval(() => {
  sim.step();
  draw(sim.heights); // surface height [m] of each cell, row by row
}, 1000 * TIME_STEP);
```

`draw` is your own rendering code. To add an obstacle, pass the distance from each cell to its edge, in cells and negative inside:

```ts
// A circle of radius 20 at (90, 128)
const distance = Float64Array.from({ length: size * size }, (_, cell) =>
  Math.hypot((cell % size) - 90, Math.floor(cell / size) - 128) - 20,
);
sim.setObstacle(distance);
```

## License

[MIT](LICENSE)
