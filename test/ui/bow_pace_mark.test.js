import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PACE_MARK_RADIUS_LEAST,
  paceMarkLayout,
  paceMarkSide,
  paintBowPaceMark,
} from '../../src/ui/bowPaceMark.js';

function fakePart() {
  return {
    attrs: {},
    style: { display: '' },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
}

test('paceMarkLayout hides when shot is whole and scales radius with view height', () => {
  assert.deepEqual(paceMarkLayout({ stacks: 0, filled: 1 }, 900), { shown: false, radius: 0, filled: 1, pips: 0 });
  assert.deepEqual(paceMarkLayout({ stacks: 2, filled: 1 }, 900), { shown: false, radius: 0, filled: 1, pips: 0 });

  const small = paceMarkLayout({ stacks: 2, filled: 0.4 }, 200);
  assert.equal(small.shown, true);
  assert.equal(small.radius, PACE_MARK_RADIUS_LEAST);
  assert.equal(small.pips, 2);

  const large = paceMarkLayout({ stacks: 9, filled: 0.5 }, 1000);
  assert.equal(large.radius, 30);
  assert.equal(large.pips, 4);
});

test('paintBowPaceMark avoids redundant display writes when already hidden', () => {
  const parts = {
    root: fakePart(),
    track: fakePart(),
    arc: fakePart(),
    pips: [fakePart(), fakePart(), fakePart(), fakePart()],
  };
  parts.root.style.display = 'none';
  let writes = 0;
  Object.defineProperty(parts.root.style, 'display', {
    get() { return 'none'; },
    set() { writes++; },
  });
  paintBowPaceMark(parts, { shown: false, radius: 0, filled: 1, pips: 0 });
  assert.equal(writes, 0);
});

test('paintBowPaceMark draws arc and exact number of pips when shown', () => {
  const parts = {
    root: fakePart(),
    track: fakePart(),
    arc: fakePart(),
    pips: [fakePart(), fakePart(), fakePart(), fakePart()],
  };
  const layout = { shown: true, radius: 20, filled: 0.5, pips: 2 };
  paintBowPaceMark(parts, layout);
  assert.equal(parts.root.style.display, 'block');
  assert.equal(parts.root.attrs.width, String(paceMarkSide(20)));
  assert.ok(parts.arc.attrs['stroke-dasharray']);
  assert.deepEqual(
    parts.pips.map((p) => p.style.display),
    ['inline', 'inline', 'none', 'none'],
  );
});
