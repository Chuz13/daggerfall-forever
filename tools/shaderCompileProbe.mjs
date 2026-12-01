// Real WebGL2 shader compile & link smoke probe across classic, enhanced (EL_LANE),
// and classic-shadows lanes — including lazy snowTerrainFs, terrainClipFs, and airPass programs.
//
// Usage: node tools/shaderCompileProbe.mjs

import { createCheckLedger, startLiveSession } from './lib/liveE2e.mjs';

const session = await startLiveSession({ port: 5238, requireArena2: false });
const ledger = createCheckLedger();

try {
  const { page } = await session.openPage({ viewport: { width: 320, height: 200 } });
  const probeUrl = `${session.baseUrl}/__shader_probe.html`;
  await page.route(probeUrl, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html><body><canvas id="c" width="320" height="200"></canvas></body></html>',
    }),
  );
  await page.goto(probeUrl, { waitUntil: 'domcontentloaded' });
  console.log('Probe page loaded, compiling shaders...');

  const report = await page.evaluate(async () => {
    const [{ Renderer }, { EL_LANE }, { classicShadowLane }] = await Promise.all([
      import('/src/render/renderer.js'),
      import('/src/render/enhancedLighting.js'),
      import('/src/render/classicShadowLane.js'),
    ]);

    const canvas = document.getElementById('c');
    const r = new Renderer(canvas);
    const gl = r.gl;

    const extractProgram = (val) => {
      if (val instanceof WebGLProgram) return val;
      if (val?.program instanceof WebGLProgram) return val.program;
      if (val?.p instanceof WebGLProgram) return val.p;
      return null;
    };

    const checkGroup = (prefix, container) => {
      const items = [];
      if (!container) return items;
      for (const [k, val] of Object.entries(container)) {
        const prog = extractProgram(val);
        if (!prog) continue;
        const linked = gl.getProgramParameter(prog, gl.LINK_STATUS) === true;
        const info = linked ? '' : (gl.getProgramInfoLog(prog) || 'link failed');
        items.push({ name: `${prefix}.${k}`, linked, info: info.slice(0, 240) });
      }
      return items;
    };

    const results = [];

    // 1. Classic lane
    r.prepareTerrainSnow();
    r.prepareTerrainClip();
    results.push(...checkGroup('classic', r._worldSet));

    // 2. Enhanced lane (EL_LANE) + AirPass
    r.setLightingLane(EL_LANE);
    r.setAir(true);
    r.prepareTerrainSnow();
    r.prepareTerrainClip();
    results.push(...checkGroup('enhanced', r._worldSet));
    results.push(...checkGroup('enhanced.air', r._air?.programs));

    // 3. Classic Shadows lane
    r.setLightingLane(classicShadowLane());
    r.prepareTerrainSnow();
    r.prepareTerrainClip();
    results.push(...checkGroup('classic-shadows', r._worldSet));

    return { results, glError: gl.getError() };
  });

  for (const item of report.results) {
    ledger.check(item.name, item.linked, item.info);
  }
  ledger.check('WebGL2 gl.getError() === 0', report.glError === 0, `glError=${report.glError}`);
  ledger.check('No page errors', session.pageErrors.length === 0, session.pageErrors.join(' | '));
  ledger.check('No console errors', session.consoleErrors.length === 0, session.consoleErrors.join(' | '));
} finally {
  await session.close();
}

const s = ledger.summary();
console.log(`\nshaderCompileProbe verdict: ${s.passed}/${s.total} passed, ${s.failed} failed`);
process.exit(s.failed === 0 ? 0 : 1);
