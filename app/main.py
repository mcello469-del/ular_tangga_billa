
import json
from pathlib import Path

from fastapi import (
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    HTTPException,
    Query
)

from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .game_engine import GameEngine, GameError, Question


# =====================================
# CONFIGURATION
# =====================================

BASE = Path(__file__).resolve().parent.parent
QUESTION_FILE = BASE / "database" / "questions.json"

raw = json.loads(
    QUESTION_FILE.read_text(encoding="utf-8")
)

QUESTIONS = [Question(**q) for q in raw]

if not QUESTIONS:
    raise RuntimeError("The question bank is empty.")

engine = GameEngine()

app = FastAPI(title="Snakes and Ladders Multiplayer")

app.mount(
    "/static",
    StaticFiles(directory=BASE / "frontend"),
    name="static"
)


# =====================================
# WEBSOCKET CONNECTIONS
# =====================================

sockets: dict[str, set[WebSocket]] = {}

player_sockets: dict[str, dict[str, set[WebSocket]]] = {}


def room_sockets(rid):
    key = rid.upper()
    return sockets.setdefault(key, set())


def get_player_sockets(rid, pid):
    key = rid.upper()

    if key not in player_sockets:
        player_sockets[key] = {}

    return player_sockets[key].setdefault(pid, set())


async def notify(rid):
    key = rid.upper()

    try:
        state = engine.state(key)
    except GameError:
        return

    dead = []

    for ws in list(room_sockets(key)):
        try:
            await ws.send_json({
                "type": "state",
                "data": state
            })
        except Exception:
            dead.append(ws)

    for ws in dead:
        room_sockets(key).discard(ws)

    if not room_sockets(key):
        sockets.pop(key, None)


# =====================================
# ERROR HANDLING
# =====================================

def call(fn, *args):
    try:
        return fn(*args)
    except GameError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )


# =====================================
# REQUEST MODELS
# =====================================

class Join(BaseModel):
    name: str = Field(min_length=1, max_length=24)
    character: str = Field(min_length=1, max_length=32)


class Start(BaseModel):
    host_token: str


class PlayerAction(BaseModel):
    player_id: str


class Answer(BaseModel):
    player_id: str
    question_id: str
    answer_index: int = Field(ge=0)


# =====================================
# HTML PAGES
# =====================================

@app.get("/", response_class=HTMLResponse)
def home():
    return (
        BASE / "frontend" / "index.html"
    ).read_text(encoding="utf-8")


@app.get("/play", response_class=HTMLResponse)
def play():
    return (
        BASE / "frontend" / "player.html"
    ).read_text(encoding="utf-8")


@app.get("/host", response_class=HTMLResponse)
def host():
    return (
        BASE / "frontend" / "host.html"
    ).read_text(encoding="utf-8")


# =====================================
# CREATE ROOM
# =====================================

@app.post("/api/rooms")
def create_room():
    rid, token = call(
        engine.create_room,
        QUESTIONS
    )

    return {
        "room_id": rid,
        "host_token": token
    }


# =====================================
# JOIN ROOM
# =====================================

@app.post("/api/rooms/{rid}/players")
async def join(rid: str, body: Join):
    result = call(
        engine.add_player,
        rid,
        body.name,
        body.character
    )

    await notify(rid)

    return result


# =====================================
# KICK PLAYER
# =====================================

@app.delete("/api/rooms/{rid}/players/{pid}")
async def kick_player(
    rid: str,
    pid: str,
    host_token: str
):
    result = call(
        engine.remove_player,
        rid,
        pid,
        host_token
    )

    key = rid.upper()

    # Tutup semua koneksi milik pemain yang dikeluarkan.
    connections = list(
        player_sockets.get(key, {}).get(pid, set())
    )

    for ws in connections:
        try:
            await ws.close(code=4001, reason="Kicked by host")
        except Exception:
            pass

        room_sockets(key).discard(ws)

    if key in player_sockets:
        player_sockets[key].pop(pid, None)

        if not player_sockets[key]:
            player_sockets.pop(key, None)

    await notify(key)

    return result


# =====================================
# START GAME
# =====================================

@app.post("/api/rooms/{rid}/start")
async def start(rid: str, body: Start):
    result = call(
        engine.start,
        rid,
        body.host_token
    )

    await notify(rid)

    return result


# =====================================
# GET GAME STATE
# =====================================

@app.get("/api/rooms/{rid}")
def state(rid: str):
    return call(engine.state, rid)


# =====================================
# RESUME PLAYER SESSION
# =====================================

@app.get("/api/rooms/{rid}/players/{pid}")
def resume_player(rid: str, pid: str):
    return call(engine.resume_player, rid, pid)


# =====================================
# GET QUESTION
# =====================================

@app.post("/api/rooms/{rid}/question")
async def question(rid: str, body: PlayerAction):
    result = call(
        engine.get_question,
        rid,
        body.player_id
    )

    await notify(rid)

    return result


# =====================================
# SUBMIT ANSWER
# =====================================

@app.post("/api/rooms/{rid}/answer")
async def answer(rid: str, body: Answer):
    result = call(
        engine.answer,
        rid,
        body.player_id,
        body.question_id,
        body.answer_index
    )

    await notify(rid)

    return result


# =====================================
# ROLL DICE
# =====================================

@app.post("/api/rooms/{rid}/roll")
async def roll(rid: str, body: PlayerAction):
    result = call(
        engine.roll,
        rid,
        body.player_id
    )

    await notify(rid)

    return result


# =====================================
# LEADERBOARD
# =====================================

@app.get("/api/rooms/{rid}/leaderboard")
def leaderboard(rid: str, host_token: str):
    return call(
        engine.leaderboard,
        rid,
        host_token
    )


# =====================================
# GAME HISTORY
# =====================================

@app.get("/api/rooms/{rid}/history")
def game_history(rid: str, host_token: str):
    return call(
        engine.game_history,
        rid,
        host_token
    )


# =====================================
# WEBSOCKET
# =====================================

@app.websocket("/ws/{rid}")
async def ws_endpoint(
    ws: WebSocket,
    rid: str,
    player_id: str | None = Query(default=None)
):
    try:
        room = engine.get_room(rid)

        if player_id and player_id not in room.players:
            await ws.close(code=1008)
            return

    except GameError:
        await ws.close(code=1008)
        return

    await ws.accept()

    key = rid.upper()
    connections = room_sockets(key)
    connections.add(ws)

    if player_id:
        get_player_sockets(key, player_id).add(ws)
        engine.set_player_online(key, player_id, True)

    await notify(key)

    try:
        await ws.send_json({
            "type": "state",
            "data": engine.state(key)
        })

        while True:
            await ws.receive_text()

    except WebSocketDisconnect:
        pass

    except Exception as error:
        print(
            f"[WEBSOCKET ERROR] "
            f"Room={key} Error={error}"
        )

    finally:
        connections.discard(ws)

        if player_id:
            player_connections = (
                player_sockets.get(key, {}).get(player_id, set())
            )

            player_connections.discard(ws)

            if not player_connections:
                if key in player_sockets:
                    player_sockets[key].pop(player_id, None)

                    if not player_sockets[key]:
                        player_sockets.pop(key, None)

                engine.set_player_online(
                    key,
                    player_id,
                    False
                )

        if not connections:
            sockets.pop(key, None)

        await notify(key)


# =====================================
# SERVER SHUTDOWN
# =====================================

@app.on_event("shutdown")
async def shutdown():
    for key in list(sockets.keys()):
        connections = list(sockets.get(key, set()))

        for ws in connections:
            try:
                await ws.close()
            except Exception:
                pass

        sockets.pop(key, None)

    player_sockets.clear()
