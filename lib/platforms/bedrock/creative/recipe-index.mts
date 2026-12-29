import type { JsonControl } from "../ui/ui-animation.mts";
import type { CatalogBatch } from "./creative-layout.mts";
import { view } from "./grid-primitives.mts";

function balanced(terms: string[], operator: string): string {
  if (terms.length === 1) return terms[0];
  const half = Math.ceil(terms.length / 2);
  return (
    "(" +
    balanced(terms.slice(0, half), operator) +
    " " +
    operator +
    " " +
    balanced(terms.slice(half), operator) +
    ")"
  );
}

// For a batch of N items, sample the first and last k slots at the same
// displacement. The two native indices differ by N-k. A single bucket of k
// possible origins needs only two reads, regardless of how many tabs are open.
function landmarks(batch: CatalogBatch) {
  const names = batch.members.map((m) => m.displayName ?? m.id);
  // A tooltip can contain formatting or a second line. Avoid pairs that
  // would also match another position in this batch (including substrings).
  for (let stride = Math.min(16, names.length - 1); stride > 1; stride--) {
    const end = names.length - stride;
    const pairs = names.slice(0, stride).map((first, i) => [first, names[end + i]]);
    if (
      pairs.every(
        ([a, b], i) => !pairs.some(([x, y], j) => i !== j && x.includes(a) && y.includes(b)),
      )
    )
      return pairs;
  }
  return [[names[0], names[names.length - 1]]];
}

// Bedrock 1.26's Items category ends in loom, four collapsible groups
// (banner patterns, sherds, templates and chains), then four loose items
// ending in the ominous trial key. Touch clients can expose the modifiers
// even when the offscreen recipe tooltips are empty. Check both edges of
// the run: one more item AFTER a 161-slot prefix must not look like 162.
function stockItems(name: string, bag: JsonControl, bindings: JsonControl[], shortViews: boolean) {
  const controls: JsonControl[] = [];
  const modifier = (i: number) => "#rw_modifier_" + i;
  for (let i = 152; i <= 158; i++) {
    const id = name + "_stock_" + i;
    controls.push({
      [id]: {
        type: "panel",
        size: [0, 0],
        collection_index: i,
        property_bag: { "#container_item_modifier": 0 },
        bindings: [
          {
            binding_type: "collection",
            binding_collection_name: "recipe_book",
            binding_name: "#container_item_modifier",
            binding_condition: "always_when_visible",
          },
        ],
      },
    });
    bag[modifier(i)] = 0;
    bindings.push(view("#container_item_modifier", modifier(i), id));
  }
  const signatures = [161, 162].map((start) => {
    const run = [8, 7, 6, 5].map((d) => "(" + modifier(start - d) + " = 2)");
    const loose = [9, 4].map((d) => "(" + modifier(start - d) + " = 0)");
    if (!shortViews) return "(" + balanced([...loose, ...run], "and") + " * " + start + ")";
    const match = "#rw_run_" + start;
    bag[match] = false;
    bindings.push(view(balanced(run, "and"), match));
    return "((" + match + " and " + balanced(loose, "and") + ") * " + start + ")";
  });
  if (shortViews) {
    for (const [i, signature] of signatures.entries()) {
      const id = "#rw_stock_" + i;
      bag[id] = 0;
      bindings.push(view(signature, id));
    }
    bindings.push(view("(#rw_stock_0 + #rw_stock_1)", "#rw_stock"));
  } else bindings.push(view(balanced(signatures, "+"), "#rw_stock"));
  return {
    [name + "_stock"]: {
      type: "stack_panel",
      orientation: "vertical",
      size: [0, 0],
      collection_name: "recipe_book",
      controls,
    },
  };
}

export function catalogIndex(
  ui: JsonControl,
  batch: CatalogBatch,
  name: string,
  active: JsonControl[],
  limit: number,
  checkStockItems: boolean,
  fixedStart?: number,
  stockStart?: number,
  shortViews = false,
) {
  const total = batch.members.length;
  const read = (field: string, alias?: string) => ({
    binding_type: "collection",
    binding_collection_name: "recipe_book",
    binding_name: field,
    ...(alias ? { binding_name_override: alias } : {}),
    binding_condition: "always_when_visible",
  });
  const bindings: JsonControl[] = [...active, read("#recipe_book_total_items", "#rw_count")];
  // A pinned, terminal batch needs no offscreen text, group scans, or
  // inherited calibration variables. Keep the count guard outside the slots.
  if (fixedStart !== undefined) {
    const count = fixedStart + total;
    if (!Number.isSafeInteger(count) || fixedStart < 0)
      throw Error("Invalid Bedrock creative prefix for " + batch.host);
    return {
      [name]: {
        type: "panel",
        size: [0, 0],
        visible: false,
        property_bag: { "#rw_count": 0, "#rw_ready": false },
        bindings: [...bindings, view("(#rw_count = " + count + ")", "#rw_ready")],
      },
    };
  }
  const pairs = landmarks(batch);
  const stride = pairs.length;
  const distance = total - stride;
  const probe = name + "_landmark";
  const watch = (expr: string, target: string, source?: string) => ({
    ...view(expr, target, source),
    binding_condition: "always_when_visible",
  });

  // Let a recipe grid assign each native slot by its position. A panel with
  // collection_index alone can expose a count but no item data. Keep the
  // name reads separate from the pair checks, outside the slot context.
  const cell = name + "_cell";
  const width = 32;
  const height = Math.ceil((limit + total - 1) / width);
  const cells = new Map<number, JsonControl>();
  ui[cell] = {
    type: "panel",
    size: [1, 1],
    bindings: [read("#recipe_hover_text")],
  };
  function sample(index: number) {
    const id = name + "_slot_" + index;
    cells.set(index, {
      [id + "@crafting." + cell]: { grid_position: [index % width, Math.floor(index / width)] },
    });
    return id;
  }
  const marker: JsonControl = { "#rw_hit": 0, "#rw_first": "" };
  const reads: JsonControl[] = [watch("#recipe_hover_text", "#rw_first", "$rw_first_cell")];
  if (distance) {
    marker["#rw_end"] = "";
    reads.push(watch("#recipe_hover_text", "#rw_end", "$rw_last_cell"));
  }
  // Reserve zero for a miss. Two matching pairs always exceed the limit.
  const radix = limit + 1;
  function contains(text: string, key: string, title: string) {
    marker[key] = title;
    return "(not ((" + text + " - " + key + ") = " + text + "))";
  }
  const terms = pairs.map(([first, last], j) => {
    const a = contains("#rw_first", "#rw_a" + j, first);
    const match = distance ? "(" + a + " and " + contains("#rw_end", "#rw_b" + j, last) + ")" : a;
    return "(" + match + " * " + (radix + stride - j) + ")";
  });
  const chunks: string[] = [];
  // Keep the paired predicates and count guards in short view expressions.
  const perMatch = shortViews ? 1 : 2;
  for (let start = 0; start < terms.length; start += perMatch) {
    const id = "#match_" + start;
    marker[id] = 0;
    reads.push(watch(balanced(terms.slice(start, start + perMatch), "+"), id));
    chunks.push(id);
  }
  if (shortViews && chunks.length > 8) {
    const halves = [chunks.slice(0, 8), chunks.slice(8)];
    chunks.length = 0;
    for (const [i, half] of halves.entries()) {
      const id = "#rw_hits_" + i;
      marker[id] = 0;
      reads.push(watch("(" + balanced(half, "+") + " + 0)", id));
      chunks.push(id);
    }
  }
  reads.push(watch("(" + balanced(chunks, "+") + " + 0)", "#rw_hit"));
  ui[probe] = { type: "panel", size: [1, 1], property_bag: marker, bindings: reads };

  const children: JsonControl[] = [];
  const profile = "$" + name + "_";
  const bag: JsonControl = {
    "#rw_count": 0,
    "#rw_base": -1,
    "#rw_ready": false,
    "#rw_stock": 0,
    "#rw_use_stock": false,
    "#rw_use_snapshot": false,
    "#rw_snapshot_size": profile + "size",
    "#rw_snapshot_start": profile + "start",
  };
  const stock = checkStockItems ? [stockItems(name, bag, bindings, shortViews)] : [];
  let parts: string[] = [];
  for (let offset = 0; offset < limit; offset += stride) {
    const id = name + "_p" + offset;
    const index = offset + stride - 1;
    const last = index + distance;
    children.push({
      [id + "@crafting." + probe]: {
        $rw_first_cell: sample(index),
        ...(distance ? { $rw_last_cell: sample(last) } : {}),
      },
    });
    const hit = "#hit_" + offset;
    bag[hit] = 0;
    bindings.push(watch("#rw_hit", hit, id));
    // Hidden cells may retain their last value when the native list shrinks.
    parts.push(
      "((" + hit + " + ((" + hit + " > 0) * " + offset + ")) * (#rw_count > " + last + "))",
    );
  }
  for (let depth = 0; parts.length > 1; depth++) {
    const current = parts;
    parts = [];
    const width = shortViews && !depth ? 2 : 4;
    for (let j = 0; j < current.length; j += width) {
      const id = "#sum_" + depth + "_" + j;
      bag[id] = 0;
      bindings.push(watch("(" + balanced(current.slice(j, j + width), "+") + " + 0)", id));
      parts.push(id);
    }
  }
  // Only a unique pair of titles may resolve a shifted batch. For an
  // unmodified category require an exact fit after the native group run.
  // A map snapshot cannot overrule contradictory native evidence.
  const sum = parts[0];
  if (shortViews && stockStart !== undefined) {
    // Positive evidence that the batch moved (including ambiguous matches)
    // must veto the compiled collection_index, even for the same total size.
    const mismatch = (field: string, value: number) =>
      "((" + field + " > 0) and (not (" + field + " = " + value + ")))";
    bag["#rw_conflict"] = false;
    bag["#rw_other_layout"] = false;
    bag["#rw_recalibrated"] = false;
    bindings.push(
      view("(" + mismatch(sum, radix + 1 + stockStart) + " or " +
        mismatch("#rw_stock", stockStart) + ")", "#rw_other_layout"),
      view("((#rw_snapshot_size > 0) and (not ((#rw_snapshot_start = " +
        stockStart + ") and (#rw_snapshot_size = " + (stockStart + total) + "))))", "#rw_recalibrated"),
      view("(#rw_other_layout or (#rw_recalibrated or ((#rw_snapshot_start = -1) or " +
        "(#rw_snapshot_size = -1))))", "#rw_conflict"),
    );
  }
  const compatible = "((#rw_stock = 0) or (#rw_stock = #rw_snapshot_start))";
  if (shortViews) {
    bag["#rw_compatible"] = false;
    bindings.push(view(compatible, "#rw_compatible"));
  }
  bindings.push(
    view(
      "((" + sum + " = 0) and ((#rw_stock > 0) and (#rw_count = (#rw_stock + " + total + "))))",
      "#rw_use_stock",
    ),
    view(
      "(((" +
        sum +
        " = 0) and (not #rw_use_stock)) and ((#rw_count = #rw_snapshot_size) and " +
        (shortViews ? "#rw_compatible" : compatible) + "))",
      "#rw_use_snapshot",
    ),
    view(
      "(((" +
        sum +
        " - " +
        (radix + 1) +
        ") + (#rw_use_stock * (#rw_stock + " +
        (radix + 1) +
        "))) + (#rw_use_snapshot * (#rw_snapshot_start + " +
        (radix + 1) +
        ")))",
      "#rw_base",
    ),
    view(
      "(((not (#rw_base < 0)) and (#rw_base < " +
        limit +
        ")) and (#rw_count > (#rw_base + " +
        (total - 1) +
        ")))",
      "#rw_ready",
    ),
  );
  return {
    [name]: {
      type: "panel",
      // When offscreen tooltips and modifiers are unavailable, a measured
      // vanilla prefix is valid only for an exact fit with no conflicting probes.
      [profile + "size|default"]: stockStart === undefined ? -1 : stockStart + total,
      [profile + "start|default"]: stockStart ?? -1,
      size: [width, height],
      visible: false,
      property_bag: bag,
      bindings,
      controls: [
        {
          [name + "_source"]: {
            type: "grid",
            size: [width, height],
            grid_dimensions: [width, height],
            collection_name: "recipe_book",
            bindings: [read("#recipe_book_total_items", "#maximum_grid_items")],
            controls: [...cells.values()],
          },
        },
        ...stock,
        ...children,
      ],
    },
  };
}
