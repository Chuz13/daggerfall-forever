---
name: dff-performance-gate
description: Pre-implementation Performance Impact Gate, Impact Estimate template, hot-path GPU/CPU/DOM/Boot guardrails, profiling probes, and regression thresholds for Daggerfall Forever.
---

# Performance Budget, Guardrails & Impact Gate

**Philosophy**: Intentional, proportional load for an explicitly approved expensive feature is acceptable; accidental regressions, frame drops, GC stutters, or unbudgeted hot-path bloat are NEVER acceptable.

---

## 1. Pre-Implementation Impact Gate (Ask Before Coding)
Before implementing any requested feature or change that can noticeably affect frame time, stutters (1% low / worst frame), memory/VRAM, or boot/save-load time, evaluate its expected impact and act by tier:

- **`Negligible`** (<0.1 ms/frame, zero extra passes/GC/boot cost): proceed without interrupting.
- **`Low`** (~0.1–0.5 ms/frame or minor one-time load cost): note briefly in one line and proceed unless it risks stutters.
- **`Medium`** (~0.5–2.0 ms/frame, noticeable extra draw calls / shadow casters / shader ALU / CPU sim, or >100 ms load increase): **STOP before editing**, present a concise **Performance Impact Estimate**, and wait for the lead's decision.
- **`High`** (>2 ms/frame, new full-screen or shadow pass, heavy per-frame CPU work, stutter risk, or significant VRAM/boot regression): **HARD STOP before editing**, present the estimate + cheaper/tiered alternatives, and require explicit approval.

*(Skip the pause only if the user already explicitly accepted the cost in the same request.)*

### Impact Estimate Format (Concise, Concrete)
1. **Tier & Cost**: estimated impact (`Low` / `Medium` / `High`, approximate ms/frame or % FPS / load ms).
2. **Bottleneck Domain**: CPU main thread / GPU fragment (fillrate) / GPU draw calls & state / GC & stutter spikes / VRAM / Boot or Save load.
3. **Worst-Case Scene**: where it hurts most (e.g., dense city at night with rain/lights, wilderness with far trees, crowded dungeon).
4. **Options**:
   - **(A)** Full version as requested
   - **(B)** Cheaper / budgeted / amortized alternative (noting the visual/gameplay trade-off)
   - **(C)** Gated by setting tier (`Off / Medium / High`) or strict distance/count cap

---

## 2. Hot-Path Engineering Guardrails (Mandatory Invariants)
- **GPU / WebGL2**: Never introduce GL sync stalls (`gl.finish`, `gl.readPixels`, `gl.getParameter`, `gl.getError`) in per-frame paths. Guard optional/expensive shader paths with early-outs or distance cutoffs. Batch draws and reuse pooled GPU buffers (`bufferSubData`) instead of per-frame buffer reallocations or unbatched draw-call loops.
- **CPU & Zero-GC Frame Loops**: Avoid per-frame heap allocations in render/update loops (`src/render/`, scene `tick`/`frame`, AI/collision) — reuse dedicated non-aliasing scratch vectors/arrays/pools, avoid `.map`/`.filter`/closures/`JSON`/`URLSearchParams` or `[...a, ...b]` spreads per frame. Never run uncached O(N)/O(N^2) scans every frame; use dirty flags, spatial/frustum/distance culling, or amortized/throttled updates.
- **DOM & UI**: Never mutate DOM or trigger layout reads (`getBoundingClientRect`, `offsetWidth`, `innerHTML`) on every frame; gate HUD updates with dirty checks so unchanged values do zero DOM work.
- **Streaming, Boot & Saves**: Preserve dynamic "Doors" boot isolation in `src/main.js` (no static imports of heavy scenes/subsystems on boot). Respect frame-slice budgets (`src/systems/buildBreather.js`) during streaming/generation so work never causes multi-frame hitches. Keep boot and save-load I/O parallelized and cached.
- **Caps & Scalability**: Any new visual effect, light source, particle/prop layer, or simulation loop with `Medium`/`High` cost must enforce hard caps (count, distance, update budget) and, where appropriate, expose a quality tier or toggle via the Settings Contract (`dff-settings-contract`).

---

## 3. Performance Verification & Blocking Thresholds
- Always audit the diff for hot-path allocations, GL state/draw count growth, unguarded shader math, and DOM churn before concluding.
- For non-trivial render, simulation, streaming, or boot changes, **always recommend** running an A/B check with the repo's probes:
  - `npm run perf` / `tools/perfProbe.mjs` with `HEADED=1 ARENA2_PATH=D:\Games\DFO\DaggerfallGameFiles\arena2` for real GPU numbers
  - `tools/frameProbe.mjs` + `tools/frameAb.mjs` for WebGL call census, CPU, and heap allocation diffs
  - **Do not launch headed probes unprompted.**
- Treat any unapproved regression beyond these thresholds as a **blocking issue** to fix or escalate to "13" before finalizing:
  - **>5% avg FPS drop** (or **>1 ms** frame time increase)
  - **>20% worst-frame stutter spike**
  - **>10% draw-call / state-bind jump**
  - **Sustained per-frame heap churn**

