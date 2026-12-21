import { describe, expect, it, vi } from 'vitest';

import { createSettingController } from './settingController';

const A = 'utente-a';
const B = 'utente-b';

interface Prefs {
  theme?: string;
  avatar?: string;
}

/** Un archivio in memoria con lettura sincrona; `broken` fa fallire la prossima scrittura. */
function setup(saved: Record<string, Prefs> = {}) {
  const store = new Map(Object.entries(saved));
  const state = { broken: false };
  const errors: string[] = [];
  const onChange = vi.fn<(value: Prefs) => void>();
  const read = vi.fn((userId: string): Prefs | Promise<Prefs> => store.get(userId) ?? {});
  const controller = createSettingController<Prefs>({
    empty: {},
    read,
    onChange,
    onError: (kind) => errors.push(kind),
  });
  const change = (patch: Prefs) =>
    controller.save(
      (current) => ({ ...current, ...patch }),
      async (userId) => {
        if (state.broken) {
          state.broken = false;
          throw new Error('disco pieno');
        }
        store.set(userId, { ...store.get(userId), ...patch });
      },
    );
  return { controller, store, state, errors, onChange, read, change };
}

describe('controller di una impostazione', () => {
  it('con una lettura sincrona il valore c’è subito, senza passare dai predefiniti dopo', () => {
    const { controller, onChange } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    expect(controller.value()).toEqual({ theme: 'light' });
    expect(onChange).toHaveBeenLastCalledWith({ theme: 'light' });
  });

  it('uscendo si torna ai predefiniti', () => {
    const { controller } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    void controller.setUser(undefined);
    expect(controller.value()).toEqual({});
  });

  it('una lettura sincrona che fallisce si segnala e lascia i predefiniti', () => {
    const { controller, read, errors } = setup();
    read.mockImplementationOnce(() => {
      throw new Error('disco');
    });
    void controller.setUser(A);
    expect(errors).toEqual(['read']);
    expect(controller.value()).toEqual({});
  });

  it('rilegge quando la sincronizzazione porta una scelta di un altro telefono', async () => {
    const { controller, store } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    store.set(A, { theme: 'dark' });
    await controller.refresh();
    expect(controller.value()).toEqual({ theme: 'dark' });
  });

  it('rileggere lo stesso valore non ridisegna l’app', async () => {
    const { controller, store, onChange } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    onChange.mockClear();
    store.set(A, { theme: 'light' });
    await controller.refresh();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('una rilettura aspetta le scritture in corso, e non copre la scelta appena fatta', async () => {
    const { controller, change } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    void change({ theme: 'dark' });
    const refreshed = controller.refresh();
    expect(controller.value()).toEqual({ theme: 'dark' });
    await refreshed;
    expect(controller.value()).toEqual({ theme: 'dark' });
  });

  it('una rilettura chiesta da un account non vale per quello dopo', async () => {
    const { controller, read, change } = setup({ [A]: { theme: 'light' }, [B]: {} });
    void controller.setUser(A);
    void change({ avatar: 'uovo' });
    const refreshed = controller.refresh();
    void controller.setUser(B);
    read.mockClear();
    await refreshed;
    expect(read).not.toHaveBeenCalled();
    expect(controller.value()).toEqual({});
  });

  it('senza utente non legge e non scrive', async () => {
    const { controller, read, change, store } = setup();
    await controller.refresh();
    await change({ theme: 'dark' });
    expect(read).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
    expect(controller.value()).toEqual({});
  });

  // Si salva un campo alla volta: la scrittura riuscita dopo non contiene quella fallita.
  it('se ne fallisce una in mezzo, alla fine mostra ciò che è salvato davvero', async () => {
    const { controller, state, change, errors } = setup({ [A]: {} });
    void controller.setUser(A);
    state.broken = true;
    void change({ theme: 'dark' });
    await change({ avatar: 'uovo' });
    expect(errors).toEqual(['write']);
    expect(controller.value()).toEqual({ avatar: 'uovo' });
  });
});
