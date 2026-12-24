import { describe, expect, it, vi } from 'vitest';

import { SPLASH_LIMIT_MS, splashGate } from './splashGate';

function setup() {
  const hide = vi.fn();
  const cancel = vi.fn();
  let limit: (() => void) | undefined;
  const later = vi.fn((run: () => void) => {
    limit = run;
    return cancel;
  });
  const gate = splashGate({ hide, later });
  return { hide, cancel, later, gate, expire: () => limit?.() };
}

describe('splashGate', () => {
  it('tiene la schermata di avvio finché la prima schermata non è disegnata', () => {
    const { hide, gate, later } = setup();
    expect(later).toHaveBeenCalledWith(expect.any(Function), SPLASH_LIMIT_MS);
    expect(hide).not.toHaveBeenCalled();
    gate.open();
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('la toglie una volta sola, anche se la schermata si ridisegna', () => {
    const { hide, cancel, gate } = setup();
    gate.open();
    gate.open();
    expect(hide).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('non la tiene mai per sempre: scaduto il limite si toglie da sola', () => {
    const { hide, gate, expire } = setup();
    expire();
    expect(hide).toHaveBeenCalledTimes(1);
    gate.open();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
