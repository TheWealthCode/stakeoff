// Small canvas effects shared by Connect 4 and checkers.
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function burst(bits, x, y, colour, count) {
  if (calm()) return;
  while (count--) {
    const a = Math.random() * 7, v = 2 + Math.random() * 7;
    bits.push({ x, y, dx: Math.cos(a) * v, dy: Math.sin(a) * v - 3, life: 1, colour });
  }
}

export function drawBits(ctx, bits) {
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.x += b.dx; b.y += b.dy; b.dy += 0.3; b.life -= 0.018;
    if (b.life <= 0) { bits.splice(i, 1); continue; }
    ctx.globalAlpha = b.life; ctx.fillStyle = b.colour; ctx.fillRect(b.x - 6, b.y - 6, 12, 12);
  }
  ctx.globalAlpha = 1;
}
