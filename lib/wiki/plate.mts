/** Engraved contours and compass for the field-guide plate. No external assets. */
export function plate() {
  function coast(x: number, y: number, phase: number, scale: number) {
    const contours = Array.from({ length: 25 }, (_, i) => {
      const points = Array.from({ length: 190 }, (_, j) => {
        const a = (j * Math.PI) / 95;
        const r =
          70 +
          i * 11 +
          14 * Math.sin(a * 3 + phase) +
          13 * Math.sin(a * 6 + i * 0.045) +
          6 * Math.cos(a * 11 + phase) +
          3 * Math.cos(a * 17 - i * 0.13);
        return (Math.cos(a) * r * 1.4).toFixed(1) + "," + (Math.sin(a) * r).toFixed(1);
      });
      return `<polygon points="${points.join(" ")}" stroke-width="${i % 5 === 0 ? 1.2 : 0.65}"/>`;
    });
    return `<g transform="translate(${x} ${y}) rotate(-32) scale(${scale})">${contours.join("")}</g>`;
  }
  return `<div class="plate" aria-hidden="true">
   <svg viewBox="0 0 1000 760" preserveAspectRatio="none" class="chart" stroke="currentColor" fill="none">
    ${coast(1040, 44, 2, 1.12)}${coast(-40, 665, 0, 0.95)}
   </svg>
   <div class="axis"></div>
   <svg class="compass" viewBox="-54 -66 108 120" fill="none" stroke="currentColor">
    <text x="0" y="-48" text-anchor="middle" stroke="none" fill="currentColor" font-family="Georgia" font-size="13">N</text>
    <circle r="35" stroke-dasharray="1 3.58" stroke-width="3"/>
    <circle r="31"/><circle r="20" stroke-width=".6"/>
    <path d="M-43 0H43M0 -43V43M-21 21L21 -21M21 21L-21 -21" stroke-width=".8"/>
    <g transform="rotate(18)"><path d="M0 -43L7 0L0 43L-7 0Z" fill="var(--paper)"/>
    <path d="M0 -43L7 0H0Z M0 43L-7 0H0Z" fill="currentColor"/><circle r="3.4" fill="var(--paper)"/></g>
   </svg>
   <div class="cast"></div>
  </div>`;
}
