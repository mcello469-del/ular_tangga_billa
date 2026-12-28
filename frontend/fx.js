// Efek tampilan saja; tidak mengubah aturan permainan.
(() => {
    const board = document.querySelector("#board, #host-board");
    if (board && window.StairBoard) {
        const { snakes, ladders, snakeCurve } = window.StairBoard;
        window.SNAKES = snakes;
        window.LADDERS = ladders;
        const wrap = document.createElement("div");
        wrap.className = "board-wrap";
        board.before(wrap);
        wrap.append(board);
        const paths = Object.entries(snakes).map(([from, to]) =>
            `<path id="snake${from}" d="${snakeCurve(+from, to)}" fill="none"/>`).join("");
        wrap.insertAdjacentHTML("beforeend", `<svg class="motion-paths" viewBox="0 0 100 100" aria-hidden="true">${paths}</svg>`);
    }

    // Pilihan karakter berupa tombol
    const select = document.querySelector("#character");
    if (select) {
        const grid = document.createElement("div");
        grid.className = "characters";
        [...select.options].forEach((option, i) => {
            const button = document.createElement("button");
            const [icon, name] = option.value.split(" ");
            button.type = "button";
            button.innerHTML = `<span>${icon}</span>${name}`;
            button.setAttribute("aria-pressed", i === 0);
            button.onclick = () => {
                select.selectedIndex = i;
                [...grid.children].forEach(b => b.setAttribute("aria-pressed", b === button));
            };
            grid.append(button);
        });
        select.hidden = true;
        select.style.display = "none";
        select.closest("label").after(grid);
        document.querySelector("#name").addEventListener("keydown", e => {
            if (e.key === "Enter") document.querySelector("#join").click();
        });
    }

    // Tombol salin kode room
    const code = sessionStorage.getItem("hostRoom");
    const lobby = document.querySelector("#host-room");
    if (lobby && code) {
        const copy = document.createElement("button");
        copy.textContent = "Copy code";
        copy.onclick = async () => {
            try {
                await navigator.clipboard.writeText(code);
                copy.textContent = "Code copied";
            } catch {
                copy.textContent = "Copy manually: " + code;
            }
        };
        lobby.after(copy);
    }

    // Konfeti saat ada pemenang
    let celebrated = false;
    new MutationObserver(async () => {
        const win = document.querySelector("#win-effect, #host-winner");
        if (celebrated || !win || !win.offsetParent) return;
        celebrated = true;
        await window.Board3D?.celebrate(win.textContent.trim());
        for (let i = 0; i < 90; i++) {
            const piece = document.createElement("i");
            piece.className = "confetti";
            piece.style.cssText = `left:${Math.random()*100}vw;animation-delay:${Math.random()*1.5}s;background:${["#ffc93c","#e8553e","#4bb58c","#fff"][i%4]}`;
            document.body.append(piece);
            setTimeout(() => piece.remove(), 5000);
        }
    }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ["style"]});
})();
