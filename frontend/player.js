
const room = sessionStorage.getItem("playerRoom");
const pid = sessionStorage.getItem("playerId");

const $ = selector => document.querySelector(selector);

let active = null;
let socket = null;
let reconnectTimer = null;
let reconnectDelay = 1000;

let refreshing = false;
let gameStarted = false;
let processing = false;
let questionLoading = false;
let currentQuestionId = null;
let progressTimer = null;

let kicked = false;

// =====================================
// ANIMATION STATE
// =====================================

let animatedPosition = null;
let lastKnownPosition = null;
let animationInProgress = false;
let currentState = null;

// =====================================
// EFFECT STATE
// =====================================

let audioContext = null;
let diceAnimating = false;
let effectsInitialized = false;
let lastAnnouncedWinnerId = null;


// =====================================
// INITIALIZATION
// =====================================

if (!room || !pid) {
    $("#status").textContent =
        "Please join from the home page first.";

    $("#get-question").disabled = true;
    $("#roll").disabled = true;

} else {
    $("#room-label").textContent = "Room: " + room;

    $("#get-question").style.display = "none";
    $("#roll").style.display = "none";

    initializeEffects();

    connect();
    refresh();
}


// =====================================
// REQUEST
// =====================================

async function request(url, options = {}) {
    const response = await fetch(url, options);

    let data = {};

    try {
        data = await response.json();
    } catch (_) {}

    if (!response.ok) {
        throw new Error(
            data.detail || "Request failed."
        );
    }

    return data;
}


// =====================================
// POST
// =====================================

async function post(path, data) {
    return request(
        `/api/rooms/${room}/${path}`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(data)
        }
    );
}


// =====================================
// GAME EFFECT UI
// =====================================

function initializeEffects() {
    if (effectsInitialized) return;

    effectsInitialized = true;

    const style = document.createElement("style");

    style.textContent = `
        #game-effects {
            text-align: center;
            margin: 15px 0;
        }

        #dice-face {
            font-size: 64px;
            display: inline-block;
            margin: 10px;
            transition: transform .15s;
        }

        #dice-face.rolling {
            animation: diceShake .12s infinite alternate;
        }

        @keyframes diceShake {
            from {
                transform: rotate(-15deg) scale(1);
            }

            to {
                transform: rotate(15deg) scale(1.2);
            }
        }

        #game-toast {
            font-weight: bold;
            font-size: 18px;
            margin: 12px 0;
            min-height: 28px;
        }

        #win-effect {
            display: none;
            font-size: 24px;
            font-weight: bold;
            color: #16a34a;
            text-align: center;
            padding: 18px;
            background: #dcfce7;
            border-radius: 14px;
            margin: 12px 0;
            animation: winPulse .7s infinite alternate;
        }

        #connection-status {
            padding: 8px 12px;
            border-radius: 8px;
            margin: 10px 0;
            font-size: 13px;
            background: #dcfce7;
            color: #166534;
        }

        #connection-status.offline {
            background: #fee2e2;
            color: #991b1b;
        }

        @keyframes winPulse {
            from {
                transform: scale(1);
            }

            to {
                transform: scale(1.04);
            }
        }

        @media (prefers-reduced-motion: reduce) {
            #dice-face.rolling,
            #win-effect {
                animation: none;
            }
        }
    `;

    document.head.appendChild(style);

    const effects = document.createElement("div");

    effects.id = "game-effects";

    effects.innerHTML = `
        <div id="connection-status">
            🟢 Connecting to the game...
        </div>

        <div id="dice-face">🎲</div>

        <div id="game-toast"></div>

        <div id="win-effect">
            🏆 CONGRATULATIONS! YOU WIN! 🎉
        </div>
    `;

    $("#result").before(effects);
}


// =====================================
// CONNECTION STATUS
// =====================================

function setConnectionStatus(online, message = "") {
    const element = $("#connection-status");

    if (!element) return;

    element.classList.toggle("offline", !online);

    element.textContent = online
        ? "🟢 " + (message || "Connected to the game")
        : "🔴 " + (message || "Connection lost. Reconnecting...");
}


// =====================================
// SOUND SYSTEM
// =====================================

function unlockAudio() {
    try {
        const AudioContextClass =
            window.AudioContext ||
            window.webkitAudioContext;

        if (!AudioContextClass) return;

        if (!audioContext) {
            audioContext = new AudioContextClass();
        }

        if (audioContext.state === "suspended") {
            audioContext.resume();
        }

    } catch (error) {
        console.warn("Audio unavailable:", error);
    }
}


function playTone(
    frequency,
    duration = 0.12,
    volume = 0.04
) {
    if (
        !audioContext ||
        audioContext.state !== "running"
    ) {
        return;
    }

    try {
        const oscillator =
            audioContext.createOscillator();

        const gain =
            audioContext.createGain();

        oscillator.type = "sine";
        oscillator.frequency.value = frequency;

        gain.gain.setValueAtTime(
            volume,
            audioContext.currentTime
        );

        gain.gain.exponentialRampToValueAtTime(
            0.001,
            audioContext.currentTime + duration
        );

        oscillator.connect(gain);
        gain.connect(audioContext.destination);

        oscillator.start();

        oscillator.stop(
            audioContext.currentTime + duration
        );

    } catch (error) {
        console.warn("Could not play sound:", error);
    }
}


// =====================================
// SOUND EFFECTS
// =====================================

function playStepSound() {
    playTone(520, 0.07, 0.025);
}

function playDiceSound() {
    playTone(180, 0.12, 0.05);
}

async function playLadderSound() {
    playTone(440, 0.18, 0.05);

    await sleep(120);

    playTone(580, 0.18, 0.05);

    await sleep(120);

    playTone(740, 0.25, 0.06);
}

async function playSnakeSound() {
    playTone(650, 0.18, 0.05);

    await sleep(120);

    playTone(440, 0.18, 0.05);

    await sleep(120);

    playTone(260, 0.3, 0.06);
}

async function playWinSound() {
    const notes = [523, 659, 784, 1046];

    for (const note of notes) {
        playTone(note, 0.3, 0.06);
        await sleep(180);
    }
}


// =====================================
// DICE ANIMATION
// =====================================

async function animateDice(finalNumber) {
    if (diceAnimating) return;

    diceAnimating = true;

    const dice = $("#dice-face");

    const faces = [
        "⚀",
        "⚁",
        "⚂",
        "⚃",
        "⚄",
        "⚅"
    ];

    dice.classList.add("rolling");

    for (let i = 0; i < 12; i++) {
        dice.textContent =
            faces[Math.floor(Math.random() * 6)];

        playDiceSound();

        await sleep(80);
    }

    dice.textContent = faces[finalNumber - 1];

    dice.classList.remove("rolling");

    await sleep(350);

    diceAnimating = false;
}


// =====================================
// GAME NOTIFICATION
// =====================================

function showGameToast(message) {
    const toast = $("#game-toast");

    toast.textContent = message;

    setTimeout(() => {
        if (toast.textContent === message) {
            toast.textContent = "";
        }
    }, 2500);
}


// =====================================
// PLAYER REMOVED
// =====================================

function handleKicked() {
    if (kicked) return;

    kicked = true;

    clearTimeout(reconnectTimer);
    clearTimeout(progressTimer);

    active = null;
    currentQuestionId = null;

    processing = true;
    questionLoading = false;

    $("#question").innerHTML = "";

    $("#status").textContent =
        "The host removed you from the room.";

    $("#result").textContent =
        "This game session is no longer valid.";

    $("#win-effect").style.display = "none";

    $("#get-question").disabled = true;
    $("#roll").disabled = true;

    setConnectionStatus(
        false,
        "You were removed from the room."
    );

    document.querySelectorAll(".choice").forEach(button => {
        button.disabled = true;
    });

    sessionStorage.removeItem("playerId");
    sessionStorage.removeItem("playerRoom");

    if (socket) {
        const oldSocket = socket;
        socket = null;

        oldSocket.close();
    }

    setTimeout(() => {
        if (confirm(
            "You were removed from the room. Return to the home page?"
        )) {
            window.location.replace("/");
        }
    }, 100);
}


// =====================================
// GLOBAL WINNER ANNOUNCEMENT
// =====================================

function announceWinner(state) {
    if (!state || !state.winner_id) return;

    const winner = state.players.find(
        player => player.id === state.winner_id
    );

    if (!winner) return;

    if (lastAnnouncedWinnerId === state.winner_id) {
        return;
    }

    lastAnnouncedWinnerId = state.winner_id;

    const isMe = winner.id === pid;

    const winEffect = $("#win-effect");

    winEffect.style.display = "block";

    winEffect.textContent = isMe
        ? "🏆 CONGRATULATIONS! YOU ARE THE WINNER! 🎉"
        : `🏆 ${winner.character} ${winner.name} WINS! 🎉`;

    $("#status").textContent = isMe
        ? "Congratulations! You reached square 100!"
        : `Game over! ${winner.name} reached square 100.`;

    $("#question").innerHTML = "";

    active = null;
    currentQuestionId = null;

    document.querySelectorAll(".choice").forEach(button => {
        button.disabled = true;
    });

    showGameToast(
        isMe
            ? "🎉 You won the game!"
            : `🎊 Congratulations to ${winner.name}!`
    );

    playWinSound();
}


// =====================================
// GAME EVENT EFFECTS
// =====================================

async function playGameEvent(event) {
    if (event === "ladder") {
        showGameToast("🪜 Great! You climbed a ladder!");
        await playLadderSound();

    } else if (event === "snake") {
        showGameToast("🐍 Oh no! A snake took you down!");
        await playSnakeSound();

    } else if (event === "overshoot") {
        showGameToast(
            "🎯 You must land exactly on square 100!"
        );
    }
}


// =====================================
// WEBSOCKET
// =====================================

function connect() {
    if (!room || !pid || kicked) return;

    if (
        socket &&
        (
            socket.readyState === WebSocket.CONNECTING ||
            socket.readyState === WebSocket.OPEN
        )
    ) {
        return;
    }

    const protocol =
        location.protocol === "https:" ? "wss" : "ws";

    socket = new WebSocket(
        `${protocol}://${location.host}/ws/${room}?player_id=${encodeURIComponent(pid)}`
    );

    socket.onopen = () => {
        reconnectDelay = 1000;

        clearTimeout(reconnectTimer);
        reconnectTimer = null;

        setConnectionStatus(true);

        refresh();
    };

    socket.onmessage = event => {
        try {
            const message = JSON.parse(event.data);

            if (message.type === "state") {
                const playerExists = message.data.players.some(
                    player => player.id === pid
                );

                if (!playerExists) {
                    handleKicked();
                    return;
                }

                render(message.data);
                scheduleProgress(100);
            }

        } catch (error) {
            console.error("WebSocket:", error);
        }
    };

    socket.onerror = error => {
        console.error("WebSocket error:", error);
    };

    socket.onclose = event => {
        socket = null;

        if (kicked) return;

        if (event.code === 4001) {
            handleKicked();
            return;
        }

        setConnectionStatus(
            false,
            "Connection lost. Reconnecting..."
        );

        scheduleReconnect();
    };
}


// =====================================
// RECONNECT
// =====================================

function scheduleReconnect() {
    if (
        reconnectTimer ||
        !room ||
        !pid ||
        kicked
    ) {
        return;
    }

    reconnectTimer = setTimeout(async () => {
        reconnectTimer = null;

        try {
            await request(
                `/api/rooms/${room}/players/${pid}`
            );

            connect();

        } catch (error) {
            handleKicked();
        }

    }, reconnectDelay);

    reconnectDelay = Math.min(
        reconnectDelay * 1.5,
        10000
    );
}


// =====================================
// AUTO PROGRESS SCHEDULER
// =====================================

function scheduleProgress(delay = 300) {
    if (kicked) return;

    if (progressTimer) {
        clearTimeout(progressTimer);
    }

    progressTimer = setTimeout(() => {
        progressTimer = null;
        progressGame();
    }, delay);
}


// =====================================
// CHECK GAME PROGRESS
// =====================================

async function progressGame() {
    if (
        !room ||
        !pid ||
        kicked ||
        refreshing ||
        processing ||
        questionLoading ||
        animationInProgress
    ) {
        return;
    }

    try {
        const session = await request(
            `/api/rooms/${room}/players/${pid}`
        );

        if (!session.started) return;

        gameStarted = true;

        if (
            session.player.finished ||
            session.winner_id
        ) {
            return;
        }

        if (session.pending_question) {
            showQuestion(session.pending_question);
            return;
        }

        if (session.player.can_roll) {
            await automaticRoll();
            return;
        }

        active = null;

        await automaticQuestion();

    } catch (error) {
        if (
            error.message.includes("Player session") ||
            error.message.includes("Player not found")
        ) {
            handleKicked();
            return;
        }

        console.error(
            "Game progress:",
            error.message
        );

        $("#status").textContent =
            "Connecting to the game...";

        scheduleProgress(1500);
    }
}


// =====================================
// REFRESH STATE
// =====================================

async function refresh() {
    if (
        !room ||
        !pid ||
        kicked ||
        refreshing ||
        animationInProgress
    ) {
        return;
    }

    refreshing = true;

    try {
        const [state, session] = await Promise.all([
            request(`/api/rooms/${room}`),

            request(
                `/api/rooms/${room}/players/${pid}`
            )
        ]);

        const exists = state.players.some(
            player => player.id === pid
        );

        if (!exists) {
            handleKicked();
            return;
        }

        render(state);

        if (!session.started) {
            gameStarted = false;
            return;
        }

        gameStarted = true;

        if (
            session.player.finished ||
            session.winner_id
        ) {
            return;
        }

        if (session.pending_question) {
            showQuestion(session.pending_question);
            return;
        }

        if (session.player.can_roll) {
            active = null;

            if (!processing) {
                await automaticRoll();
            }

            return;
        }

        active = null;

        if (!processing && !questionLoading) {
            await automaticQuestion();
        }

    } catch (error) {
        if (
            error.message.includes("Player session") ||
            error.message.includes("Player not found")
        ) {
            handleKicked();
            return;
        }

        console.error("Refresh:", error.message);

        $("#status").textContent =
            "Could not load the game. Retrying...";

        scheduleProgress(1500);

    } finally {
        refreshing = false;
    }
}


// =====================================
// ESCAPE HTML
// =====================================

function escapeHtml(value) {
    return String(value).replace(
        /[&<>"']/g,
        character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]
    );
}


// =====================================
// RENDER
// =====================================

function render(state) {
    if (!state || kicked) return;

    currentState = state;

    gameStarted = state.started;

    $("#players").innerHTML =
        state.players.map(player => `
            <div class="row">
                ${escapeHtml(player.character)}
                <b>${escapeHtml(player.name)}</b>
                — square ${player.position}
                <span>
                    ${player.online ? "🟢 Online" : "🔴 Offline"}
                </span>
            </div>
        `).join("");

    const me = state.players.find(
        player => player.id === pid
    );

    if (!me) {
        handleKicked();
        return;
    }

    if (!animationInProgress) {
        lastKnownPosition = me.position;
    }

    if (state.winner_id && !animationInProgress) {
        announceWinner(state);

    } else if (me.finished) {
        $("#status").textContent =
            "You have reached square 100!";

    } else if (!state.started) {
        $("#status").textContent =
            "Waiting for the host to start.";

    } else if (processing) {
        $("#status").textContent =
            "Processing...";

    } else if (me.pending_question_id) {
        $("#status").textContent =
            "Please answer the question.";

    } else if (me.can_roll) {
        $("#status").textContent =
            "Correct. Preparing the dice.";

    } else {
        $("#status").textContent =
            "Preparing a question...";
    }

    draw(state);
}


// =====================================
// SHOW QUESTION
// =====================================

function showQuestion(question) {
    if (
        !question ||
        !question.id ||
        kicked
    ) return;

    if (
        currentState &&
        currentState.winner_id
    ) {
        return;
    }

    if (
        currentQuestionId === question.id &&
        active
    ) {
        return;
    }

    active = question;
    currentQuestionId = question.id;

    $("#question").innerHTML = `
        <h3>${escapeHtml(question.prompt)}</h3>

        ${question.options.map((option, index) => `
            <button
                class="choice"
                data-i="${index}"
            >
                ${escapeHtml(option)}
            </button>
        `).join("")}
    `;

    document.querySelectorAll(".choice")
        .forEach(button => {
            button.onclick = () => {
                answer(Number(button.dataset.i));
            };
        });

    $("#status").textContent =
        "Please answer the question.";
}


// =====================================
// DRAW BOARD
// =====================================

function draw(state) {
    if (!state) return;

    const positions = {};

    state.players.forEach(player => {
        let position = player.position;

        if (
            player.id === pid &&
            animationInProgress &&
            animatedPosition !== null
        ) {
            position = animatedPosition;
        }

        (positions[position] ??= [])
            .push(player.character);
    });

    window.Board3D?.update(state.players.map(p =>
        p.id === pid && animationInProgress && animatedPosition !== null
            ? { ...p, position: animatedPosition } : p
    ), id => id === pid && playStepSound());

    const board = $("#board");

    board.innerHTML = "";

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
                state.ladders[number]
                    ? "🪜"
                    : state.snakes[number]
                        ? "🐍"
                        : "";

            const tokens = document.createElement("span");

            tokens.className = "tokens";

            tokens.textContent =
                (positions[number] || []).join(" ");

            cell.append(label, marker, tokens);

            board.append(cell);
        });
    }
}


// =====================================
// ANIMATION HELPER
// =====================================

function sleep(ms) {
    return new Promise(resolve => {
        setTimeout(resolve, ms);
    });
}


// =====================================
// CHARACTER MOVEMENT ANIMATION
// =====================================

async function animateMovement(state, from, to) {
    from = Number(from);
    to = Number(to);

    if (
        !Number.isFinite(from) ||
        !Number.isFinite(to)
    ) {
        return;
    }

    animationInProgress = true;
    animatedPosition = from;

    draw(state);

    if (from === to) {
        await sleep(400);
        return;
    }

    const direction = to > from ? 1 : -1;

    for (
        let position = from + direction;
        direction > 0
            ? position <= to
            : position >= to;
        position += direction
    ) {
        animatedPosition = position;

        draw(state);

        playStepSound();

        await sleep(130);
    }

    await sleep(300);
}


// =====================================
// AUTOMATIC QUESTION
// =====================================

async function automaticQuestion() {
    if (
        processing ||
        questionLoading ||
        !gameStarted ||
        active ||
        kicked ||
        animationInProgress ||
        (currentState && currentState.winner_id)
    ) {
        return;
    }

    questionLoading = true;

    $("#status").textContent =
        "Getting a question...";

    try {
        const question = await post(
            "question",
            { player_id: pid }
        );

        showQuestion(question);

    } catch (error) {
        if (
            error.message.includes("Player not found")
        ) {
            handleKicked();
            return;
        }

        console.error(
            "Could not get a question:",
            error.message
        );

        $("#status").textContent =
            "Could not get a question. Retrying...";

        scheduleProgress(1200);

    } finally {
        questionLoading = false;
    }
}


// =====================================
// ANSWER QUESTION
// =====================================

async function answer(index) {
    if (
        !active ||
        processing ||
        kicked ||
        (currentState && currentState.winner_id)
    ) {
        return;
    }

    unlockAudio();

    processing = true;

    const question = active;

    document.querySelectorAll(".choice")
        .forEach(button => {
            button.disabled = true;
        });

    try {
        const result = await post(
            "answer",
            {
                player_id: pid,
                question_id: question.id,
                answer_index: index
            }
        );

        active = null;
        currentQuestionId = null;

        $("#question").innerHTML = "";

        $("#result").textContent =
            (result.correct ? "Correct! " : "Not quite. ") +
            (result.explanation || "");

        if (result.correct) {
            await automaticRoll();

        } else {
            processing = false;

            $("#status").textContent =
                "Wrong answer. Getting the next question...";

            scheduleProgress(300);
        }

    } catch (error) {
        if (
            error.message.includes("Player not found")
        ) {
            handleKicked();
            return;
        }

        $("#result").textContent = error.message;

        active = null;
        currentQuestionId = null;

        processing = false;

        scheduleProgress(500);
    }
}


// =====================================
// AUTOMATIC DICE
// =====================================

async function automaticRoll() {
    if (kicked) return;

    if (
        currentState &&
        currentState.winner_id
    ) {
        processing = false;
        return;
    }

    if (processing && !active) {
        // Proses jawaban benar sudah memegang kunci.
    } else if (processing) {
        return;
    } else {
        processing = true;
    }

    try {
        $("#status").textContent =
            "Correct! Rolling the dice...";

        animatedPosition = lastKnownPosition;
        animationInProgress = true;

        const result = await post(
            "roll",
            { player_id: pid }
        );

        if (
            Number.isInteger(Number(result.dice)) &&
            Number(result.dice) >= 1 &&
            Number(result.dice) <= 6
        ) {
            await animateDice(Number(result.dice));
        }

        const messages = {
            ladder: "Up the ladder!",
            snake: "Down the snake!",
            overshoot: "Melebihi 100, posisi tetap.",
            win: "You win!"
        };

        $("#result").textContent =
            `Dice ${result.dice}: ` +
            `${result.from} → ${result.to}. ` +
            (messages[result.event] || "Bergerak.");

        active = null;
        currentQuestionId = null;

        $("#question").innerHTML = "";

        const state = await request(
            `/api/rooms/${room}`
        );

        animationInProgress = false;
        animatedPosition = null;
        draw(state);
        await window.Board3D?.idle(pid);

        const me = state.players.find(
            player => player.id === pid
        );

        if (!me) {
            handleKicked();
            return;
        }

        lastKnownPosition = me.position;

        render(state);

        if (result.event !== "win") {
            await playGameEvent(result.event);
        }

        if (
            result.event === "win" ||
            result.winner_id ||
            state.winner_id
        ) {
            announceWinner(state);

            processing = false;
            return;
        }

        processing = false;

        scheduleProgress(500);

    } catch (error) {
        animationInProgress = false;
        animatedPosition = null;

        if (
            error.message.includes("Player not found")
        ) {
            handleKicked();
            return;
        }

        $("#result").textContent =
            "Something went wrong: " + error.message;

        processing = false;

        console.error("Dice roll:", error);

        scheduleProgress(1000);
    }
}


// =====================================
// RESTORE TAB
// =====================================

document.addEventListener(
    "visibilitychange",
    () => {
        if (
            document.visibilityState === "visible" &&
            !kicked
        ) {
            connect();
            refresh();
        }
    }
);


// =====================================
// RESTORE INTERNET
// =====================================

window.addEventListener("online", () => {
    if (kicked) return;

    connect();
    refresh();
});


// =====================================
// CLEANUP
// =====================================

window.addEventListener("beforeunload", () => {
    clearTimeout(reconnectTimer);
    clearTimeout(progressTimer);

    if (socket) {
        socket.close();
    }
});
