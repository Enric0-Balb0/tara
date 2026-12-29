"""Dalle categorie di Open Food Facts a una categoria della Dispensa (RF-05).

Le chiavi sono quelle di `FOOD_GROUPS` nell'app (`apps/mobile/src/domain/foodGroup.ts`); un test
controlla che restino le stesse. Un prodotto ha molte etichette, dalla più generica
(`en:snacks`) alla più precisa (`en:dark-chocolates`), e non sempre in ordine: decide la prima riga
di `RULES` che ne riconosce una, quindi il preciso sta prima del generico.
"""

from __future__ import annotations

from itertools import islice
from typing import Any, Final, Literal

type FoodGroup = Literal[
    "meat",
    "fish",
    "eggs",
    "dairy",
    "legumes",
    "grains",
    "vegetables",
    "fruit",
    "nuts",
    "fats",
    "sweets",
    "drinks",
    "ready",
    "supplements",
    "other",
]

MAX_TAGS: Final = 500
"""Un prodotto vero ne ha qualche decina: oltre, la scheda è rotta e il resto non si legge."""

RULES: Final[tuple[tuple[FoodGroup, str], ...]] = (
    ("other", "baby-foods baby-milks infant-formulas"),
    (
        "supplements",
        "dietary-supplements bodybuilding-supplements protein-bars protein-powders",
    ),
    ("eggs", "eggs chicken-eggs egg-white"),
    # Precisi, che stanno anche in una famiglia sbagliata per la Dispensa.
    ("fats", "coconut-milks-and-creams plant-based-creams butters margarines olives"),
    ("legumes", "hummus"),
    ("grains", "stuffed-pastas fresh-pasta gnocchi puff-pastry-sheets pie-dough pizza-doughs"),
    ("sweets", "crisps"),
    ("vegetables", "tomato-purees strained-tomatoes canned-tomatoes canned-sweet-corn fries"),
    ("ready", "falafels soups risottos pizzas sandwiches prepared-salads vegetarian-patties"),
    ("nuts", "peanut-butters nut-butters peanuts"),
    (
        "drinks",
        "plant-based-milk-alternatives milk-substitutes waters sodas soft-drinks iced-teas teas"
        " herbal-teas coffees instant-beverages fruit-juices juices-and-nectars"
        " fruit-based-beverages energy-drinks alcoholic-beverages beers wines"
        " cocoa-and-chocolate-powders cocoa-powders",
    ),
    (
        "grains",
        "breakfast-cereals mueslis crackers crackers-appetizers crispbreads extruded-crispbreads"
        " breadsticks rusks puffed-cereal-cakes",
    ),
    (
        "sweets",
        "chocolates chocolate-candies candy-chocolate-bars biscuits cakes biscuits-and-cakes"
        " ice-creams-and-sorbets frozen-desserts confectioneries chocolate-spreads hazelnut-spreads"
        " sweet-spreads jams honeys sweeteners sugars syrups viennoiseries sweet-pastries-and-pies"
        " chips-and-fries popcorn bars cereal-bars puddings flans dessert-mixes",
    ),
    (
        "fats",
        "pestos pasta-sauces tomato-sauces sauces mayonnaises ketchup mustards vinegars"
        " vegetable-oils olive-oils soy-sauces condiments broths bouillon-cubes spices salts",
    ),
    ("dairy", "cheeses cheese-substitutes non-dairy-yogurts yogurts"),
    ("ready", "pasta-dishes rice-dishes"),
    ("fish", "seafood fishes"),
    ("legumes", "tofu tempeh meat-analogues meat-alternatives canned-legumes pulses legumes"),
    ("grains", "rices cereal-grains"),
    ("nuts", "nuts seeds mixed-nuts-and-dried-fruits"),
    ("meat", "meats prepared-meats meats-and-their-products"),
    ("grains", "breads pastas flours cereals-and-their-products"),
    ("dairy", "milks kefir fermented-milk-products dairies"),
    # Generici: valgono solo se non c'è altro.
    ("ready", "meals"),
    ("sweets", "desserts"),
    ("vegetables", "vegetables frozen-vegetables mushrooms potatoes vegetables-based-foods"),
    ("fruit", "fruits dried-fruits"),
    ("sweets", "sweet-snacks snacks"),
    ("grains", "cereals-and-potatoes"),
    ("drinks", "beverages"),
)

_ORDER: Final[dict[str, tuple[int, FoodGroup]]] = {}
for _position, (_group, _tags) in enumerate(RULES):
    for _tag in _tags.split():
        _ORDER.setdefault(f"en:{_tag}", (_position, _group))


def food_group_of(tags: Any) -> FoodGroup | None:
    """La categoria di Tara per i `categories_tags` di un prodotto, `None` se non si sa.

    La scheda la scrive chiunque: un valore di un altro tipo vale come assente, mai un errore.
    """
    if not isinstance(tags, list):
        return None
    known = [
        _ORDER[tag] for tag in islice(tags, MAX_TAGS) if isinstance(tag, str) and tag in _ORDER
    ]
    return min(known)[1] if known else None
