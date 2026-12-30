import assert from 'node:assert/strict';

// Inspect the actual native control and decorative arrow, not a class name alone.
export async function assertNativeSelect(locator) {
  await locator.waitFor({ state: 'visible' });
  const m = await locator.evaluate(select => {
    const css = getComputedStyle(select), arrow = select.nextElementSibling;
    const box = select.getBoundingClientRect(), a = arrow?.getBoundingClientRect();
    const n = value => parseFloat(value) || 0;
    const text = select.selectedOptions[0]?.textContent?.trim() || '';
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    return { tag: select.tagName, id: select.id, appearance: css.appearance, cursor: css.cursor,
      nativeOptions: select.options.length, disabled: select.disabled,
      arrow: arrow && a ? { hidden: arrow.getAttribute('aria-hidden'), pointer: getComputedStyle(arrow).pointerEvents,
        inside: a.left >= box.left && a.right <= box.right && a.top >= box.top && a.bottom <= box.bottom,
        width: a.width, room: box.right - n(css.paddingRight) <= a.left + 1 } : null,
      text, textWidth: canvas.measureText(text).width,
      available: box.width - n(css.paddingLeft) - n(css.paddingRight) - n(css.borderLeftWidth) - n(css.borderRightWidth) };
  });
  assert(m.tag === 'SELECT' && m.nativeOptions > 1 && m.appearance === 'none', `${m.id}: must remain native SELECT with Erra appearance (${m.appearance})`);
  assert(m.cursor === (m.disabled ? 'not-allowed' : 'pointer'), `${m.id}: misleading cursor ${m.cursor}`);
  assert(m.arrow?.hidden === 'true' && m.arrow.pointer === 'none' && m.arrow.inside && m.arrow.width >= 14 && m.arrow.room, `${m.id}: arrow must stay inside reserved space, decorative and non-intercepting`);
  assert(m.textWidth <= m.available + 1, `${m.id}: selected value clipped (${m.text}: ${m.textWidth} > ${m.available})`);
}
