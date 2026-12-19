import { defineMod } from "@dec-development/rimeweave";

export default defineMod(({ firstSeen }) => {
  firstSeen(player => player.message("Built with a project compiler backend"));
});
