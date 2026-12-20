import { Reveal } from "../../shared/reveal.mts";
import {
  defineHud,
  component,
  Preview,
  Column,
  Row,
  Text,
  Progress,
  Visible,
} from "@dec-development/rimeweave/ui";

const EnergyBar = component((energy: number, maximum: number) => {
  const percent = Math.round((energy / maximum) * 100);
  return Column(
    [
      Row(
        [
          Text("ENERGY", { width: 76, height: 12, color: "#ffffff" }),
          Text(`${energy} / ${maximum}`, { width: 72, height: 12, align: "right" }),
        ],
        { gap: 4 },
      ),
      Reveal(
        Progress(percent / 100, { width: 152, height: 7, color: "#69c9db", background: "#28485c" }),
      ),
    ],
    { gap: 4 },
  );
});

type ExpeditionState = { energy: number; status: string; warning: boolean };

export const Expedition = Preview((state: Readonly<ExpeditionState>) => {
  const maximum = 100;
  return Column(
    [
      Text("WINTER EXPEDITION", { width: 152, height: 11, color: "#c5e7ff" }),
      Text(state.status, { width: 152, height: 10, color: "#9cc8dc" }),
      EnergyBar(state.energy, maximum),
      Visible(
        state.warning || state.energy < 25,
        Text("LOW ENERGY", { width: 152, height: 10, color: "#ffcc88" }),
      ),
    ],
    { padding: 8, gap: 4, background: "#102332df" },
  );
});

export const expedition = defineHud({
  id: "expedition",
  anchor: "top_right",
  offset: [-12, 12],
  state: { energy: 72, status: "探索中", warning: false },
  render: Expedition,
});
