
import secrets
import string
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from workers import WorkerEntrypoint, Response as WorkerResponse, asgi

from game_room import GameRoom
from questions_data import QUESTIONS


app = FastAPI(
    title="Ular Tangga Multiplayer",
    version="1.0.0"
)


# =====================================
# REQUEST MODELS
# =====================================

class JoinRequest(BaseModel):
    name: str
    character: str = "default"


class StartRequest(BaseModel):
    host_token: str


class PlayerAction(BaseModel):
    player_id: str


class AnswerRequest(BaseModel):
    player_id: str
    question_id: str
    answer_index: int = Field(ge=0)


# =====================================
# DURABLE OBJECT HELPER
# =====================================

def get_room(request: Request, room_id: str):
    room_id = room_id.upper()
    env = request.scope["env"]
    return env.GAME_ROOM.getByName(room_id)


async def call_room(room, method, *args):
    try:
        return await getattr(room, method)(*args)

    except ValueError as error:
        message = str(error)

        if message == "Room not found.":
            raise HTTPException(status_code=404, detail=message)

        raise HTTPException(status_code=400, detail=message)

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Game server error: {str(error)}"
        )


# =====================================
# CREATE ROOM
# =====================================

@app.post("/api/rooms")
async def create_room(request: Request):
    env = request.scope["env"]

    room_id = "".join(
        secrets.choice(string.ascii_uppercase + string.digits)
        for _ in range(7)
    )

    host_token = secrets.token_urlsafe(32)

    room = env.GAME_ROOM.getByName(room_id)

    await call_room(
        room,
        "initialize",
        room_id,
        host_token,
        QUESTIONS
    )

    return {
        "room_id": room_id,
        "host_token": host_token
    }


# =====================================
# JOIN ROOM
# =====================================

@app.post("/api/rooms/{rid}/players")
async def join_room(
    rid: str,
    body: JoinRequest,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "add_player",
        body.name,
        body.character
    )


# =====================================
# REMOVE PLAYER
# =====================================

@app.delete("/api/rooms/{rid}/players/{pid}")
async def remove_player(
    rid: str,
    pid: str,
    host_token: str,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "remove_player",
        pid,
        host_token
    )


# =====================================
# START GAME
# =====================================

@app.post("/api/rooms/{rid}/start")
async def start_game(
    rid: str,
    body: StartRequest,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "start_game",
        body.host_token
    )


# =====================================
# GET ROOM STATE
# =====================================

@app.get("/api/rooms/{rid}")
async def get_state(
    rid: str,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "get_state"
    )


# =====================================
# RESUME PLAYER SESSION
# =====================================

@app.get("/api/rooms/{rid}/players/{pid}")
async def resume_player(
    rid: str,
    pid: str,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "resume_player",
        pid
    )


# =====================================
# GET QUESTION
# =====================================

@app.post("/api/rooms/{rid}/question")
async def get_question(
    rid: str,
    body: PlayerAction,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "get_question",
        body.player_id
    )


# =====================================
# SUBMIT ANSWER
# =====================================

@app.post("/api/rooms/{rid}/answer")
async def answer_question(
    rid: str,
    body: AnswerRequest,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "answer_question",
        body.player_id,
        body.question_id,
        body.answer_index
    )


# =====================================
# ROLL DICE
# =====================================

@app.post("/api/rooms/{rid}/roll")
async def roll_dice(
    rid: str,
    body: PlayerAction,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "roll_dice",
        body.player_id
    )


# =====================================
# LEADERBOARD
# =====================================

@app.get("/api/rooms/{rid}/leaderboard")
async def leaderboard(
    rid: str,
    host_token: str,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "get_leaderboard",
        host_token
    )


# =====================================
# GAME HISTORY
# =====================================

@app.get("/api/rooms/{rid}/history")
async def game_history(
    rid: str,
    host_token: str,
    request: Request
):
    room = get_room(request, rid)

    return await call_room(
        room,
        "get_history",
        host_token
    )


# =====================================
# TEST FASTAPI
# =====================================

@app.get("/api/test")
async def test():
    return {
        "status": "berhasil",
        "message": "FastAPI berjalan di Cloudflare Workers",
        "questions": len(QUESTIONS)
    }


# =====================================
# TEST DURABLE OBJECT
# =====================================

@app.get("/api/test-room")
async def test_room(request: Request):
    room = request.scope["env"].GAME_ROOM.getByName(
        "DIAGNOSTIC"
    )

    return await call_room(room, "ping")


# =====================================
# STATIC FILES
# =====================================

@app.get("/static/{filename}")
async def static_files(
    filename: str,
    request: Request
):
    env = request.scope["env"]

    response = await env.ASSETS.fetch(
        f"https://assets.local/{filename}"
    )

    return Response(
        content=await response.bytes(),
        status_code=response.status,
        headers=dict(response.headers),
    )


# =====================================
# FRONTEND PAGES
# =====================================

async def serve_page(request: Request, filename: str):
    env = request.scope["env"]

    response = await env.ASSETS.fetch(
        f"https://assets.local/{filename}"
    )

    return Response(
        content=await response.bytes(),
        status_code=response.status,
        headers=dict(response.headers),
    )


@app.get("/")
async def home(request: Request):
    return await serve_page(request, "index.html")


@app.get("/host")
async def host_page(request: Request):
    return await serve_page(request, "host.html")


@app.get("/play")
async def player_page(request: Request):
    return await serve_page(request, "player.html")


# =====================================
# WORKER ENTRYPOINT
# HTTP + WEBSOCKET
# =====================================

class Default(WorkerEntrypoint):

    async def fetch(self, request):

        url = urlsplit(str(request.url))
        path = url.path

        # ---------------------------------
        # WEBSOCKET ROUTE
        # /ws/{room_id}
        # ---------------------------------

        if path.startswith("/ws/"):

            room_id = path[len("/ws/"):].strip("/").upper()

            if not room_id or "/" in room_id:
                return WorkerResponse(
                    "Invalid room ID",
                    status=400
                )

            if request.method != "GET":
                return WorkerResponse(
                    "WebSocket requires GET",
                    status=400
                )

            upgrade = request.headers.get("Upgrade")

            if upgrade != "websocket":
                return WorkerResponse(
                    "WebSocket upgrade required",
                    status=426
                )

            room = self.env.GAME_ROOM.getByName(room_id)

            return await room.fetch(request)

        # ---------------------------------
        # ALL OTHER ROUTES -> FASTAPI
        # ---------------------------------

        return await asgi.fetch(
            app,
            request,
            self.env
        )
