/**
 * Categoria di un alimento (RF-05), da una tassonomia fissa: serve a raggruppare la Dispensa. Si
 * ricava dal nome, perché né il catalogo né un prodotto inserito a mano ne hanno una; chi usa
 * l'app può sceglierne un'altra (`pantryStore`). In italiano il nome comincia da ciò che
 * l'alimento è ("Yogurt alla fragola"), quindi vince ciò che si riconosce per primo, parola o
 * espressione ("burro di arachidi" non è un burro).
 */

import { searchKey } from './search';

export const FOOD_GROUPS = [
  { key: 'meat', label: 'Carne e salumi' },
  { key: 'fish', label: 'Pesce' },
  { key: 'eggs', label: 'Uova' },
  { key: 'dairy', label: 'Latte e formaggi' },
  { key: 'legumes', label: 'Legumi e soia' },
  { key: 'grains', label: 'Pane, pasta e cereali' },
  { key: 'vegetables', label: 'Verdure' },
  { key: 'fruit', label: 'Frutta' },
  { key: 'nuts', label: 'Frutta secca e semi' },
  { key: 'fats', label: 'Oli e condimenti' },
  { key: 'sweets', label: 'Dolci e snack' },
  { key: 'drinks', label: 'Bevande' },
  { key: 'ready', label: 'Piatti pronti' },
  { key: 'supplements', label: 'Integratori' },
  { key: 'other', label: 'Altro' },
] as const;

export type FoodGroup = (typeof FOOD_GROUPS)[number]['key'];

const KEYS: ReadonlySet<string> = new Set(FOOD_GROUPS.map(({ key }) => key));

export function isFoodGroup(value: unknown): value is FoodGroup {
  return typeof value === 'string' && KEYS.has(value);
}

export function foodGroupLabel(group: FoodGroup): string {
  return FOOD_GROUPS.find(({ key }) => key === group)?.label ?? 'Altro';
}

/** Parole che decidono ovunque siano: "Barretta al cacao, whey" è un integratore. */
const ANYWHERE: readonly (readonly [FoodGroup, readonly string[]])[] = [
  [
    'supplements',
    [
      'whey',
      'proteine del siero',
      'proteine in polvere',
      'barretta proteica',
      'barrette proteiche',
      'creatina',
      'bcaa',
      'aminoacidi',
      'maltodestrine',
      'sostituto del pasto',
      'integratore',
    ],
  ],
  ['other', ['neonati', 'lattanti', 'omogeneizzato', 'pappa di', 'latte di proseguimento']],
];

/** Espressioni di più parole: a parità di posizione valgono più della parola singola. */
const PHRASES: Readonly<Partial<Record<FoodGroup, readonly string[]>>> = {
  meat: ['noce di vitello', 'carne in scatola', 'pasta di salsiccia', 'mousse di fegato'],
  fish: [
    'frutti di mare',
    'uova di lompo',
    'uova di merluzzo',
    'uova di salmone',
    'uova di trota',
    'uova di pesce',
    'fegato di merluzzo',
    'rillettes di tonno',
    'rillettes di salmone',
    'rillettes di pesce',
    'terrina di pesce',
  ],
  dairy: ['fiocchi di latte', 'crema di formaggio', 'mousse di formaggio', 'greek yogurt'],
  legumes: ['proteine di soia', 'proteine della soia', 'fagioli di soia', 'burger di soia', 'burger vegetale', 'burger di legumi'],
  grains: [
    'crema di riso',
    'farina di',
    'pasta fresca',
    "pasta all'uovo",
    'base per pizza',
    'panino per hamburger',
    'muffin inglese',
    'crusca di',
    'germe di grano',
    'cous cous',
  ],
  vegetables: [
    'macedonia di verdure',
    'crocchette di patate',
    'fiocchi di patate',
    'farina di patata dolce',
    'patatine fritte surgelate',
    'concentrato di pomodoro',
    'frutto del pane',
    'fagiolo di mare',
    'banana platano',
    'crescione',
  ],
  fruit: ['frutto della passione', 'fico d\'india', "fichi d'india", 'dessert di frutta'],
  nuts: [
    'burro di arachidi',
    "burro d'arachidi",
    'burro di mandorle',
    'burro di nocciole',
    'crema di arachidi',
    'crema di mandorle',
    'frutta secca',
    'frutta a guscio',
    'noce di cocco',
    'mix di semi',
    'mix di frutta secca',
  ],
  fats: [
    'latte di cocco',
    'crema di cocco',
    'panna di soia',
    'noce moscata',
    'gelatina in fogli',
    'vino per cucinare',
    'cipolla sottaceto',
    'caviale di melanzane',
    'caviale di pomodori',
  ],
  sweets: [
    'pasta di mandorle',
    'pasta sfoglia dolce',
    'crema di nocciole',
    'crema spalmabile',
    'crema pasticcera',
    'panna cotta',
    'pan di spagna',
    'pan di spezie',
    'pain au chocolat',
    'arachidi caramellate',
    'uova di cioccolato',
    'uovo di pasqua',
    'coppa gelato',
    'latte gelificato',
    'panino al latte',
    'frutta candita',
    'scorza di',
    "scorza d'arancia",
  ],
  drinks: [
    'latte di mandorla',
    'latte di mandorle',
    'latte di soia',
    'latte di avena',
    "latte d'avena",
    'latte di riso',
    'crema di cassis',
    'cicoria solubile',
    'sciroppo da diluire',
  ],
  ready: [
    'pasta ripiena',
    'pasta al',
    'pasta alla',
    'pasta con',
    'riso alla',
    'insalata di',
    'torta salata',
    'cake salato',
    'hot dog',
    'verdure saltate',
    'flan di verdure',
    'mousse di verdure',
    'terrina di verdure',
    'coq au vin',
    'salade nicoise',
  ],
};

/** Parole intere, già passate da `searchKey`; singolare e plurale si scrivono entrambi. */
const WORDS: Readonly<Record<Exclude<FoodGroup, 'other'>, string>> = {
  meat: `affettato agnello ala ali anatra andouille animelle arista arrosto bacon bavetta bistecca
    boudin braciola bresaola capocollo cappone capretto capriolo carne carre cavallo cervella cervo
    chipolata chorizo cinghiale coda collo confit coniglio controfiletto coppa coscia cosce
    costata costine costoletta cotechino cotto cuore entrecote fagiano faraona fegato fesa filetto
    foie frattaglie galletto gallina gola guanciale hamburger lardo lepre lingua lombata lombatello
    lombo lonza macinato magret maiale manzo merguez mortadella ndujia nduja oca ossobuco pancetta
    pate pecora petto piccione pollame pollo porchetta prosciutto quaglia quenelle rene rillettes
    rosette roulade salame salamino salsiccia salsicce salumi sangue scaloppina scamone selvaggina
    sovracoscia spalla speck spianata stinco strolghino struzzo svizzera tacchino terrina testina
    tritato trippa ventriglio vitello vitellone wurstel zampone
    andouillette corned galantina muso`,
  fish: `abalone acciuga acciughe aguglia alici anguilla aragosta aringa aringhe astice baccala
    bonito bottarga branzino calamari calamaro canocchie capasanta capesante capone carpa caviale
    cefalo cernia corvina cozza cozze dentice eglefino gallinella gamberetti gamberetto gamberi
    gambero granchio grongo haddock halibut lampuga limanda luccio lumache lumaca mazzancolle
    merlano merluzzo molluschi molva moscardini muggine nasello orata ostrica ostriche pagello
    pangasio persico pesce pescespada platessa polpo polipo rana razza ricciola rombo salmerino
    salmone salpa sarago sardina sardine sarde scampi scampo scorfano seppia seppie sgombro sogliola
    spada spigola spratto squalo stoccafisso storione surimi sushi tarama tilapia tonnetto tonno
    totani totano triglia trota vongola vongole
    bulot gattuccio granceola lumachine pilchard pollack ippoglosso`,
  eggs: `albume albumi frittata omelette tuorlo tuorli uova uovo`,
  dairy: `asiago brie bufala burrata caciocavallo caciotta camembert casatella certosa cheddar comte
    crescenza edam emmental emmenthal feta fiordilatte fontal fontina formaggino formaggini
    formaggio formaggi galbanino gorgonzola gouda grana gruyere kefir latte leerdammer mascarpone
    montasio mozzarella mozzarelle munster panna parmigiano parmareggio pecorino philadelphia
    primosale provola provolone quark quartirolo raclette reblochon ricotta robiola roquefort
    scamorza skyr sottilette squacquerone stracchino stracciatella taleggio tete toma tomme
    yogurt yoghurt yaourt
    chaource coulommiers epoisses livarot maroilles neufchatel fromage`,
  legumes: `borlotti cannellini ceci cicerchie edamame fagioli fagiolo fave fava hummus legumi
    lenticchia lenticchie lupini natto pisello seitan soia tempeh tofu`,
  grains: `amaranto amido avena bagel basmati bretzel bulgur cereali corn couscous cracker crackers
    crostini cus cuscus farina farine farro fecola fetta fette fiocchi focaccia freselle friselle
    frik fusilli gallette galletta gnocchi granola grano grissini impasto kamut maccheroni miglio
    muesli noodles orzo pancarre pane panini piadina piadine polenta pangrattato pasta penne pita
    quinoa ravioli rigatoni riso rosetta segale semola semolino sorgo spaghetti tagliatelle taralli
    tortellini tortilla vermicelli weetabix wrap`,
  vegetables: `acetosa agar aglio alghe alga asparagi asparago avocado barbabietola barbabietole
    basilico bieta bietola bietole broccoli broccolo carciofi carciofo cardo carota carote
    cavolfiore cavolini cavolo cerfoglio cetriolo cetrioli champignon chlorella cicoria cipolla
    cipolle cipollotto crauti crescione dragoncello erba erbe erbette fagiolini finferli finocchi
    finocchio funghi fungo germogli igname indivia insalata iceberg kombu lattuga mais manioca
    melanzana melanzane menta moringa nori olluco origano passata pastinaca patata patate peperone
    peperoni piselli pleurotus pomodori pomodorini pomodoro porcini porcino porri porro prezzemolo
    puntarelle radicchio rafano rapa rape ravanelli ravanello rosmarino rucola salvia scalogno
    scarola sedano shiitake songino spinaci spinacino spirulina taccole tapioca tarassaco tartufo
    timo topinambur valeriana verdura verdure verza wakame zucca zucchina zucchine
    aneto chayote coste friarielli gombo maggiorana peperoncini salsifi santoreggia scorzonera
    spugnole edera germoglio`,
  fruit: `acerola albicocca albicocche amarena amarene ananas anguria anona arancia arance avellana
    bacche banana banane cachi cedro ciliegia ciliegie clementina clementine composta cranberry
    dattero datteri durian feijoa fichi fico fragola fragole frutta frutti goji guava kiwi kumquat
    lampone lamponi lime limone limoni litchi longan macedonia mandarini mandarino mango mela
    melagrana melograno mele melone mirtilli mirtillo mora more nespola nespole nettarina papaya
    passion pera pere pesca pesche platano pomelo pompelmo prugna prugne purea rabarbaro ribes
    sambuco susina susine tamarindo uva uvetta
    caimito carambola litchis maracuja mirabelle pruna rambutan albicocco`,
  nuts: `anacardi anacardo arachide arachidi castagna castagne chia cocco lino mandorla mandorle
    marroni nocciola nocciole noci noce pecan pinoli pistacchi pistacchio semi sesamo tahin tahina`,
  fats: `aceto alloro besciamella bicarbonato brodo burro cannella capperi cardamomo chiodi
    concentrato coriandolo crusca cumino curcuma curry dado estratto ghee grasso guacamole harissa
    ketchup lecitina lievito maionese margarina materia miso olio oliva olive paprika pepe
    peperoncino pesto ragu sale salsa senape spezie strutto sugo tabasco tapenade tzatziki vaniglia
    zafferano zenzero
    cetriolini gelificante polline pappa`,
  sweets: `baba barretta barrette bigne biscotti biscotto bonbon brioche brownie budino cantucci
    caramella caramelle caramello cheesecake chewing chips cialda cialde cioccolata cioccolatini
    cioccolatino cioccolato colomba confettura cono cornetto creme crema crepe crepes croissant
    crostata crostatina dessert dolce dolcificante donut eritritolo flan fondente frollini frollino
    fruttosio gelatina gelatine gelato ghiacciolo girella gomma granita kinder krapfen macaron madeleine
    marmellata marshmallow merenda merendina merendine meringa miele mousse muffin nutella pancake
    pandoro panettone panna-cotta pasticcino patatine plumcake popcorn profiteroles rustici
    savoiardi sciroppo snack sorbetto stevia tarte tiramisu toblerone torrone torta tortina
    wafer waffle zucchero
    biscuit canele cookie cookies chausson clafoutis financier foresta pain praline tronchetto
    viennoiserie rocher galette`,
  drinks: `acqua acquavite amaro aperitivo aranciata bevanda bibita birra brandy caffe camomilla
    champagne chinotto cocktail cola drink energy gatorade gin infuso isotonica kombucha limonata
    liquore nettare orzata prosecco rum sake sangria sidro smoothie spremuta spumante succo te
    tisana tonica vino vodka whisky
    alcol cacao marsala panache pastis bitter tonic crodino`,
  supplements: `creatina integratore integratori proteine caseina caseine`,
  ready: `arancini arancino burger burrito cannelloni cassoulet cheeseburger chili cotoletta
    cotolette crocchette croque falafel fajita gaspacho gratin gyros involtini involtino kebab
    lasagna lasagne minestra minestrone moussaka nuggets paella panino panzerotto parmigiana pizza
    pizzetta poke polpetta polpette quiche ramen ratatouille risotto rosti rustico samosa sandwich
    sofficini souffle spiedino spiedini supplì suppli tabule tacos tajine tramezzino vellutata
    zuppa
    aligot blanquette bocconcini choucroute cordon fagottino fougasse gougere hachis piperade
    saute ravioloni`,
};

const GROUP_OF: ReadonlyMap<string, FoodGroup> = new Map(
  (Object.entries(WORDS) as [FoodGroup, string][]).flatMap(([group, words]) =>
    words
      .split(/\s+/)
      .filter((word) => word !== '')
      .map((word) => [word, group] as const),
  ),
);

const PHRASE_LIST: readonly (readonly [string, FoodGroup])[] = (
  Object.entries(PHRASES) as [FoodGroup, readonly string[]][]
).flatMap(([group, phrases]) => phrases.map((phrase) => [phrase, group] as const));

/** La categoria che il nome suggerisce; `other` se non dice niente di riconoscibile. */
export function guessFoodGroup(name: string): FoodGroup {
  const text = searchKey(name)
    .replace(/’/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .trim();
  const key = ` ${text} `;
  for (const [group, phrases] of ANYWHERE) {
    if (phrases.some((phrase) => key.includes(` ${phrase} `))) return group;
  }
  let best: { at: number; length: number; group: FoodGroup } | null = null;
  for (const [phrase, group] of PHRASE_LIST) {
    const at = key.indexOf(` ${phrase} `);
    if (at < 0) continue;
    if (best === null || at < best.at || (at === best.at && phrase.length > best.length)) {
      best = { at, length: phrase.length, group };
    }
  }
  // Le parole prima dell'espressione trovata, se dicono già che cos'è, vincono.
  const words = (best === null ? text : key.slice(0, best.at)).split(/[ ']+/);
  for (const word of words) {
    const group = GROUP_OF.get(word);
    if (group !== undefined) return group;
  }
  return best?.group ?? 'other';
}

export interface FoodSection<T> {
  group: FoodGroup;
  title: string;
  data: T[];
}

/** Gli alimenti divisi per categoria, nell'ordine fisso della tassonomia; mai sezioni vuote. */
export function groupFoods<T extends { group: FoodGroup }>(foods: readonly T[]): FoodSection<T>[] {
  return FOOD_GROUPS.map(({ key, label }) => ({
    group: key,
    title: label,
    data: foods.filter((food) => food.group === key),
  })).filter(({ data }) => data.length > 0);
}
