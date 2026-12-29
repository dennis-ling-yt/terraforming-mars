import assert from 'node:assert/strict';
import {test} from 'node:test';
import {c} from '../src/design.ts';
import {native, screen} from './draw.ts';
import {app, here, home, waiting} from './nextGameApp.ts';

for (const width of [375, 440]) {
  test('Next game keeps a visible disabled label while checking at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale: 1.5});
    const {open, submit, run, take, reply, button, press, text} = await app(t);
    await open();
    const move = await submit();
    await run(() => move.reply(waiting));
    take('/changes');
    await reply('/home', home);
    const action = button('Next game');
    for (const checking of [false, true]) {
      if (checking) await press(action);
      assert.equal(button('Next game'), action);
      const {style} = native(action);
      assert.equal(style.minHeight, 51);
      assert.equal(style.alignSelf, 'flex-end');
      assert.equal(style.backgroundColor, checking ? c.raised : c.cyan);
      assert.equal(text(action), 'Next game');
      assert.equal(native(action.firstElementChild!).style.color, checking ? c.muted : c.ink);
      assert.equal(action.lastElementChild?.getAttribute('data-icon'), 'arrow-forward');
      assert.equal(Reflect.get(native(action), 'disabled'), checking);
    }
    await reply('/home', {...home, games: [here]});
  });
}
