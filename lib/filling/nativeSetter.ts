/**
 * Native prototype setters + bubbling events for React/Vue/Angular controlled inputs.
 * Guards against self-triggered MutationObserver loops and trusted-input learning listeners.
 */

let extensionWriteDepth = 0;

export function isExtensionWriting(): boolean {
  return extensionWriteDepth > 0;
}

export function withExtensionWriteGuard<T>(fn: () => T): T {
  extensionWriteDepth += 1;
  try {
    return fn();
  } finally {
    // Keep guard slightly beyond synchronous dispatch handlers
    extensionWriteDepth = Math.max(0, extensionWriteDepth - 1);
  }
}

export function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): boolean {
  return withExtensionWriteGuard(() => {
    try {
      const proto =
        el instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLSelectElement.prototype;

      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(el, value);
      } else {
        el.value = value;
      }

      dispatchInputAndChange(el, value);
      return true;
    } catch {
      return false;
    }
  });
}

export function setNativeChecked(el: HTMLInputElement, checked: boolean): boolean {
  return withExtensionWriteGuard(() => {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(el, checked);
      } else {
        el.checked = checked;
      }
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return true;
    } catch {
      return false;
    }
  });
}

function dispatchInputAndChange(el: Element, value: string): void {
  let inputEvt: Event;
  try {
    inputEvt = new InputEvent('input', {
      bubbles: true,
      composed: true,
      data: value,
      inputType: 'insertText',
    });
  } catch {
    inputEvt = new Event('input', { bubbles: true, composed: true });
  }
  el.dispatchEvent(inputEvt);
  el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}
