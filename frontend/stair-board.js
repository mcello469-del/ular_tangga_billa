// Shared renderer for the multiplayer board and the standalone board preview.
(() => {
    const snakes = {16:6,47:26,49:11,56:53,62:19,64:60,87:24,93:73,95:75,98:78};
    const ladders = {1:38,4:14,9:31,21:42,28:84,36:44,51:67,71:91,80:100};
    const width = 760, height = 660;
    const point = n => {
        const index = Math.max(1, Math.min(100, n)) - 1;
        const row = Math.floor(index / 10), col = index % 10;
        return [(row % 2 ? 9 - col : col) * 10 + 5, (9 - row) * 10 + 5];
    };
    const rise = y => Math.max(0, Math.min(9, (95 - y) / 10)) * 18;
    const project = (x, y, z) => [101 - .49*y + (5.8 + .006*y) * x, 232 + 3.35*y + .16*x - z];
    const anchor = (x, y, flat = false) => flat ? [94 + x * 5.72, 44 + y * 5.72] : project(x, y, rise(y));
    const fmt = n => Number(n.toFixed(2));
    const pair = ([x, y]) => `${fmt(x)},${fmt(y)}`;
    const polygon = (pts, fill, stroke = "none", sw = 1) =>
        `<polygon points="${pts.map(pair).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    const trace = (d, color, w, extra = "") =>
        `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
    const circle = ([cx, cy], r, fill, extra = "") =>
        `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${r}" fill="${fill}" ${extra}/>`;
    const segment = (a, b) => `M${pair(a)}L${pair(b)}`;

    function snakeCurve(from, to) {
        const [x1, y1] = point(from), [x2, y2] = point(to);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        return `M${x1} ${y1}Q${(x1+mx)/2+7} ${(y1+my)/2} ${mx} ${my}T${x2} ${y2}`;
    }

    function render({ flat = false, filter = "all", selected = "", paths = { snakes, ladders } } = {}) {
        const p = (x, y, z) => flat ? anchor(x, y, true) : project(x, y, z);
        const poly = (coords, fill, stroke, sw) => polygon(coords.map(v => p(...v)), fill, stroke, sw);
        const endpoint = n => anchor(...point(n), flat);
        let scene = "", tiles = "", labels = "", links = "";
        if (!flat) {
            const slab = (top, bottom, topColor, front, right, pad) => {
                const l = -pad, r = 100 + pad, a = -pad, b = 100 + pad;
                return poly([[l,a,top],[r,a,top],[r,b,top],[l,b,top]], topColor, "#163d37", 1.4)
                    + poly([[r,a,top],[r,b,top],[r,b,bottom],[r,a,bottom]], right, "#163d37", 1.4)
                    + poly([[l,b,top],[r,b,top],[r,b,bottom],[l,b,bottom]], front, "#163d37", 1.4);
            };
            scene += `<ellipse cx="376" cy="600" rx="340" ry="33" fill="#173b38" opacity=".16" filter="url(#stair-shadow)"/>`
                + slab(-18,-32,"#3c7563","#18453d","#10372f",4.2)
                + slab(-11,-19,"#6f9b7e","#317362","#225549",3.4);
        } else {
            scene += `<rect x="82" y="32" width="596" height="596" rx="12" fill="#276353" stroke="#173b38" stroke-width="2"/>`;
        }
        for (let row = 9; row >= 0; row--) {
            const y = (9-row)*10, z = row*18, next = z-18;
            if (!flat) {
                tiles += poly([[100,y,z],[100,y+10,z],[100,y+10,-11],[100,y,-11]], row % 2 ? "#3f7765" : "#50816b", "#22564a", 1.2);
            }
            for (let col = 0; col < 10; col++) {
                const x = col*10, n = row*10 + (row % 2 ? 10-col : col+1);
                const special = n === 1 || n === 100, mint = (row+col)%2;
                const fill = special ? "#ffd462" : mint ? "#a9d3be" : "#f9e9c7";
                if (!flat) {
                    tiles += poly([[x,y+10,z],[x+10,y+10,z],[x+10,y+10,Math.max(-11,next)],[x,y+10,Math.max(-11,next)]], special ? "#c08829" : mint ? "#4f8871" : "#b68751", "#37604c", .9);
                }
                tiles += poly([[x,y,z],[x+10,y,z],[x+10,y+10,z],[x,y+10,z]], fill, "#628473", 1.05);
                if (!flat) tiles += trace(segment(p(x+.65,y+9.5,z), p(x+9.35,y+9.5,z)), "#fff5df", 1.15, 'opacity=".7"');
                const [lx, ly] = p(x+1.32, y+(flat ? 3.15 : 4.05), z);
                labels += `<text data-square="${n}" x="${fmt(lx)}" y="${fmt(ly)}" fill="#173b38" stroke="${fill}" stroke-width="3.5" paint-order="stroke" font-size="${special ? 17 : 15}" font-weight="700">${n}</text>`;
                if (special) {
                    const [sx, sy] = p(x+7.35, y+7, z);
                    labels += `<path class="${n === 100 ? "summit-spark" : ""}" transform="translate(${fmt(sx)} ${fmt(sy)})" d="${n === 100 ? "M0-8 2-2 8 0 2 2 0 8-2 2-8 0-2-2Z" : "M-5-5 5 0-5 5Z"}" fill="#6d4715"/>`;
                }
            }
        }
        const group = (kind, from, to, content) => {
            const key = `${kind}-${from}`;
            const faded = (filter !== "all" && filter !== kind) || (selected && selected !== key);
            return `<g data-route="${key}" opacity="${faded ? ".14" : "1"}"><title>${kind === "ladders" ? "Ladder" : "Snake"}: ${from} → ${to}</title>${content}</g>`;
        };
        for (const [from, to] of Object.entries(paths.ladders)) {
            const [ax, ay] = endpoint(+from), [bx, by] = endpoint(to);
            const len = Math.hypot(bx-ax, by-ay), dx = -(by-ay)/len*7, dy = (bx-ax)/len*7;
            let rails = "", rungs = "";
            for (const sign of [-1, 1]) {
                const path = segment([ax+dx*sign,ay+dy*sign], [bx+dx*sign,by+dy*sign]);
                rails += trace(path, "#603d20", 6.6) + trace(path, "#e3a640", 3.9);
            }
            for (let t = 8; t < len; t += 14) {
                const x = ax+(bx-ax)*t/len, y = ay+(by-ay)*t/len;
                const path = segment([x-dx,y-dy], [x+dx,y+dy]);
                rungs += trace(path, "#603d20", 5) + trace(path, "#ffce65", 2.8);
            }
            links += group("ladders", from, to, rungs + rails);
        }
        for (const [from, to] of Object.entries(paths.snakes)) {
            const [ax, ay] = point(+from), [bx, by] = point(to);
            const mx = (ax+bx)/2, my = (ay+by)/2, cx = (ax+mx)/2+7, cy = (ay+my)/2;
            const pts = Array.from({length: 49}, (_, i) => {
                const first = i <= 24, t = (first ? i : i-24)/24, u = 1-t;
                return anchor(
                    first ? u*u*ax+2*u*t*cx+t*t*mx : u*u*mx+2*u*t*(2*mx-cx)+t*t*bx,
                    first ? u*u*ay+2*u*t*cy+t*t*my : u*u*my+2*u*t*(2*my-cy)+t*t*by, flat
                );
            });
            const path = "M" + pts.map(pair).join("L"), [hx, hy] = pts[0], [nx, ny] = pts[1];
            const angle = Math.atan2(hy-ny, hx-nx) * 180/Math.PI;
            links += group("snakes", from, to,
                trace(path, "#67302b", 10)
                + trace(path, "#d65544", 7.4)
                + trace(path, "#ffd096", 2.15, 'stroke-dasharray="1 8"')
                + circle(pts.at(-1), 3.5, "#a4372e")
                + `<g transform="translate(${fmt(hx)} ${fmt(hy)}) rotate(${fmt(angle)})">
                    <path d="M8 0h7m-2 0 3-2m-3 2 3 2" fill="none" stroke="#a4372e" stroke-width="1.4"/>
                    <ellipse rx="10" ry="7.6" fill="#e46a53" stroke="#67302b" stroke-width="1.8"/>
                    ${[-3.35, 3.35].map(y => circle([3.1,y],2.25,"#fff9e7")+circle([3.85,y],1.06,"#173b38")).join("")}
                </g>`);
        }
        return `<svg class="iso" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${flat ? "Flat" : "Ten-tier"} snakes and ladders board, squares 1 through 100" font-family="Fredoka, Nunito, sans-serif">
            <defs><filter id="stair-shadow" x="-20%" y="-90%" width="140%" height="280%"><feGaussianBlur stdDeviation="12"/></filter></defs>
            ${scene}${tiles}${links}${labels}
        </svg>`;
    }

    globalThis.StairBoard = { width, height, point, anchor, render, snakes, ladders, snakeCurve };
})();
