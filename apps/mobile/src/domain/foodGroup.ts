/**
 * Categoria di un alimento (RF-05), da una tassonomia fissa: serve a raggruppare la Dispensa. Si
 * ricava dal nome, perché né il catalogo né un prodotto inserito a mano ne hanno una; chi usa
 * l'app può sceglierne un'altra (`pantryStore`). In italiano il nome comincia da ciò che
 * l'alimento è ("Yogurt alla fragola"), quindi vince ciò che si riconosce per primo, parola o
 * espressione ("burro di arachidi" non è un burro). I nomi commerciali non sempre cominciano da
 * lì ("85% cacao fondente"): le parole deboli, cioè gusti, ingredienti e tagli, cedono a quelle
 * che vengono dopo, e ciò che segue "con" o "al" conta solo se non c'è altro.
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
      'protein bar',
      'protein bars',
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
  meat: [
    'noce di vitello',
    'carne in scatola',
    'pasta di salsiccia',
    'mousse di fegato',
    'burger di tacchino',
    'burger di pollo',
  ],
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
    "pasta d'acciughe",
    'pasta di acciughe',
    'rio mare',
    'capitan findus',
  ],
  dairy: [
    'fiocchi di latte',
    'crema di formaggio',
    'mousse di formaggio',
    'greek yogurt',
    'bel paese',
    'caprice des dieux',
  ],
  legumes: [
    'proteine di soia',
    'proteine della soia',
    'fagioli di soia',
    'burger di soia',
    'burger vegetale',
    'burger di legumi',
    'soia edamame',
    'baked beans',
    'affettato vegetale',
    'affettati vegetali',
    'tagliata vegetale',
  ],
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
    'pan bauletto',
    'pan carre',
    'pan brioche salato',
    'american sandwich',
    'fette biscottate',
    "lasagne all'uovo",
    'lasagne secche',
    'sfoglie per lasagne',
    'corn flakes',
    'fiocchi di mais',
    'galette di riso',
    'special k',
  ],
  vegetables: [
    'macedonia di verdure',
    'crocchette di patate',
    'fiocchi di patate',
    'farina di patata dolce',
    'patatine fritte surgelate',
    'concentrato di pomodoro',
    'frutto del pane',
    "frutto dell'albero del pane",
    'fagiolo di mare',
    'banana platano',
    'crescione',
    'polpa fine',
    'polpa rustica',
    'polpa pronta',
  ],
  fruit: [
    'frutto della passione',
    "fico d'india",
    "fichi d'india",
    'dessert di frutta',
  ],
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
    'cocco rape',
    'mix di semi',
    'mix di frutta secca',
    'peanut butter',
    'almond butter',
    'trail mix',
    'burro arachidi',
    'burro mandorle',
    'burro nocciole',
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
    'sauce soja',
    'soy sauce',
    'olive oil',
    'aceto balsamico',
    'panna vegetale',
  ],
  sweets: [
    'dolce di',
    'snack salati',
    'crema di marroni',
    'crema di castagne',
    'pate de fruits',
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
    'gran cereale',
    'pan di stelle',
    'kit kat',
    'crema al cacao',
    'crema cacao',
    'crema nocciola',
    'crema pistacchio',
    'salame di cioccolato',
    'semi di cacao',
    'fave di cacao',
    'oro saiwa',
    'fetta alla frutta',
    'fette alla frutta',
    'b ready',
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
    'orzo solubile',
    'latte mandorla',
    'latte avena',
    'latte soia',
    'latte riso',
    'latte cocco e riso',
    "caffe d'orzo",
    'energy drink',
    'red bull',
    'fuze tea',
    'the verde',
    'the nero',
    'the al',
    'the alla',
    'the deteinato',
    'the freddo',
    'san pellegrino',
    "sant'anna",
    'the pesca',
    'the limone',
    'the bianco',
    'the matcha',
    'lemon soda',
    'soia drink',
    'soja drink',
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
    'quattro salti',
    'dim sum',
  ],
  supplements: ['fish oil', 'olio di pesce'],
};

/** Parole intere, già passate da `searchKey`; singolare e plurale si scrivono entrambi. */
const WORDS: Readonly<Record<Exclude<FoodGroup, 'other'>, string>> = {
  meat: `affettato agnello ala ali anatra andouille animelle arista arrosto bacon bavetta bistecca
    boudin braciola bresaola capocollo cappone capretto capriolo carne carre cavallo cervella
    cervo chipolata chorizo cinghiale coda collo confit coniglio controfiletto coppa coscia cosce
    costata costine costoletta cotechino cotto cuore entrecote fagiano faraona fegato fesa filetto
    foie frattaglie galletto gallina gola guanciale hamburger lardo lepre lingua lombata
    lombatello lombo lonza macinato magret maiale manzo merguez mortadella ndujia nduja oca
    ossobuco pancetta pate pecora petto piccione pollame pollo porchetta prosciutto quaglia
    quenelle rene rillettes rosette roulade salame salamino salsiccia salsicce salumi sangue
    scaloppina scamone selvaggina sovracoscia spalla speck spianata stinco strolghino struzzo
    svizzera tacchino terrina testina tritato trippa ventriglio vitello vitellone wurstel zampone
    andouillette corned galantina muso beef chicken ham turkey simmenthal wuerstel wudy carpaccio
    salamini prosciuttino culatello tagliata hamburgers bocconcino wuberone galbanetto prosciutti
    coppiette soppressata finocchiona cotechini hotdog salsiccette straccetti poulet jambon`,
  fish: `abalone acciuga acciughe aguglia alici anguilla aragosta aringa aringhe astice baccala
    bonito bottarga branzino calamari calamaro canocchie capasanta capesante capone carpa caviale
    cefalo cernia corvina cozza cozze dentice eglefino gallinella gamberetti gamberetto gamberi
    gambero granchio grongo haddock halibut lampuga limanda luccio lumache lumaca mazzancolle
    merlano merluzzo molluschi molva moscardini muggine nasello orata ostrica ostriche pagello
    pangasio persico pesce pescespada platessa polpo polipo rana razza ricciola rombo salmerino
    salmone salpa sarago sardina sardine sarde scampi scampo scorfano seppia seppie sgombro
    sogliola spada spigola spratto squalo stoccafisso storione surimi sushi tarama tilapia
    tonnetto tonno totani totano triglia trota vongola vongole bulot gattuccio granceola lumachine
    pilchard pollack ippoglosso bastoncini bastoncino fish salmon tuna smoked trancetti sgombri
    merluzzi gamberoni gamberone calamaretti polpetti salmoni croccole`,
  eggs: `albume albumi frittata omelette tuorlo tuorli uova uovo eggs`,
  dairy: `formaggiosa asiago brie bufala burrata caciocavallo caciotta camembert casatella certosa
    cheddar comte crescenza edam emmental emmenthal feta fiordilatte fontal fontina formaggino
    formaggini formaggio formaggi galbanino gorgonzola gouda grana gruyere kefir latte leerdammer
    mascarpone montasio mozzarella mozzarelle munster panna parmigiano parmareggio pecorino
    philadelphia primosale provola provolone quark quartirolo raclette reblochon ricotta robiola
    roquefort scamorza skyr sottilette squacquerone stracchino stracciatella taleggio tete toma
    tomme yogurt yoghurt yaourt chaource coulommiers epoisses livarot maroilles neufchatel fromage
    cheese cottage halloumi ricottine ricottina yogurth yoghurts joghurt fromages mozzarelline
    grattugiato activia actimel hipro fruttolo zymil jocca burratina scamorzine pecorini milk
    certosino caprino caprini tomino tomini babybel yakult danacol exquisa galbanone lait burrate
    provolette provoletta formaggella stracchini caciocavalli latticello yopro fage`,
  legumes: `borlotti cannellini ceci cicerchie edamame fagioli fagiolo fave fava hummus legumi
    lenticchia lenticchie lupini natto pisello seitan soia tempeh tofu beans soya soja cece`,
  grains: `musli pancakes pitas amaranto amido avena bagel basmati bretzel bulgur cereali corn
    couscous cracker crackers crostini cus cuscus farina farine farro fecola fetta fette fiocchi
    focaccia freselle friselle frik fusilli gallette galletta gnocchi granola grano grissini
    impasto kamut maccheroni miglio muesli noodles orzo pancarre pane panini piadina piadine
    polenta pangrattato pasta penne pita quinoa ravioli rigatoni riso rosetta segale semola
    semolino sorgo spaghetti tagliatelle taralli tortellini tortilla vermicelli weetabix wrap
    spaghettini spaghettoni linguine bucatini farfalle elicoidali tortiglioni mezze maniche sedani
    paccheri conchiglie conchigliette ditalini ditali tagliolini pappardelle fettuccine
    orecchiette trofie casarecce cavatappi cavatelli stelline pennette mafalde candele capellini
    ziti lumaconi calamarata gemelli strozzapreti garganelli pici scialatielli tagliatella
    tortelli tortelloni tortellino raviolini agnolotti cappelletti anolini sfogliavelo pastina
    risoni filini noodle tortillas wraps tarallini tarallucci tarallo grissino pagnotta filone
    ciabatta baguette toast toastbrot bread bauletto sandwiches crostino crostoni bruschette
    bruschetta granetti schiacciatine schiacciatina crackerbread wasa tuc ritz cheerios porridge
    oats muesly soffiato soffiati piadella piadelle pinsa frumento teff fregola freekeh sfoglia
    sfoglie bagels paninetti pagnottelle rustichelle grissinetti schiacciata crackerini mezzelune
    malloreddus busiate reginette lasagnette chifferi tubetti basmatti carnaroli arborio parboiled
    risone spuntinelle spuntinella capelletti crispbread`,
  vegetables: `acetosa agar aglio alghe alga asparagi asparago avocado barbabietola barbabietole
    basilico bieta bietola bietole broccoli broccolo carciofi carciofo cardo carota carote
    cavolfiore cavolini cavolo cerfoglio cetriolo cetrioli champignon chlorella cicoria cipolla
    cipolle cipollotto crauti crescione dragoncello erba erbe erbette fagiolini finferli finocchi
    finocchio funghi fungo germogli igname indivia insalata iceberg kombu lattuga mais manioca
    melanzana melanzane menta moringa nori olluco origano passata pastinaca patata patate peperone
    peperoni piselli pleurotus pomodori pomodorini pomodoro porcini porcino porri porro prezzemolo
    puntarelle radicchio rafano rapa rape ravanelli ravanello rosmarino rucola salvia scalogno
    scarola sedano shiitake songino spinaci spinacino spirulina taccole tapioca tarassaco tartufo
    timo topinambur valeriana verdura verdure verza wakame zucca zucchina zucchine aneto chayote
    coste friarielli gombo maggiorana peperoncini salsifi santoreggia scorzonera spugnole edera
    germoglio contorno verdurine ortaggi pomodorino passatina pelati friggitelli zucchini
    cavoletti cavolfiori scarole spinacini lattughino misticanza giardiniera cimette erbetta
    zucche melanzanine carciofini gherkins`,
  fruit: `acerola albicocca albicocche amarena amarene ananas anguria anona arancia arance
    avellana bacche banana banane cachi cedro ciliegia ciliegie clementina clementine composta
    cranberry dattero datteri durian feijoa fichi fico fragola fragole frutta frutti goji guava
    kiwi kumquat lampone lamponi lime limone limoni litchi longan macedonia mandarini mandarino
    mango mela melagrana melograno mele melone mirtilli mirtillo mora more nespola nespole
    nettarina papaya passion pera pere pesca pesche platano pomelo pompelmo prugna prugne purea
    rabarbaro ribes sambuco susina susine tamarindo uva uvetta caimito carambola litchis maracuja
    mirabelle pruna rambutan albicocco frutto fragoline kaki susino datterino`,
  nuts: `anacardi anacardo arachide arachidi castagna castagne chia cocco lino mandorla mandorle
    marroni nocciola nocciole noci noce pecan pinoli pistacchi pistacchio semi sesamo tahin tahina
    nuts cashew almonds almond peanuts peanut hazelnuts walnuts macadamia noccioline pinolo tahini
    cashews`,
  fats: `aceto alloro besciamella bicarbonato brodo burro cannella capperi cardamomo chiodi
    concentrato coriandolo crusca cumino curcuma curry dado estratto ghee grasso guacamole harissa
    ketchup lecitina lievito maionese margarina materia miso olio oliva olive paprika pepe
    peperoncino pesto ragu sale salsa senape spezie strutto sugo tabasco tapenade tzatziki
    vaniglia zafferano zenzero cetriolini gelificante polline pappa mayonnaise mayo pesti ragout
    condimento condimenti salse sughi oil glassa dadi granulare sriracha worcester wasabi tamari
    tigullio`,
  sweets: `kitkat baba barretta barrette bigne biscotti biscotto bonbon brioche brownie budino
    cantucci caramella caramelle caramello cheesecake chewing chips cialda cialde cioccolata
    cioccolatini cioccolatino cioccolato colomba confettura cono cornetto creme crema crepe crepes
    croissant crostata crostatina dessert dolce dolcificante donut eritritolo flan fondente
    frollini frollino fruttosio gelatina gelatine gelato ghiacciolo girella gomma granita kinder
    krapfen macaron madeleine marmellata marshmallow merenda merendina merendine meringa miele
    mousse muffin nutella pancake pandoro panettone panna-cotta pasticcino patatine plumcake
    popcorn profiteroles rustici savoiardi sciroppo snack sorbetto stevia tarte tiramisu toblerone
    torrone torta tortina wafer waffle zucchero biscuit canele cookie cookies chausson clafoutis
    financier foresta pain praline tronchetto viennoiserie rocher galette biscoff oreo milka
    pringles baiocchi gocciole macine abbracci digestive ringo loacker wafers bounty mars twix
    snickers ferrero raffaello duplo lindor lindt gianduiotto gianduiotti gianduia fonzies cipster
    ritornelli rigoli pavesini galletti nocciolata pangoccioli cremino cremini chocolate chocolat
    schokolade brownies cake cakes candy frolla pasticcini crostate crostatine plumcakes muffins
    cornetti croissants ghiaccioli gelati barattolino magnum tortine budini marmellate confetture
    sorbetti malto torroncini ovetti ovetto tavoletta tartufini dolcetti dolci caramelline
    liquirizia pastiglie meringhe amaretti cantuccini krumiri canestrelli lingue agave biscuits
    kekse truvia croccantino pandorino tegolino buondi girelle saccottino flauti nastrine camille
    grisbi bucaneve ritter mikado haribo mentos nachos doritos popcorns tavolette croccante
    canditi candite cialdine marzapane cornettini bomboloni bombolone zeppole castagnaccio
    ciambella ciambelle ciambelline ciambellone cantuccio gallettine savoiardo ovomaltina palets
    frisk coni choco oreos bonbons cruschelle saracene`,
  drinks: `acqua acquavite amaro aperitivo aranciata bevanda bibita birra brandy caffe camomilla
    champagne chinotto cocacola cocktail cola drink energy gatorade gin infuso isotonica kombucha
    limonata liquore nettare orzata prosecco rum sake sangria sidro smoothie spremuta spumante
    succo te tisana tonica vino vodka whisky alcol cacao marsala panache pastis bitter tonic
    crodino estathe birre beer beers wine juice water juices pepsi fanta sprite schweppes powerade
    ginseng espresso cappuccino ginger monster succhi bevande bibite tisane infusi vini spritz
    lager weiss limoncello grappa heineken peroni nescafe lavazza illy arabica levissima
    ferrarelle uliveto rocchetta lete cocoa lurisia recoaro vitasnella oransoda lemonsoda campari
    aperol oatly gassosa cedrata boisson jus eau frullato frullati milkshake decaffeinato chianti
    barbera orzoro nesquik`,
  supplements: `creatina integratore integratori proteine caseina caseine protein proteins
    vitamina vitamine multivitaminico melatonina magnesio potassio collagene omega elettroliti
    glutammina carnitina probiotici fermenti multivitamin magnesium collagen zinco ferro`,
  ready: `arancini arancino burger burrito cannelloni cassoulet cheeseburger chili cotoletta
    cotolette crocchette croque falafel fajita gaspacho gazpacho falafels gratin gyros involtini
    involtino kebab lasagna lasagne minestra minestrone moussaka nuggets paella panino panzerotto
    parmigiana pizza pizzetta poke polpetta polpette quiche ramen ratatouille risotto rosti
    rustico samosa sandwich sofficini souffle spiedino spiedini supplì suppli tabule tacos tajine
    tramezzino vellutata zuppa aligot blanquette bocconcini choucroute cordon fagottino fougasse
    gougere hachis piperade saute ravioloni insalatona insalatone insalatissima insalatissime
    insalatina wok risotti risotteria margherita pizze pizzette zuppe vellutate minestre
    panzerotti sofficino saikebon fagottini crocchettine lasagnetta timballo caponata parmigiane`,
};

/**
 * Parole di `WORDS` che da sole dicono l'alimento, ma spesso sono un gusto, un ingrediente, un
 * taglio o una forma: cedono a una parola più precisa che viene dopo ("Bistecca di merluzzo").
 */
const WEAK: ReadonlySet<string> = new Set(
  `cacao cocoa chocolate chocolat choco limone lime limoni arancia fragola lampone mirtillo pesca
    albicocca mela pera banana ciliegia amarena mango ananas melograno frutta frutti cocco
    nocciola mandorla almond pistacchio vaniglia menta zenzero cannella curcuma sale pepe paprika
    peperoncino zafferano curry basilico rosmarino origano erbe aglio avena mais corn lino protein
    proteins milk lait ala ali bistecca carpaccio coda collo coppa coscia cosce cuore fegato fesa
    filetto hamburger lingua lombo pate spalla tagliata terrina wurstel affettato fetta fette
    bastoncini bastoncino crema creme snack dolce dolci amaro bitter contorno condimento
    grattugiato smoked ginger acqua straccetti rustici ferro zinco fish cocktail croccante canditi
    candite soffiato soffiati vitamina vitamine magnesio potassio collagene omega elettroliti
    probiotici fermenti`.split(/\s+/),
);

/** Dopo queste parole il nome elenca gusti e ingredienti: "Macine con panna fresca". */
const COMPLEMENT: ReadonlySet<string> = new Set(
  'con al allo alla all ai agli alle gusto aroma senza with'.split(' '),
);

/** "70% cacao" è cioccolato; il cacao in polvere ne dichiara meno, o il 100%. */
const DARK_CHOCOLATE = /(?:^|\D)[5-9]\d ?% (?:di )?(?:cacao|cocoa)|(?:cacao|cocoa) [5-9]\d ?%/;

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

interface Match {
  group: FoodGroup;
  /** Da confrontare numero per numero: vince la più bassa. */
  order: readonly number[];
}

function isBefore(a: Match, b: Match): boolean {
  const at = a.order.findIndex((value, index) => value !== b.order[index]);
  return at >= 0 && (a.order[at] ?? 0) < (b.order[at] ?? 0);
}

/** La categoria che il nome suggerisce; `other` se non dice niente di riconoscibile. */
export function guessFoodGroup(name: string): FoodGroup {
  const raw = searchKey(name).replace(/’/g, "'");
  const parts = raw.split(', ').map((part) => part.replace(/[^a-z0-9']+/g, ' ').trim());
  const key = ` ${parts.join(' ')} `;
  for (const [group, phrases] of ANYWHERE) {
    if (phrases.some((phrase) => key.includes(` ${phrase} `))) return group;
  }
  const words = [...key.matchAll(/[^ ']+/g)].map(({ 0: word, index }) => ({ word, at: index }));
  const complementAt = words.find(({ word }) => COMPLEMENT.has(word))?.at ?? key.length;
  // Dove finisce ogni parte: "Ananas in scatola, succo d'ananas" è ananas.
  const ends = parts.map((_, index) => parts.slice(0, index + 1).join(' ').length + 1);
  // Prima ciò che non è un ingrediente, poi la prima parte del nome, le parole non deboli, la
  // posizione e, da pari a pari, l'espressione più lunga.
  const match = (group: FoodGroup, at: number, length: number, isWeak: boolean): Match => ({
    group,
    order: [
      at > complementAt ? 1 : 0,
      ends.findIndex((end) => at < end),
      isWeak ? 1 : 0,
      at,
      -length,
    ],
  });

  const matches: Match[] = [];
  for (const [phrase, group] of PHRASE_LIST) {
    const at = key.indexOf(` ${phrase} `);
    if (at >= 0) matches.push(match(group, at + 1, phrase.length, false));
  }
  const isDarkChocolate = DARK_CHOCOLATE.test(raw);
  for (const { word, at } of words) {
    const isChocolate = isDarkChocolate && (word === 'cacao' || word === 'cocoa');
    const group = isChocolate ? 'sweets' : GROUP_OF.get(word);
    if (group === undefined) continue;
    matches.push(match(group, at, word.length, !isChocolate && WEAK.has(word)));
  }
  const [first, ...others] = matches;
  if (first === undefined) return 'other';
  return others.reduce((best, item) => (isBefore(item, best) ? item : best), first).group;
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
