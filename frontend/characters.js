// Karakter bergerak dan papan 3D (hanya tampilan).
(() => {
    const KINDS = {
        Panda:   ["#fff", "#222", "#fff", "round"],
        Fox:   ["#f07a2b", "#8c3b12", "#fff1df", "point"],
        Tiger: ["#f7a81b", "#3a2108", "#fff1c9", "round"],
        Frog:   ["#55b948", "#2b7a2b", "#d9f5a8", "frog"],
        Monkey:  ["#9a6237", "#5d371c", "#f2c99a", "side"],
        Penguin: ["#2d3b55", "#f49a1a", "#fff", "none"],
        Cat:  ["#8d96a6", "#454c5c", "#eef0f4", "point"],
        Dog:  ["#d9a566", "#7a4a22", "#fbe7c6", "floppy"],
        Rabbit: ["#f3e9ee", "#c9789a", "#fff", "long"],
        Lion:   ["#f2c14e", "#b5651d", "#fdeab5", "mane"],
        Bear: ["#6f4a34", "#3f291c", "#cfa883", "round"],
        Chicken:    ["#fffdf5", "#e8553e", "#fff0c2", "comb"]
    };
    const oval = (x, y, rx, ry, fill, cls = "") =>
        `<ellipse class="${cls}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;

    function art(character = "") {
        const name = Object.keys(KINDS).find(k => character.includes(k)) || "Panda";
        const [body, dark, belly, ear] = KINDS[name];
        const both = f => f(1) + f(-1);
        const ears = {
            round: both(s => oval(30 + 17 * s, 11, 8, 8, dark)),
            point: both(s => `<path d="M${30+6*s} 14L${30+22*s} 0L${30+22*s} 25Z" fill="${body}" stroke="${dark}" stroke-width="2"/>`),
            frog:  both(s => oval(30 + 11 * s, 12, 9, 9, body)),
            side:  both(s => oval(30 + 22 * s, 27, 8, 9, belly)),
            none: "",
            floppy: both(s => oval(30 + 21 * s, 26, 7, 16, dark)),
            long:  both(s => oval(30 + 10 * s, 2, 7, 18, body) + oval(30 + 10 * s, 2, 3, 13, dark)),
            mane:  oval(30, 28, 29, 28, dark),
            comb:  oval(22, 8, 6, 7, dark) + oval(30, 5, 6, 9, dark) + oval(38, 8, 6, 7, dark)
        }[ear];
        const eyeY = ear === "frog" ? 13 : 24;
        return `<svg viewBox="0 0 60 76">
            ${both(s => oval(30 + 10 * s, 71, 9, 5, dark, s > 0 ? "foot" : "foot left"))}
            ${both(s => oval(30 + 17 * s, 53, 5, 12, name === "Penguin" ? body : dark, s > 0 ? "arm" : "arm left"))}
            ${oval(30, 56, 17, 16, body)}${oval(30, 59, 11, 11, belly)}
            <g class="head">${ears}${oval(30, 27, 22, 20, body)}${oval(30, 33, 14, 11, belly)}
            ${name === "Panda" ? both(s => oval(30 + 9 * s, 25, 7, 8, dark)) : ""}
            ${name === "Tiger" ? `<path d="M30 8v9M19 11l4 7M41 11l-4 7M9 29h8M51 29h-8" stroke="${dark}" stroke-width="3"/>` : ""}
            <g class="eyes">${both(s => oval(30 + 9 * s, eyeY, 4, 5, "#fff") + oval(30 + 9 * s, eyeY + 1, 2.5, 3, "#111"))}</g>
            ${name === "Cat" ? `<path d="M4 30l15 2M4 38l15-3M56 30l-15 2M56 38l-15-3" stroke="${dark}" stroke-width="1.2"/>` : ""}
            ${name === "Penguin" || name === "Chicken" ? `<path d="M23 31h14l-7 9Z" fill="${name === "Chicken" ? "#f49a1a" : dark}"/>` : oval(30, 32, 3, 2, "#222") + `<path d="M24 37q6 5 12 0" fill="none" stroke="#222" stroke-width="1.6"/>`}
            </g></svg>`;
    }

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const point = n => window.StairBoard.point(n);
    const pieces = new Map();
    let layer;

    function place(piece, [x, y], seconds) {
        piece.xy = [x, y];
        const { anchor, width, height } = window.StairBoard;
        const [sx, sy] = anchor(x, y, Boolean(piece.el.closest(".flat")));
        piece.el.style.transition = `left ${seconds}s linear, top ${seconds}s linear`;
        piece.el.style.left = sx / width * 100 + "%";
        piece.el.style.top = sy / height * 100 + "%";
        piece.el.style.zIndex = Math.round(y);
    }
    const spot = piece => {
        const [x, y] = point(piece.pos);
        return [x + [0, -3, 3, -2, 2, 0][piece.slot % 6], y + [0, 1, -1, -2, 2, -3][piece.slot % 6]];
    };

    async function walk(piece, from, to, onStep) {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            place(piece, spot(piece), 0);
            return;
        }
        const jumps = { ...window.LADDERS, ...window.SNAKES };
        const start = Object.keys(jumps).map(Number)
            .find(s => jumps[s] === to && s > from && s <= from + 6);
        const end = start ?? to, step = end > from ? 1 : -1;
        piece.el.classList.add("walk");
        for (let n = from; n !== end;) {
            n += step;
            place(piece, point(n), .28);
            onStep?.();
            await sleep(300);
        }
        piece.el.classList.remove("walk");
        if (start) {
            const snake = document.querySelector("#snake" + start);
            piece.el.classList.add(snake ? "slide" : "walk");
            if (snake) {
                const length = snake.getTotalLength();
                for (let k = 1; k <= 30; k++) {
                    const p = snake.getPointAtLength(length * k / 30);
                    place(piece, [p.x, p.y], .04);
                    await sleep(40);
                }
            } else {
                place(piece, point(to), 1);
                await sleep(1000);
            }
            piece.el.classList.remove("slide", "walk");
        }
        place(piece, spot(piece), .2);
    }

    function update(players, onStep) {
        if (!layer) return;
        const used = {}, alive = new Set();
        players.forEach(player => {
            const pos = Number(player.position) || 0;
            const slot = used[pos] = (used[pos] ?? -1) + 1;
            alive.add(player.id);
            let piece = pieces.get(player.id);
            if (!piece) {
                const el = document.createElement("div");
                el.className = "piece";
                el.innerHTML = art(player.character) + "<span></span>";
                el.lastChild.textContent = player.name;
                layer.append(el);
                pieces.set(player.id, piece = { el, pos, slot, name: player.name, character: player.character, queue: Promise.resolve() });
                place(piece, spot(piece), 0);
                return;
            }
            const from = piece.pos, moved = from !== pos, shifted = slot !== piece.slot;
            piece.pos = pos;
            piece.slot = slot;
            if (moved) piece.queue = piece.queue.then(() => walk(piece, from, pos, onStep));
            else if (shifted) piece.queue = piece.queue.then(() => place(piece, spot(piece), .2));
        });
        pieces.forEach((piece, id) => {
            if (!alive.has(id)) { piece.el.remove(); pieces.delete(id); }
        });
    }

    async function celebrate(fallback) {
        const find = () => [...pieces.values()].find(p => p.pos === 100);
        const winner = find();
        await winner?.queue;
        const modal = document.createElement("div");
        modal.className = "winner-modal";
        modal.setAttribute("role", "dialog");
        modal.innerHTML = `<div>${winner ? art(winner.character) : ""}<h2></h2><p>Reached square 100!</p><button>Close</button></div>`;
        modal.querySelector("h2").textContent = winner ? `🏆 ${winner.name} wins!` : fallback;
        modal.querySelector("button").onclick = () => modal.remove();
        document.body.append(modal);
    }

    window.Board3D = { art, update, celebrate, idle: id => pieces.get(id)?.queue };

    // fx.js sudah membungkus papan; siapkan panggung 3D
    document.addEventListener("DOMContentLoaded", () => {
        const wrap = document.querySelector(".board-wrap");
        if (wrap) {
            const stage = document.createElement("div");
            stage.className = "stage";
            stage.append(...wrap.children);
            layer = document.createElement("div");
            layer.className = "pieces";
            stage.append(layer);
            const surface = document.createElement("div");
            surface.className = "board-surface";
            stage.insertBefore(surface, layer);
            const toolbar = document.createElement("div");
            toolbar.className = "board-toolbar";
            const key = document.createElement("span");
            key.innerHTML = '<i></i> Ladder <i></i> Snake';
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.textContent = "3D view";
            toggle.setAttribute("aria-pressed", "true");
            const drawSurface = (flat) => {
                surface.innerHTML = window.StairBoard.render({ flat });
            };
            toggle.onclick = () => {
                const flat = wrap.classList.toggle("flat");
                toggle.setAttribute("aria-pressed", String(!flat));
                drawSurface(flat);
                pieces.forEach(p => place(p, p.xy, 0));
            };
            toolbar.append(key, toggle);
            wrap.append(toolbar, stage);
            drawSurface(false);
        }
        document.querySelectorAll(".characters button").forEach(b => {
            const icon = b.querySelector("span");
            icon.innerHTML = art(b.textContent);
        });
    });
})();
