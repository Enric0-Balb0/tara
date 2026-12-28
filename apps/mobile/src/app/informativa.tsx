import { PolicyDocument } from '@/components/profilo/PolicyDocument';

/**
 * L'informativa dentro Tara, da Privacy e consensi (RNF-09a). Senza consenso la stessa pagina è
 * `leggi-informativa.tsx`: expo-router non ammette la stessa route in due gruppi, e con una sola
 * route per entrambi una revoca arrivata da un altro telefono lascerebbe qui invece di riportare
 * al consenso.
 */
export default function PolicyScreen() {
  return <PolicyDocument />;
}
