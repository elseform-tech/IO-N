/** A button for something that cannot be undone. The first press arms it; only a second one acts. */
export function arm(button, holder, act, onArm) {
  let timer;
  const calm = () => { clearTimeout(timer); holder.classList.remove('armed'); onArm?.(false); };
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (holder.classList.contains('armed')) { calm(); act(); return; }
    holder.classList.add('armed');
    onArm?.(true);
    timer = setTimeout(calm, 4000);
  });
  holder.addEventListener('pointerleave', () => { if (holder.classList.contains('armed')) calm(); });
  return calm;
}
