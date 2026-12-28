
import random
import secrets
import time
import json

from workers import DurableObject, Response
from js import WebSocketPair


SNAKES = {
    16: 6,
    47: 26,
    49: 11,
    56: 53,
    62: 19,
    64: 60,
    87: 24,
    93: 73,
    95: 75,
    98: 78,
}

LADDERS = {
    1: 38,
    4: 14,
    9: 31,
    21: 42,
    28: 84,
    36: 44,
    51: 67,
    71: 91,
    80: 100,
}


class GameRoom(DurableObject):

    def __init__(self, ctx, env):
        super().__init__(ctx, env)
        self.ctx = ctx
        self.env = env

    # =====================================
    # STORAGE
    # =====================================

    async def get_data(self):
        return await self.ctx.storage.get("room")

    async def save_data(self, data):
        await self.ctx.storage.put("room", data)
        await self.broadcast_state()

    # =====================================
    # WEBSOCKET
    # =====================================

    async def broadcast_state(self):
        data = await self.get_data()

        if not data:
            print("[WEBSOCKET] Room data belum tersedia")
            return

        state = await self.get_state()

        message = json.dumps({
            "type": "state",
            "data": state
        })

        # Nama method yang benar pada workers-py
        sockets = self.ctx.getWebSockets()

        print(
            f"[WEBSOCKET] Jumlah koneksi: {len(sockets)}"
        )

        for ws in sockets:
            try:
                ws.send(message)
                print("[WEBSOCKET] Pesan berhasil dikirim")
            except Exception as error:
                print(
                    f"[WEBSOCKET] Gagal mengirim: {error}"
                )

    async def fetch(self, request):
        upgrade = request.headers.get("Upgrade")

        if upgrade != "websocket":
            return Response(
                "WebSocket upgrade required",
                status=426
            )

        if request.method != "GET":
            return Response(
                "WebSocket requires GET",
                status=400
            )

        client, server = WebSocketPair.new().object_values()

        self.ctx.acceptWebSocket(server)

        print("[WEBSOCKET] Client berhasil diterima")

        return Response(
            None,
            status=101,
            web_socket=client
        )

    async def webSocketMessage(self, ws, message):
        print("[WEBSOCKET] Pesan diterima dari client")
        await self.broadcast_state()

    async def webSocketClose(
        self,
        ws,
        code,
        reason,
        was_clean
    ):
        print(
            f"[WEBSOCKET] Koneksi ditutup: "
            f"code={code}, reason={reason}"
        )

        if (
            1000 <= code < 5000
            and code not in (1004, 1005, 1006, 1015)
        ):
            ws.close(code, reason)
        else:
            ws.close()

    async def webSocketError(self, ws, error):
        print(f"[WEBSOCKET] Socket error: {error}")

    # =====================================
    # PLAYER PUBLIC DATA
    # =====================================

    def player_public(self, player):
        total_answers = (
            player["correct_answers"]
            + player["wrong_answers"]
        )

        return {
            "id": player["id"],
            "name": player["name"],
            "character": player["character"],
            "position": player["position"],
            "online": player.get("online", False),
            "pending_question_id": player.get(
                "pending_question_id"
            ),
            "can_roll": player["can_roll"],
            "finished": player["finished"],
            "correct_answers": player["correct_answers"],
            "wrong_answers": player["wrong_answers"],
            "rolls": player["rolls"],
            "accuracy": (
                round(
                    player["correct_answers"]
                    / total_answers * 100
                )
                if total_answers > 0
                else 0
            ),
        }

    # =====================================
    # VALIDATION
    # =====================================

    def validate_host(self, data, token):
        if not secrets.compare_digest(
            str(data["host_token"]),
            str(token or "")
        ):
            raise ValueError("Invalid host token.")

    def get_player(self, data, player_id):
        player = data["players"].get(player_id)

        if not player:
            raise ValueError("Player not found.")

        return player

    # =====================================
    # ROOM INITIALIZATION
    # =====================================

    async def initialize(
        self,
        room_id,
        host_token,
        questions
    ):
        existing = await self.get_data()

        if existing:
            raise ValueError("Room already exists.")

        if not questions:
            raise ValueError("Question bank is empty.")

        data = {
            "room_id": room_id,
            "host_token": host_token,
            "questions": questions,
            "question_order": [
                q["id"] for q in questions
            ],
            "question_cursor": 0,
            "players": {},
            "started": False,
            "winner_id": None,
            "started_at": None,
            "finished_at": None,
            "finished_order": [],
        }

        random.shuffle(data["question_order"])

        await self.save_data(data)

        return {
            "room_id": room_id,
            "status": "created"
        }

    # =====================================
    # ADD PLAYER
    # =====================================

    async def add_player(self, name, character):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        if data["started"]:
            raise ValueError("Game has already started.")

        name = str(name or "").strip()
        character = str(character or "").strip()

        if not name:
            raise ValueError("Player name is required.")

        if len(name) > 30:
            raise ValueError("Player name is too long.")

        if not character:
            character = "default"

        player_id = secrets.token_urlsafe(12)

        player = {
            "id": player_id,
            "name": name,
            "character": character,
            "position": 1,
            "online": False,
            "pending_question_id": None,
            "can_roll": False,
            "finished": False,
            "correct_answers": 0,
            "wrong_answers": 0,
            "rolls": 0,
            "finish_order": None,
        }

        data["players"][player_id] = player

        await self.save_data(data)

        return {"id": player_id}

    # =====================================
    # PLAYER ONLINE STATUS
    # =====================================

    async def set_player_online(self, player_id, online):
        data = await self.get_data()

        if not data:
            return

        player = data["players"].get(player_id)

        if player:
            player["online"] = bool(online)
            await self.save_data(data)

    # =====================================
    # REMOVE PLAYER
    # =====================================

    async def remove_player(self, player_id, host_token):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        self.validate_host(data, host_token)

        if data["started"]:
            raise ValueError(
                "Cannot remove players after game starts."
            )

        if player_id not in data["players"]:
            raise ValueError("Player not found.")

        del data["players"][player_id]

        await self.save_data(data)

        return {"status": "removed"}

    # =====================================
    # START GAME
    # =====================================

    async def start_game(self, host_token):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        self.validate_host(data, host_token)

        if data["started"]:
            raise ValueError("Game has already started.")

        if not data["players"]:
            raise ValueError("At least one player is required.")

        data["started"] = True
        data["started_at"] = time.time()

        await self.save_data(data)

        return {"status": "started"}

    # =====================================
    # GET GAME STATE
    # =====================================

    async def get_state(self):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        players = [
            self.player_public(player)
            for player in data["players"].values()
        ]

        return {
            "room_id": data["room_id"],
            "started": data["started"],
            "winner_id": data["winner_id"],
            "players": players,
            "snakes": SNAKES,
            "ladders": LADDERS,
        }

    # =====================================
    # RESUME PLAYER
    # =====================================

    async def resume_player(self, player_id):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        player = self.get_player(data, player_id)

        pending = None
        question_id = player["pending_question_id"]

        if question_id:
            question = next(
                (
                    q for q in data["questions"]
                    if q["id"] == question_id
                ),
                None
            )

            if question:
                pending = {
                    "id": question["id"],
                    "prompt": question["prompt"],
                    "options": question["options"],
                }

        return {
            "started": data["started"],
            "winner_id": data["winner_id"],
            "player": self.player_public(player),
            "pending_question": pending,
        }

    # =====================================
    # GET QUESTION
    # =====================================

    async def get_question(self, player_id):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        if not data["started"]:
            raise ValueError("Game has not started.")

        player = self.get_player(data, player_id)

        if player["finished"]:
            raise ValueError("Player has finished the game.")

        if player["can_roll"]:
            raise ValueError("Player must roll the dice first.")

        if player["pending_question_id"]:
            raise ValueError(
                "Player already has a pending question."
            )

        order = data["question_order"]

        if not order:
            raise ValueError("Question bank is empty.")

        cursor = data["question_cursor"] % len(order)
        question_id = order[cursor]

        data["question_cursor"] += 1

        question = next(
            q for q in data["questions"]
            if q["id"] == question_id
        )

        player["pending_question_id"] = question_id

        await self.save_data(data)

        return {
            "id": question["id"],
            "prompt": question["prompt"],
            "options": question["options"],
        }

    # =====================================
    # ANSWER QUESTION
    # =====================================

    async def answer_question(
        self,
        player_id,
        question_id,
        answer_index
    ):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        if not data["started"]:
            raise ValueError("Game has not started.")

        player = self.get_player(data, player_id)

        if player["finished"]:
            raise ValueError("Player has finished the game.")

        if player["pending_question_id"] != question_id:
            raise ValueError("Invalid question.")

        if (
            isinstance(answer_index, bool)
            or not isinstance(answer_index, int)
        ):
            raise ValueError("Invalid answer.")

        question = next(
            (
                q for q in data["questions"]
                if q["id"] == question_id
            ),
            None
        )

        if not question:
            raise ValueError("Question not found.")

        if not 0 <= answer_index < len(question["options"]):
            raise ValueError("Answer index out of range.")

        correct = (
            answer_index == question["correct_index"]
        )

        player["pending_question_id"] = None

        if correct:
            player["correct_answers"] += 1
            player["can_roll"] = True
        else:
            player["wrong_answers"] += 1
            player["can_roll"] = False

        await self.save_data(data)

        return {
            "correct": correct,
            "can_roll": player["can_roll"],
            "explanation": question.get("explanation", ""),
            "player": self.player_public(player),
        }

    # =====================================
    # ROLL DICE
    # =====================================

    async def roll_dice(self, player_id):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        if not data["started"]:
            raise ValueError("Game has not started.")

        player = self.get_player(data, player_id)

        if player["finished"]:
            raise ValueError("Player has finished the game.")

        if not player["can_roll"]:
            raise ValueError(
                "Answer the question correctly first."
            )

        dice = random.randint(1, 6)

        old_position = player["position"]
        target = old_position + dice

        event = "normal"
        landed_on = target

        if target > 100:
            new_position = old_position
            event = "overshoot"

        elif target == 100:
            new_position = 100

        elif target in LADDERS:
            new_position = LADDERS[target]
            event = "ladder"

        elif target in SNAKES:
            new_position = SNAKES[target]
            event = "snake"

        else:
            new_position = target

        player["position"] = new_position
        player["rolls"] += 1
        player["can_roll"] = False

        if new_position == 100:
            player["finished"] = True

            data["finished_order"].append(player_id)

            player["finish_order"] = len(
                data["finished_order"]
            )

            if not data["winner_id"]:
                data["winner_id"] = player_id
                event = "win"

            if (
                len(data["finished_order"])
                == len(data["players"])
            ):
                data["finished_at"] = time.time()

        await self.save_data(data)

        return {
            "dice": dice,
            "from": old_position,
            "landed_on": landed_on,
            "to": new_position,
            "event": event,
            "winner_id": data["winner_id"],
            "game_finished": (
                data["finished_at"] is not None
            ),
            "player": self.player_public(player),
        }

    # =====================================
    # LEADERBOARD
    # =====================================

    async def get_leaderboard(self, host_token):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        self.validate_host(data, host_token)

        players = list(data["players"].values())

        players.sort(
            key=lambda p: (
                not p["finished"],
                p["finish_order"] or 999999,
                -p["position"],
                -p["correct_answers"],
                p["wrong_answers"],
            )
        )

        result = []

        for rank, player in enumerate(players, start=1):
            item = self.player_public(player)
            item["rank"] = rank
            result.append(item)

        return {"players": result}

    # =====================================
    # GAME HISTORY
    # =====================================

    async def get_history(self, host_token):
        data = await self.get_data()

        if not data:
            raise ValueError("Room not found.")

        self.validate_host(data, host_token)

        players = list(data["players"].values())

        players.sort(
            key=lambda p: (
                not p["finished"],
                p["finish_order"] or 999999,
                -p["position"],
            )
        )

        history_players = []

        for rank, player in enumerate(players, start=1):
            total = (
                player["correct_answers"]
                + player["wrong_answers"]
            )

            history_players.append({
                "rank": rank,
                "character": player["character"],
                "name": player["name"],
                "result": (
                    "Winner"
                    if player["id"] == data["winner_id"]
                    else (
                        "Finished"
                        if player["finished"]
                        else "Not finished"
                    )
                ),
                "position": player["position"],
                "correct_answers": player["correct_answers"],
                "wrong_answers": player["wrong_answers"],
                "accuracy": (
                    round(
                        player["correct_answers"] / total * 100
                    )
                    if total
                    else 0
                ),
                "rolls": player["rolls"],
            })

        return {
            "total_players": len(players),
            "total_correct_answers": sum(
                p["correct_answers"] for p in players
            ),
            "total_wrong_answers": sum(
                p["wrong_answers"] for p in players
            ),
            "total_rolls": sum(
                p["rolls"] for p in players
            ),
            "game_finished": (
                data["finished_at"] is not None
            ),
            "started_at": data["started_at"],
            "finished_at": data["finished_at"],
            "players": history_players,
        }

    # =====================================
    # CONNECTION TEST
    # =====================================

    async def ping(self):
        return {
            "status": "success",
            "message": "GameRoom Durable Object aktif"
        }
