// Bố cục cây cho sơ đồ căn chỉnh: mỗi lá chiếm một ô, cha đứng giữa các con.
export function layoutTree(roots, { vertical = false, w = 220, h = 92, gapMain = 48, gapCross = 14 } = {}) {
  const nodes = [];
  const links = [];
  let slot = 0;
  let maxDepth = 0;
  const place = (n, depth) => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = (n.kids || []).map((k) => place(k, depth + 1));
    const cross = kids.length ? (kids[0].cross + kids[kids.length - 1].cross) / 2 : slot++;
    const me = { g: n, depth, cross };
    me.x = vertical ? cross * (w + gapCross) : depth * (w + gapMain);
    me.y = vertical ? depth * (h + gapMain) : cross * (h + gapCross);
    nodes.push(me);
    for (const k of kids) links.push({ from: me, to: k });
    return me;
  };
  roots.forEach((r) => place(r, 0));
  const last = Math.max(slot - 1, 0);
  return {
    nodes,
    links: links.map(({ from, to }) => {
      const a = vertical ? [from.x + w / 2, from.y + h] : [from.x + w, from.y + h / 2];
      const b = vertical ? [to.x + w / 2, to.y] : [to.x, to.y + h / 2];
      const d = vertical
        ? `M${a[0]} ${a[1]} C${a[0]} ${a[1] + gapMain / 2} ${b[0]} ${b[1] - gapMain / 2} ${b[0]} ${b[1]}`
        : `M${a[0]} ${a[1]} C${a[0] + gapMain / 2} ${a[1]} ${b[0] - gapMain / 2} ${b[1]} ${b[0]} ${b[1]}`;
      return { key: `${from.g.id}-${to.g.id}`, d };
    }),
    width: vertical ? last * (w + gapCross) + w : maxDepth * (w + gapMain) + w,
    height: vertical ? maxDepth * (h + gapMain) + h : last * (h + gapCross) + h,
    w,
    h
  };
}
