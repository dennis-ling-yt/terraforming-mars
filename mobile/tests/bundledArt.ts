import type {TestContext} from 'node:test';

// The session tests interact with painted cards. Card layout tests drive delayed callbacks separately.
export async function bundledArt(t: TestContext) {
  const {Image} = await import('react-native');
  Object.assign(Image, {resolveAssetSource: (source: string) => ({uri: 'file:///Games.app/assets/' + source + '.png'})});
  const proto = window.HTMLElement.prototype;
  const bounds = proto.getBoundingClientRect;

  // A mock would log every call together with its element, and so keep each closed screen.
  proto.getBoundingClientRect = function(this: HTMLElement) {
    const rect = bounds.call(this);
    if (this.querySelector('[data-id^="details."]')) rect.height = 120;
    return rect;
  };
  t.after(() => {
    Reflect.deleteProperty(Image, 'resolveAssetSource');
    proto.getBoundingClientRect = bounds;
  });
}
