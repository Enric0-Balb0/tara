"""Dalle categorie di Open Food Facts a quelle di Tara (RF-05)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any, get_args

import pytest

from tara_api.food_groups import FoodGroup, food_group_of


@pytest.mark.parametrize(
    ("tags", "group"),
    [
        (["en:snacks", "en:sweet-snacks", "en:cocoa-and-its-products", "en:chocolates"], "sweets"),
        (
            ["en:plant-based-foods", "en:cereals-and-potatoes", "en:pastas", "en:spaghetti"],
            "grains",
        ),
        (["en:beverages", "en:plant-based-milk-alternatives", "en:oat-based-drinks"], "drinks"),
        (["en:dairies", "en:fermented-milk-products", "en:cheeses"], "dairy"),
        (["en:farming-products", "en:eggs", "en:chicken-eggs"], "eggs"),
        (["en:seafood", "en:canned-fishes", "en:tunas"], "fish"),
        (["en:meats", "en:prepared-meats", "en:hams"], "meat"),
        (["en:condiments", "en:sauces", "en:pestos"], "fats"),
        (["en:meals", "en:pizzas"], "ready"),
        (["en:snacks", "en:bodybuilding-supplements", "en:protein-bars"], "supplements"),
        (["en:fruits-and-vegetables-based-foods", "en:frozen-vegetables"], "vegetables"),
        (["en:plant-based-foods", "en:fruits", "en:apples"], "fruit"),
        (["en:plant-based-foods", "en:nuts", "en:almonds"], "nuts"),
        (["en:baby-foods", "en:dairies"], "other"),
    ],
)
def test_the_tags_become_a_tara_group(tags: list[str], group: str) -> None:
    assert food_group_of(tags) == group


@pytest.mark.parametrize(
    ("tags", "group"),
    [
        # Un legume è anche un "seme", un cracker è anche un "biscotto".
        (["en:seeds", "en:legume-seeds", "en:legumes", "en:lentils"], "legumes"),
        (["en:legumes-and-their-products", "en:nut-butters", "en:peanut-butters"], "nuts"),
        (["en:snacks", "en:biscuits-and-crackers", "en:crackers", "en:biscuits"], "grains"),
        (["en:cereals-and-potatoes", "en:seeds", "en:cereal-grains"], "grains"),
        (["en:chips-and-fries", "en:fries", "en:crisps"], "sweets"),
        (["en:frozen-foods", "en:chips-and-fries", "en:fries"], "vegetables"),
        (["en:cheeses", "en:meat-alternatives", "en:halloumi"], "dairy"),
        (["en:sauces", "en:dips", "en:hummus"], "legumes"),
        (["en:meals", "en:pasta-dishes", "en:stuffed-pastas"], "grains"),
        (["en:beverages", "en:coconut-milks-and-creams"], "fats"),
        (["en:dairies", "en:fats", "en:butters"], "fats"),
        (["en:sauces", "en:tomato-sauces", "en:tomato-purees"], "vegetables"),
        (["en:dairies", "en:desserts", "en:dairy-desserts", "en:puddings"], "sweets"),
    ],
)
def test_the_more_precise_tag_wins(tags: list[str], group: str) -> None:
    assert food_group_of(tags) == group


def test_cocoa_powder_is_a_drink() -> None:
    tags = ["en:beverages", "en:cocoa-and-its-products", "en:cocoa-powders"]
    assert food_group_of(tags) == "drinks"


def test_the_order_of_the_tags_does_not_matter() -> None:
    tags = ["en:snacks", "en:biscuits-and-crackers", "en:crackers", "en:biscuits"]
    assert food_group_of(tags) == food_group_of(tags[::-1])


@pytest.mark.parametrize(
    "tags",
    [
        None,
        [],
        "en:chocolates",
        42,
        {"en:chocolates": True},
        [None, 3, ["en:chocolates"], {"id": "en:chocolates"}],
        ["it:cioccolato-della-nonna", "en:frozen-foods", ""],
    ],
)
def test_unusable_tags_have_no_group(tags: Any) -> None:
    assert food_group_of(tags) is None


def test_unusable_items_do_not_hide_the_good_ones() -> None:
    assert food_group_of([None, 3, {"x": 1}, "en:chocolates"]) == "sweets"


def test_a_huge_list_is_read_only_in_part() -> None:
    assert food_group_of(["en:chocolates", *["x"] * 100_000]) == "sweets"
    assert food_group_of([*["x"] * 100_000, "en:chocolates"]) is None


def test_the_groups_are_the_ones_of_the_app() -> None:
    """Le chiavi di `FOOD_GROUPS` in `apps/mobile/src/domain/foodGroup.ts`."""
    source = Path(__file__).parents[3] / "apps" / "mobile" / "src" / "domain" / "foodGroup.ts"
    block = source.read_text(encoding="utf-8").split("FOOD_GROUPS = [")[1].split("] as const")[0]
    assert set(re.findall(r"key: '(\w+)'", block)) == set(get_args(FoodGroup.__value__))
