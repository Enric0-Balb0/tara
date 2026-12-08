import { beforeEach, describe, expect, it, vi } from 'vitest';

import { shareDayImage } from './shareDayImage';

const { captureRef, shareAsync, isAvailableAsync } = vi.hoisted(() => ({
  captureRef: vi.fn(async (..._args: unknown[]) => 'file:///cache/giornata.png'),
  shareAsync: vi.fn(async (..._args: unknown[]) => {}),
  isAvailableAsync: vi.fn(async () => true),
}));

vi.mock('react-native-view-shot', () => ({ captureRef }));
vi.mock('expo-sharing', () => ({ isAvailableAsync, shareAsync }));

const target = { current: {} } as never;

describe('shareDayImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAvailableAsync.mockResolvedValue(true);
  });

  it('cattura un PNG e apre il foglio di condivisione con il titolo del giorno', async () => {
    await shareDayImage(target, '2026-12-05');
    expect(captureRef).toHaveBeenCalledWith(target, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    });
    expect(shareAsync).toHaveBeenCalledWith('file:///cache/giornata.png', {
      mimeType: 'image/png',
      dialogTitle: 'Giornata del 2026-12-05',
      UTI: 'public.png',
    });
  });

  it('non cattura se la vista non è pronta', async () => {
    await expect(shareDayImage({ current: null }, '2026-12-05')).rejects.toThrow('non pronta');
    expect(captureRef).not.toHaveBeenCalled();
  });

  it('non cattura se la condivisione non è disponibile', async () => {
    isAvailableAsync.mockResolvedValue(false);
    await expect(shareDayImage(target, '2026-12-05')).rejects.toThrow('non disponibile');
    expect(captureRef).not.toHaveBeenCalled();
  });

  it('non cattura se il giorno è cambiato durante il caricamento', async () => {
    await expect(shareDayImage(target, '2026-12-05', () => false)).rejects.toThrow('cambiato');
    expect(captureRef).not.toHaveBeenCalled();
  });
});
