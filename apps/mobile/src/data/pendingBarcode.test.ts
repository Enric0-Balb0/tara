import { describe, expect, it } from 'vitest';

import { setPendingBarcode, takePendingBarcode } from './pendingBarcode';

describe('pendingBarcode: il codice letto per il form del nuovo alimento', () => {
  it('si consegna una sola volta', () => {
    expect(takePendingBarcode()).toBeNull();
    setPendingBarcode('3017620422003');
    expect(takePendingBarcode()).toBe('3017620422003');
    expect(takePendingBarcode()).toBeNull();
  });

  it('un nuovo codice sostituisce il precedente', () => {
    setPendingBarcode('3017620422003');
    setPendingBarcode('96385074');
    expect(takePendingBarcode()).toBe('96385074');
  });
});
