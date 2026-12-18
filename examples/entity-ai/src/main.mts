import { defineMod } from "@dec-development/rimeweave";
import "./entities.mts";

export default defineMod(({ firstSeen }) => {
  firstSeen((player) =>
    player.message(
      "Summon entity_ai:guardian, entity_ai:herdwisp or entity_ai:nightwatch to observe native AI.",
    ),
  );
});
