# WebGPU ripple

Real-time water waves that bounce off the text you type.

[![Ripples spreading on dark water](demo/public/share.png)](https://kdingn.github.io/webgpu-ripple/)

**[Open the demo](https://kdingn.github.io/webgpu-ripple/)**

The waves are solved with [eWave](https://jerrytessendorf.blogspot.com/2015/03/ewave-using-exponential-solver-on-iwave.html), extended with surface tension, viscosity, and reflection at obstacles. The simulation currently runs on the CPU; a WebGPU version is planned.

## Run locally

Requires Node.js 26.

```sh
npm install
npm run dev
```

## Docs (Japanese)

- [Ripple physics and choice of model](docs/ripple-physics.md)
- [Derivation of the eWave update](docs/ewave.md)
