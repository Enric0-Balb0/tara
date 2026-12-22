import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSettingController, SAVE_DELAY_MS } from './settingController';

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
  const write = vi.fn<(userId: string, avatar: string) => void>();
  /** Come il nome che si sta scrivendo. */
  const type = (avatar: string) =>
    controller.saveLater(
      (current) => ({ ...current, avatar }),
      async (userId) => {
        write(userId, avatar);
        if (state.broken) {
          state.broken = false;
          throw new Error('disco pieno');
        }
        store.set(userId, { ...store.get(userId), avatar });
      },
    );
  return { controller, store, state, errors, onChange, read, change, type, write };
}

describe('testo che si sta scrivendo', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('si vede subito e si salva una volta, quando si smette', async () => {
    const { controller, type, write } = setup({ [A]: {} });
    void controller.setUser(A);
    for (const text of ['M', 'Ma', 'Mar']) {
      type(text);
      expect(controller.value()).toEqual({ avatar: text });
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    }
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write.mock.calls).toEqual([[A, 'Mar']]);
  });

  it('lasciando il campo, la schermata o l’app si salva subito, e una volta sola', async () => {
    const { controller, store, type, write } = setup({ [A]: {} });
    void controller.setUser(A);
    type('Marco');
    await controller.flush();
    expect(store.get(A)).toEqual({ avatar: 'Marco' });
    await controller.flush();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('una rilettura nell’attesa salva prima il testo, e non lo copre', async () => {
    const { controller, store, type } = setup({ [A]: { avatar: 'prima' } });
    void controller.setUser(A);
    type('Marco');
    await controller.refresh();
    expect(controller.value()).toEqual({ avatar: 'Marco' });
    expect(store.get(A)).toEqual({ avatar: 'Marco' });
  });

  it('una rilettura non rimette il testo di prima se intanto si scrive ancora', async () => {
    const { controller, store, type } = setup({ [A]: { theme: 'chiaro' } });
    void controller.setUser(A);
    type('Enrico');
    const reading = controller.refresh();
    type('Enrico B');
    store.set(A, { ...store.get(A), theme: 'scuro' });
    await reading;
    expect(store.get(A)).toEqual({ theme: 'scuro', avatar: 'Enrico B' });
    expect(controller.value()).toEqual({ theme: 'scuro', avatar: 'Enrico B' });
  });

  it('un’uscita non voluta salva il testo in attesa, per chi l’ha scritto', async () => {
    const { controller, store, type } = setup({ [A]: {} });
    void controller.setUser(A);
    type('Marco');
    void controller.setUser(undefined);
    expect(controller.value()).toEqual({});
    await controller.flush();
    expect(store.get(A)).toEqual({ avatar: 'Marco' });
  });

  it('se cambia l’account il testo va a chi l’ha scritto', async () => {
    const { controller, store, type } = setup({ [A]: {}, [B]: { avatar: 'suo' } });
    void controller.setUser(A);
    type('Marco');
    void controller.setUser(B);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(store.get(A)).toEqual({ avatar: 'Marco' });
    expect(store.get(B)).toEqual({ avatar: 'suo' });
    expect(controller.value()).toEqual({ avatar: 'suo' });
  });

  it('un’altra scelta fallita nell’attesa non cancella il testo; se fallisce lui si rilegge', async () => {
    const { controller, state, change, type, errors } = setup({ [A]: { avatar: 'prima' } });
    void controller.setUser(A);
    state.broken = true;
    const chosen = change({ theme: 'dark' });
    type('Marco');
    await chosen;
    expect(controller.value()).toMatchObject({ avatar: 'Marco' });
    state.broken = true;
    await controller.flush();
    expect(errors).toEqual(['write', 'write']);
    expect(controller.value()).toEqual({ avatar: 'prima' });
  });

  it('senza utente non scrive', async () => {
    const { controller, type, write } = setup();
    type('Marco');
    await controller.flush();
    expect(write).not.toHaveBeenCalled();
    expect(controller.value()).toEqual({});
  });
});

describe('controller di una impostazione', () => {
  it('con una lettura sincrona il valore c’è subito, senza passare dai predefiniti dopo', () => {
    const { controller, onChange } = setup({ [A]: { theme: 'light' } });
    void controller.setUser(A);
    expect(controller.value()).toEqual({ theme: 'light' });
    expect(onChange).toHaveBeenLastCalledWith({ theme: 'light' });
  });

  it('dopo la prima schermata rilegge senza fermarla', async () => {
    const read = vi.fn(() => 'primo');
    const reread = vi.fn(async () => 'riletto');
    const shown: string[] = [];
    const controller = createSettingController<string>({
      empty: 'vuoto',
      read,
      reread,
      onChange: (value) => shown.push(value),
      onError: vi.fn(),
    });
    void controller.setUser(A);
    expect(controller.value()).toBe('primo');
    await controller.refresh();
    expect(controller.value()).toBe('riletto');
    // Anche dopo una scrittura fallita.
    await controller.save(
      () => 'scelto',
      () => Promise.reject(new Error('occupato')),
    );
    expect(shown).toEqual(['vuoto', 'primo', 'riletto', 'scelto', 'riletto']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  describe('una scelta fatta mentre si rilegge', () => {
    /** `reread` resta in attesa finché non la si lascia andare. */
    function slow(saved: Prefs) {
      const store = { ...saved };
      const release: (() => void)[] = [];
      const reread = vi.fn(async (): Promise<Prefs> => {
        const seen = { ...store };
        await new Promise<void>((resolve) => release.push(resolve));
        return seen;
      });
      const controller = createSettingController<Prefs>({
        empty: {},
        read: () => ({ ...store }),
        reread,
        onChange: vi.fn(),
        onError: vi.fn(),
      });
      void controller.setUser(A);
      return { store, release, reread, controller };
    }
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('non lascia a video quello di prima: si rilegge ancora', async () => {
      const { store, release, reread, controller } = slow({ theme: 'chiaro' });
      store.theme = 'scuro';
      const refreshed = controller.refresh();
      await tick();
      void controller.save(
        (current) => ({ ...current, avatar: 'b' }),
        async () => void (store.avatar = 'b'),
      );
      release.shift()?.();
      await tick();
      release.shift()?.();
      await refreshed;
      expect(controller.value()).toEqual({ theme: 'scuro', avatar: 'b' });
      expect(reread).toHaveBeenCalledTimes(2);
    });

    it('vale anche dopo una scrittura fallita', async () => {
      const { store, release, controller } = slow({ theme: 'chiaro' });
      void controller.save(
        (current) => ({ ...current, theme: 'scuro' }),
        () => Promise.reject(new Error('occupato')),
      );
      await tick();
      const saved = controller.save(
        (current) => ({ ...current, avatar: 'b' }),
        async () => void (store.avatar = 'b'),
      );
      release.shift()?.();
      await tick();
      release.shift()?.();
      await saved;
      expect(controller.value()).toEqual({ theme: 'chiaro', avatar: 'b' });
    });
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
