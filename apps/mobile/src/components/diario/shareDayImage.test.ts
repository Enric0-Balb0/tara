import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dayImageFileName, shareDayImage } from './shareDayImage';

const { captureRef, shareAsync, isAvailableAsync, files, sharedFile, failMove, FakeFile } =
  vi.hoisted(() => {
    const files = new Set<string>();
    const failMove = { value: false };
    class FakeFile {
      constructor(public uri: string) {}
      get exists() {
        return files.has(this.uri);
      }
      delete() {
        files.delete(this.uri);
      }
      move(to: FakeFile) {
        if (failMove.value) throw new Error('move non riuscito');
        if (files.has(to.uri)) throw new Error('destinazione esistente');
        files.delete(this.uri);
        files.add(to.uri);
        this.uri = to.uri;
      }
    }
    const temporary = 'file:///cache/ReactNative-snapshot-image1.png';
    return {
      files,
      failMove,
      FakeFile,
      captureRef: vi.fn(async (..._args: unknown[]) => {
        files.add(temporary);
        return temporary;
      }),
      shareAsync: vi.fn(async (..._args: unknown[]) => {}),
      isAvailableAsync: vi.fn(async () => true),
      sharedFile: vi.fn((name: string) => new FakeFile(`file:///cache/tara-share/${name}`)),
    };
  });

vi.mock('react-native-view-shot', () => ({ captureRef }));
vi.mock('expo-sharing', () => ({ isAvailableAsync, shareAsync }));
vi.mock('expo-file-system', () => ({ File: FakeFile }));
vi.mock('@/data/sharedFilesPorts', () => ({ sharedFile }));

const target = { current: {} } as never;
const shared = 'file:///cache/tara-share/giornata-2026-12-05.png';

describe('shareDayImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    files.clear();
    failMove.value = false;
    isAvailableAsync.mockResolvedValue(true);
  });

  it('cattura un PNG, lo sposta in tara-share e apre il foglio di condivisione', async () => {
    await shareDayImage(target, '2026-12-05');
    expect(captureRef).toHaveBeenCalledWith(target, {
      format: 'png',
      quality: 1,
      result: 'tmpfile',
    });
    expect(sharedFile).toHaveBeenCalledWith('giornata-2026-12-05.png');
    expect([...files]).toEqual([shared]);
    expect(shareAsync).toHaveBeenCalledWith(shared, {
      mimeType: 'image/png',
      dialogTitle: 'Giornata del 2026-12-05',
      UTI: 'public.png',
    });
  });

  it('sostituisce il PNG dello stesso giorno condiviso prima', async () => {
    files.add(shared);
    await shareDayImage(target, '2026-12-05');
    expect([...files]).toEqual([shared]);
    expect(shareAsync).toHaveBeenCalledOnce();
  });

  it('se lo spostamento fallisce cancella il file temporaneo e non condivide', async () => {
    failMove.value = true;
    await expect(shareDayImage(target, '2026-12-05')).rejects.toThrow('move non riuscito');
    expect(files.size).toBe(0);
    expect(shareAsync).not.toHaveBeenCalled();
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

  it('dà al file un nome senza percorsi', () => {
    expect(dayImageFileName('2026-12-05')).toBe('giornata-2026-12-05.png');
  });
});
