const CONTROL = "button, input, a, [role='menu'], [role='dialog'], [role='menuitem']";

/** A press on empty titlebar space: window chrome that moves the window, not a control in the bar. */
export function isWindowChromePress(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  return !!el?.closest(".titlebar") && !el.closest(CONTROL);
}
