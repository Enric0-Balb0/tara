import { beforeEach, describe, expect, it } from "vitest";

import {
  addEntry,
  deleteEntry,
  ensureMealSlots,
  entriesForDay,
} from "./diaryStore";
import {
  addPlanItem,
  confirmPlanItem,
  confirmPlanItems,
  copyPlanItem,
  deletePlanItem,
  deletePlanItems,
  pendingPlan,
  planFor,
  updatePlanQuantity,
} from "./planStore";
import { initDatabase } from "./database/schema";
import type { SqlDatabase } from "./database/sql";
import { trainingAndRest } from "./testing/dayTypes";
import { openTestDatabase } from "./testing/nodeDatabase";
import { markRestored } from "./testing/restored";

const USER = "0195f1a2-0000-7000-8000-000000000001";
const OTHER = "0195f1a2-0000-7000-8000-000000000002";
const NOW = new Date("2026-11-21T12:30:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const DATE = "2026-11-21";

const food = (id: string, name: string, kcal: number, protein: number) => ({
  id,
  name,
  state: "raw" as const,
  baseUnit: "g" as const,
  nutrients: [
    {
      code: "energy_kcal",
      amountPer100: kcal,
      provenance: "reference",
      confidence: 1,
    },
    {
      code: "protein_g",
      amountPer100: protein,
      provenance: "reference",
      confidence: 1,
    },
  ],
});
const RISO = food("riso", "Riso", 350, 7);
const POLLO = food("pollo", "Petto di pollo", 110, 23);

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

async function setup(user = USER) {
  const slots = await ensureMealSlots(db, user, NOW);
  const types = await trainingAndRest(db, user, NOW);
  const slot = (name: string) => {
    const found = slots.find((s) => s.name === name);
    if (!found) throw new Error(name);
    return found.id;
  };
  return {
    pranzo: slot("Pranzo"),
    cena: slot("Cena"),
    allenamento: types[0]?.id ?? "",
    riposo: types[1]?.id ?? "",
  };
}

describe("piano alimentare (RF-130)", () => {
  it("ogni tipo di giornata ha i suoi alimenti per pasto, nell ordine dei pasti e di inserimento", async () => {
    const { pranzo, cena, allenamento, riposo } = await setup();
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: cena,
      food: POLLO,
      quantity: 200,
      now: NOW,
    });
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: later(1),
    });
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: POLLO,
      quantity: 300,
      now: later(2),
    });
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: riposo,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 60,
      now: later(3),
    });
    const plan = await planFor(db, USER, allenamento);
    expect(plan.map((i) => [i.mealSlotId, i.foodName, i.quantity])).toEqual([
      [pranzo, "Riso", 100],
      [pranzo, "Petto di pollo", 300],
      [cena, "Petto di pollo", 200],
    ]);
    expect(plan[0]?.snapshot.energy_kcal?.amount).toBe(350);
    expect((await planFor(db, USER, riposo)).map((i) => i.quantity)).toEqual([
      60,
    ]);
  });

  it("si cambiano i grammi e si tolgono alimenti", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const pollo = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: POLLO,
      quantity: 300,
      now: later(1),
    });
    await updatePlanQuantity(db, USER, riso.id, { quantity: 120 }, later(2));
    await deletePlanItem(db, USER, pollo.id, later(3));
    expect(
      (await planFor(db, USER, allenamento)).map((i) => [
        i.foodName,
        i.quantity,
      ]),
    ).toEqual([["Riso", 120]]);
  });

  it("un altro utente non vede né tocca il mio piano", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    await updatePlanQuantity(db, OTHER, riso.id, { quantity: 999 }, later(1));
    await deletePlanItem(db, OTHER, riso.id, later(2));
    expect(await planFor(db, OTHER, allenamento)).toEqual([]);
    expect(
      (await planFor(db, USER, allenamento)).map((i) => i.quantity),
    ).toEqual([100]);
  });

  it("non si aggiunge al tipo o al pasto di un altro utente", async () => {
    const mine = await setup();
    const theirs = await setup(OTHER);
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: theirs.allenamento,
      mealSlotId: mine.pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    }).catch(() => undefined);
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: mine.allenamento,
      mealSlotId: theirs.pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    }).catch(() => undefined);
    const rows = await db.getAllAsync("SELECT id FROM plan_item");
    expect(rows).toEqual([]);
  });
});

describe("copia di una voce del piano (RF-130)", () => {
  it("va in un altro pasto e in un altro tipo, con la quantità, i pezzi e i valori della voce", async () => {
    const { pranzo, cena, allenamento, riposo } = await setup();
    const item = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: POLLO,
      quantity: 300,
      pieces: { count: 2, name: "fetta" },
      now: NOW,
    });
    const copy = (dayTypeId: string, mealSlotId: string) =>
      copyPlanItem(db, {
        userId: USER,
        item,
        dayTypeId,
        mealSlotId,
        now: later(1),
      });
    const dinner = await copy(allenamento, cena);
    const rest = await copy(riposo, pranzo);
    expect(dinner).toEqual({ ...item, id: dinner.id, mealSlotId: cena });
    expect(await planFor(db, USER, allenamento)).toEqual([item, dinner]);
    expect(await planFor(db, USER, riposo)).toEqual([
      { ...item, id: rest.id, dayTypeId: riposo },
    ]);
  });

  it("cambiare la copia non tocca la voce di partenza", async () => {
    const { pranzo, cena, allenamento } = await setup();
    const item = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const place = { dayTypeId: allenamento, mealSlotId: cena };
    const { id } = await copyPlanItem(db, {
      userId: USER,
      item,
      ...place,
      now: later(1),
    });
    await updatePlanQuantity(db, USER, id, { quantity: 80 }, later(2));
    expect(
      (await planFor(db, USER, allenamento)).map((i) => i.quantity),
    ).toEqual([100, 80]);
  });
});

describe("modifiche con l’orologio indietro", () => {
  it("quantità e rimozione sono comunque più nuove della versione di prima", async () => {
    const { pranzo, allenamento } = await setup();
    const { id } = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const row = () =>
      db.getFirstAsync(
        "SELECT quantity, updated_at, deleted_at FROM plan_item WHERE id = ?",
        id,
      );
    const above = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
    await updatePlanQuantity(db, USER, id, { quantity: 120 }, later(-60));
    expect(await row()).toEqual({
      quantity: 120,
      updated_at: above(1),
      deleted_at: null,
    });
    await deletePlanItem(db, USER, id, later(-60));
    expect(await row()).toEqual({
      quantity: 120,
      updated_at: above(2),
      deleted_at: above(2),
    });
  });
});

describe("annullare un aggiunta in più pasti (RF-42)", () => {
  async function added() {
    const { pranzo, cena, allenamento } = await setup();
    const ids: string[] = [];
    for (const mealSlotId of [pranzo, cena]) {
      const item = await addPlanItem(db, {
        userId: USER,
        dayTypeId: allenamento,
        mealSlotId,
        food: RISO,
        quantity: 100,
        now: NOW,
      });
      ids.push(item.id);
    }
    return {
      ids,
      left: async () =>
        (await planFor(db, USER, allenamento)).map(({ id }) => id),
    };
  }

  it("toglie tutte le voci, sopra la versione di prima anche con l orologio indietro", async () => {
    const { ids, left } = await added();
    await deletePlanItems(db, OTHER, ids, later(1));
    expect(await left()).toEqual(ids);
    await deletePlanItems(db, USER, ids, later(-60));
    expect(await left()).toEqual([]);
    const rows = await db.getAllAsync<{ updated_at: string }>(
      "SELECT updated_at FROM plan_item",
    );
    expect(rows.every((row) => row.updated_at > NOW.toISOString())).toBe(true);
  });

  it("se una scrittura fallisce non ne toglie nessuna, e riprovando le toglie", async () => {
    const { ids, left } = await added();
    await db.execAsync(`CREATE TRIGGER blocca BEFORE UPDATE ON plan_item WHEN OLD.id = '${ids[1]}'
      BEGIN SELECT RAISE(ABORT, 'bloccata'); END`);
    await expect(deletePlanItems(db, USER, ids, later(1))).rejects.toThrow(
      "bloccata",
    );
    expect(await left()).toEqual(ids);
    await db.execAsync("DROP TRIGGER blocca");
    await deletePlanItems(db, USER, ids, later(2));
    expect(await left()).toEqual([]);
  });
});

describe("voci previste di un giorno", () => {
  it("le voci del piano non ancora confermate quel giorno sono previste", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const pollo = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: POLLO,
      quantity: 300,
      now: later(1),
    });
    expect(
      (await pendingPlan(db, USER, DATE, allenamento)).map((i) => i.id),
    ).toEqual([riso.id, pollo.id]);

    const entry = await confirmPlanItem(db, {
      userId: USER,
      date: DATE,
      item: riso,
      amount: { quantity: 120, pieces: null },
      now: later(2),
    });
    expect(entry).toMatchObject({
      foodName: "Riso",
      quantity: 120,
      mealSlotId: pranzo,
      planItemId: riso.id,
    });
    expect(
      (await pendingPlan(db, USER, DATE, allenamento)).map((i) => i.id),
    ).toEqual([pollo.id]);
    // Un altro giorno ha ancora tutto il piano da fare.
    expect(await pendingPlan(db, USER, "2026-11-22", allenamento)).toHaveLength(
      2,
    );
  });

  it("eliminare la voce confermata riporta la voce prevista", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const entry = await confirmPlanItem(db, {
      userId: USER,
      date: DATE,
      item: riso,
      amount: { quantity: 100, pieces: null },
      now: later(1),
    });
    await deleteEntry(db, USER, entry.id, later(2));
    expect(await pendingPlan(db, USER, DATE, allenamento)).toHaveLength(1);
  });

  it("una voce registrata a mano non conta come prevista confermata", async () => {
    const { pranzo, allenamento } = await setup();
    await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    await addEntry(db, {
      userId: USER,
      date: DATE,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: later(1),
    });
    expect(await pendingPlan(db, USER, DATE, allenamento)).toHaveLength(1);
    expect((await entriesForDay(db, USER, DATE))[0]?.planItemId).toBeNull();
  });
});

describe("una voce del piano si conferma una volta sola al giorno", () => {
  it("il database rifiuta una seconda conferma della stessa voce nello stesso giorno", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    await confirmPlanItem(db, {
      userId: USER,
      date: DATE,
      item: riso,
      amount: { quantity: 100, pieces: null },
      now: later(1),
    });
    await expect(
      confirmPlanItem(db, {
        userId: USER,
        date: DATE,
        item: riso,
        amount: { quantity: 100, pieces: null },
        now: later(2),
      }),
    ).rejects.toThrow(
      /diary_entry\.user_id, diary_entry\.date, diary_entry\.plan_item_id/,
    );
  });

  it("eliminata la conferma, la voce si può confermare di nuovo", async () => {
    const { pranzo, allenamento } = await setup();
    const riso = await addPlanItem(db, {
      userId: USER,
      dayTypeId: allenamento,
      mealSlotId: pranzo,
      food: RISO,
      quantity: 100,
      now: NOW,
    });
    const first = await confirmPlanItem(db, {
      userId: USER,
      date: DATE,
      item: riso,
      amount: { quantity: 100, pieces: null },
      now: later(1),
    });
    await deleteEntry(db, USER, first.id, later(2));
    await expect(
      confirmPlanItem(db, {
        userId: USER,
        date: DATE,
        item: riso,
        amount: { quantity: 120, pieces: null },
        now: later(3),
      }),
    ).resolves.toMatchObject({ quantity: 120 });
  });
});

describe('"Conferma tutto"', () => {
  async function twoPlanned() {
    const { pranzo, allenamento } = await setup();
    for (const [index, item] of [RISO, POLLO].entries()) {
      await addPlanItem(db, {
        userId: USER,
        dayTypeId: allenamento,
        mealSlotId: pranzo,
        food: item,
        quantity: 100,
        now: later(index),
      });
    }
    const pending = () => pendingPlan(db, USER, DATE, allenamento);
    return { items: await pending(), pending };
  }

  it("conferma le voci nell ordine del piano e restituisce gli id creati", async () => {
    const { items, pending } = await twoPlanned();
    const ids = await confirmPlanItems(db, {
      userId: USER,
      date: DATE,
      items,
      now: later(2),
    });
    const entries = await entriesForDay(db, USER, DATE);
    expect(entries.map((e) => [e.id, e.foodName, e.planItemId])).toEqual([
      [ids[0], "Riso", items[0]?.id],
      [ids[1], "Petto di pollo", items[1]?.id],
    ]);
    expect(await pending()).toEqual([]);
  });

  it("se una voce è già confermata non ne conferma nessuna", async () => {
    const { items, pending } = await twoPlanned();
    await confirmPlanItem(db, {
      userId: USER,
      date: DATE,
      item: items[1]!,
      now: later(2),
    });
    await expect(
      confirmPlanItems(db, { userId: USER, date: DATE, items, now: later(3) }),
    ).rejects.toThrow(/plan_item_id/);
    expect((await pending()).map((i) => i.foodName)).toEqual(["Riso"]);
  });
});

describe("vincoli del database", () => {
  it("rifiuta grammi zero o negativi nel piano", async () => {
    const { pranzo, allenamento } = await setup();
    await expect(
      addPlanItem(db, {
        userId: USER,
        dayTypeId: allenamento,
        mealSlotId: pranzo,
        food: RISO,
        quantity: 0,
        now: NOW,
      }),
    ).rejects.toThrow(/plan_item_quantity_positive/);
  });
});
