
const room = sessionStorage.getItem("hostRoom");
const token = sessionStorage.getItem("hostToken");

const $ = selector => document.querySelector(selector);

let socket = null;
let refreshTimer = null;
let reconnectTimer = null;
let loading = false;

// =====================================
// PLAYER COLORS
// =====================================

const PLAYER_COLORS = [
    "#2563eb",
    "#dc2626",
    "#16a34a",
    "#9333ea",
    "#ea580c",
    "#0891b2",
    "#db2777",
    "#854d0e",
    "#4f46e5",
    "#0f766e"
];


// =====================================
// ESCAPE HTML
// =====================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}


// =====================================
// FORMAT DATE
// =====================================

function formatDate(value) {
    if (!value) return "-";

    return new Date(value).toLocaleString("en-US", {
        dateStyle: "long",
        timeStyle: "medium"
    });
}


// =====================================
// INITIALIZATION
// =====================================

if (!room || !token) {
    $("#host-room").textContent =
        "Please create a room from the home page first.";

    $("#start").disabled = true;
    $("#history-button").disabled = true;

} else {
    $("#host-room").textContent = "Room code: " + room;

    load();
    connectSocket();

    refreshTimer = setInterval(load, 4000);
}


// =====================================
// WEBSOCKET
// =====================================

function connectSocket() {
    if (!room || !token) return;

    if (
        socket &&
        (
            socket.readyState === WebSocket.CONNECTING ||
            socket.readyState === WebSocket.OPEN
        )
    ) return;

    socket = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/${room}`
    );

    socket.onmessage = () => load();

    socket.onopen = () => {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
        load();
    };

    socket.onclose = () => {
        socket = null;

        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connectSocket();
        }, 2000);
    };
}


// =====================================
// LOAD DATA
// =====================================

async function load() {
    if (!room || !token || loading) return;

    loading = true;

    try {
        const [leaderboardResponse, stateResponse] =
            await Promise.all([
                fetch(
                    `/api/rooms/${room}/leaderboard?host_token=${encodeURIComponent(token)}`
                ),

                fetch(`/api/rooms/${room}`)
            ]);

        const leaderboardData = await leaderboardResponse.json();
        const stateData = await stateResponse.json();

        if (!leaderboardResponse.ok) {
            throw new Error(
                leaderboardData.detail || "Could not load the leaderboard."
            );
        }

        if (!stateResponse.ok) {
            throw new Error(
                stateData.detail || "Could not load the game board."
            );
        }

        renderLeaderboard(leaderboardData);
        drawHostBoard(stateData);

        if (stateData.started) {
            $("#start").disabled = true;
            $("#start").textContent = "Game started";
        }

    } catch (error) {
        console.error("Dashboard:", error);

        $("#leaderboard").textContent = error.message;

        $("#host-board").innerHTML = `
            <div class="board-loading">
                Could not load the board.
            </div>
        `;

    } finally {
        loading = false;
    }
}


// =====================================
// LEADERBOARD
// =====================================

function renderLeaderboard(data) {
    if (!data.players || data.players.length === 0) {
        $("#leaderboard").textContent = "Waiting for players...";
        return;
    }

    $("#leaderboard").innerHTML = data.players.map(player => {
        const benar = Number(player.correct_answers || 0);
        const salah = Number(player.wrong_answers || 0);
        const akurasi = benar + salah ? Math.round(benar / (benar + salah) * 100) : 0;
        const petak = Number(player.position || 0);
        const rank = Number(player.rank);

        return `
            <div class="lb lb-${rank}">
                <b class="medal">${["🥇","🥈","🥉"][rank - 1] || rank}</b>
                <span class="avatar">${window.Board3D?.art(player.character) || ""}</span>
                <div>
                    <strong>${escapeHTML(player.name)}</strong>
                    <span class="petak">Square ${petak}</span>
                    <div class="bar"><i style="width:${Math.min(petak, 100)}%"></i></div>
                    <small>✅ ${benar} correct, ❌ ${salah} wrong, 🎯 ${akurasi}%, 🎲 ${Number(player.rolls || 0)}</small>
                </div>
            </div>`;
    }).join("");
}


// =====================================
// GLOBAL WINNER ANNOUNCEMENT
// =====================================

function showHostWinner(state) {
    let banner = $("#host-winner");

    if (!banner) {
        banner = document.createElement("section");

        banner.id = "host-winner";

        banner.style.cssText = `
            display:none;
            text-align:center;
            background:#dcfce7;
            border:2px solid #16a34a;
            border-radius:16px;
            padding:20px;
            margin:18px 0;
        `;

        $("#host-board").before(banner);
    }

    if (!state || !state.winner_id) {
        banner.style.display = "none";
        return;
    }

    const winner = state.players.find(
        player => player.id === state.winner_id
    );

    if (!winner) return;

    banner.style.display = "block";

    banner.innerHTML = `
        <div style="font-size:42px">🏆</div>

        <h2>GAME WINNER!</h2>

        <div style="font-size:28px">
            ${escapeHTML(winner.character)}
            <b>${escapeHTML(winner.name)}</b>
        </div>

        <p>Reached square 100!</p>
    `;
}


// =====================================
// DRAW HOST BOARD
// =====================================

function drawHostBoard(state) {
    const board = $("#host-board");
    const legend = $("#host-board-legend");

    showHostWinner(state);

    if (!state || !state.players) {
        board.textContent = "Game data is unavailable.";
        return;
    }

    const positions = {};

    state.players.forEach((player, index) => {
        const color = PLAYER_COLORS[index % PLAYER_COLORS.length];

        player.hostColor = color;

        (positions[player.position] ??= []).push(player);
    });

    board.innerHTML = "";
    window.Board3D?.update(state.players);

    // Papan 10 x 10.

    for (let row = 9; row >= 0; row--) {

        const numbers = Array.from(
            { length: 10 },
            (_, index) =>
                row % 2 === 0
                    ? row * 10 + index + 1
                    : row * 10 + 10 - index
        );

        numbers.forEach(number => {
            const cell = document.createElement("div");

            cell.className = "cell";

            const label = document.createElement("b");
            label.textContent = number;

            const marker = document.createElement("span");

            marker.textContent =
                state.ladders && state.ladders[number]
                    ? "🪜"
                    : state.snakes && state.snakes[number]
                        ? "🐍"
                        : "";

            const tokens = document.createElement("div");

            tokens.className = "host-tokens";

            const playersHere = positions[number] || [];

            playersHere.forEach(player => {
                const token = document.createElement("span");

                token.className = "host-token";
                token.style.backgroundColor = player.hostColor;

                token.textContent = player.character || "👤";
                token.title = player.name;

                tokens.appendChild(token);
            });

            if (playersHere.length > 0) {
                cell.classList.add("occupied");

                cell.title = playersHere
                    .map(player =>
                        `${player.character} ${player.name}`
                    )
                    .join("\n");
            }

            cell.append(label, marker, tokens);

            board.appendChild(cell);
        });
    }

    // =================================
    // PLAYER LEGEND
    // =================================

    if (state.players.length === 0) {
        legend.innerHTML =
            "<p>Waiting for players to join...</p>";

        return;
    }

    legend.innerHTML = `
        <h3>👥 Players</h3>

        ${state.players.map(player => `
            <div class="row host-player-legend">
                <span class="host-player-identity">
                    <span
                        class="host-color-indicator"
                        style="background:${player.hostColor}"
                    ></span>

                    ${escapeHTML(player.character)}

                    <b>${escapeHTML(player.name)}</b>
                </span>

                <b>Square ${Number(player.position)}</b>
            </div>
        `).join("")}
    `;
}


// =====================================
// START GAME
// =====================================

$("#start").onclick = async () => {
    if (!room || !token) return;

    try {
        const response = await fetch(
            `/api/rooms/${room}/start`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    host_token: token
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.detail || "Could not start the game."
            );
        }

        $("#start").disabled = true;
        $("#start").textContent = "Game started";

        load();

    } catch (error) {
        alert(error.message);
    }
};


// =====================================
// GAME HISTORY
// =====================================

$("#history-button").onclick = async () => {
    const button = $("#history-button");

    if (!room || !token) return;

    button.disabled = true;
    button.textContent = "Loading history...";

    try {
        const response = await fetch(
            `/api/rooms/${room}/history?host_token=${encodeURIComponent(token)}`
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.detail || "Could not load the game history."
            );
        }

        renderHistory(data);

        $("#history").style.display = "block";

        button.textContent = "Refresh History";

    } catch (error) {
        alert(error.message);

        button.textContent = "View Game History";

    } finally {
        button.disabled = false;
    }
};


// =====================================
// RENDER HISTORY
// =====================================

function renderHistory(data) {
    $("#history-summary").innerHTML = `
        <div class="player-stat">
            <span>👥 Total players: ${Number(data.total_players || 0)}</span>
            <span>✅ Correct: ${Number(data.total_correct_answers || 0)}</span>
            <span>❌ Wrong: ${Number(data.total_wrong_answers || 0)}</span>
            <span>🎲 Rolls: ${Number(data.total_rolls || 0)}</span>
        </div>

        <p>
            <b>Status:</b>
            ${data.game_finished ? "Game over" : "Not finished"}
        </p>

        <p>
            <b>Start time:</b>
            ${escapeHTML(formatDate(data.started_at))}
        </p>

        <p>
            <b>End time:</b>
            ${escapeHTML(formatDate(data.finished_at))}
        </p>
    `;

    if (!data.players || data.players.length === 0) {
        $("#history-players").textContent =
            "No player data yet.";

        return;
    }

    $("#history-players").innerHTML =
        data.players.map(player => `
            <div class="rank">
                <span>
                    #${escapeHTML(player.rank)}
                    ${escapeHTML(player.character)}
                    <b>${escapeHTML(player.name)}</b>
                </span>

                <b>${escapeHTML(player.result)}</b>
            </div>

            <div class="player-stat">
                <span>📍 Position: ${Number(player.position || 0)}</span>
                <span>✅ Correct: ${Number(player.correct_answers || 0)}</span>
                <span>❌ Wrong: ${Number(player.wrong_answers || 0)}</span>
                <span>🎯 Accuracy: ${Number(player.accuracy || 0)}%</span>
                <span>🎲 Rolls: ${Number(player.rolls || 0)}</span>
            </div>
        `).join("");
}


// =====================================
// CLEANUP
// =====================================

window.addEventListener("beforeunload", () => {
    clearInterval(refreshTimer);
    clearTimeout(reconnectTimer);

    if (socket) {
        socket.close();
    }
});
