/**
 * Un modulo diverso da com'era all'apertura: uscendo si perderebbe qualcosa. Si confronta ciò che
 * si salva: gli spazi intorno a un testo non contano, e un campo che manca vale come vuoto.
 */

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const plain = (value: unknown) => (typeof value === 'string' ? value.trim() : (value ?? ''));

function same(a: unknown, b: unknown): boolean {
  if (!isFields(a) || !isFields(b)) return plain(a) === plain(b);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
}

export function formChanged<Form extends object>(opened: Form, current: Form): boolean {
  return !same(opened, current);
}
