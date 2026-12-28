
from dataclasses import dataclass, field
from secrets import token_urlsafe, randbelow
from threading import RLock
from datetime import datetime, timezone


SNAKES = {
    16: 6, 47: 26, 49: 11, 56: 53, 62: 19,
    64: 60, 87: 24, 93: 73, 95: 75, 98: 78
}

LADDERS = {
    1: 38, 4: 14, 9: 31, 21: 42, 28: 84,
    36: 44, 51: 67, 71: 91, 80: 100
}


class GameError(Exception):
    pass


@dataclass(frozen=True)
class Question:
    id: str
    prompt: str
    options: list[str]
    correct_index: int
    explanation: str = ""


@dataclass
class Player:
    id: str
    name: str
    character: str
    position: int = 1
    correct_answers: int = 0
    wrong_answers: int = 0
    rolls: int = 0
    pending_question_id: str | None = None
    can_roll: bool = False
    finished: bool = False
    finish_order: int | None = None
    finished_at: str | None = None
    online: bool = False

    def public(self):
        total = self.correct_answers + self.wrong_answers

        accuracy = (
            round(self.correct_answers / total * 100, 2)
            if total else 0
        )

        return {
            "id": self.id,
            "name": self.name,
            "character": self.character,
            "position": self.position,
            "correct_answers": self.correct_answers,
            "wrong_answers": self.wrong_answers,
            "rolls": self.rolls,
            "accuracy": accuracy,
            "total_answers": total,
            "pending_question_id": self.pending_question_id,
            "can_roll": self.can_roll,
            "finished": self.finished,
            "finish_order": self.finish_order,
            "finished_at": self.finished_at,
            "online": self.online
        }


@dataclass
class Room:
    id: str
    host_token: str
    questions: list[Question]
    players: dict[str, Player] = field(default_factory=dict)
    started: bool = False
    winner_id: str | None = None
    order: list[str] = field(default_factory=list)
    cursor: int = 0
    finished_order: list[str] = field(default_factory=list)
    started_at: str | None = None
    finished_at: str | None = None
    lock: RLock = field(default_factory=RLock, repr=False)

    def shuffle(self):
        self.order = [q.id for q in self.questions]

        for i in range(len(self.order) - 1, 0, -1):
            j = randbelow(i + 1)
            self.order[i], self.order[j] = (
                self.order[j],
                self.order[i]
            )

        self.cursor = 0

    def next_question(self):
        if not self.questions:
            raise GameError("The question bank is empty.")

        if self.cursor >= len(self.order):
            self.shuffle()

        qid = self.order[self.cursor]
        self.cursor += 1

        return next(q for q in self.questions if q.id == qid)


class GameEngine:

    def __init__(self):
        self.rooms = {}
        self.lock = RLock()

    def create_room(self, questions):
        if not questions:
            raise GameError("The question bank is empty.")

        if len({q.id for q in questions}) != len(questions):
            raise GameError("Question IDs must be unique.")

        with self.lock:
            rid = (
                token_urlsafe(5)
                .replace("-", "")
                .replace("_", "")[:7]
                .upper()
            )

            while rid in self.rooms:
                rid = (
                    token_urlsafe(5)
                    .replace("-", "")
                    .replace("_", "")[:7]
                    .upper()
                )

            token = token_urlsafe(24)
            room = Room(rid, token, list(questions))
            room.shuffle()
            self.rooms[rid] = room

        return rid, token

    def get_room(self, rid):
        try:
            return self.rooms[rid.upper()]
        except (KeyError, AttributeError):
            raise GameError("Room not found.")

    def add_player(self, rid, name, character):
        room = self.get_room(rid)

        with room.lock:
            if room.started:
                raise GameError("The game has already started.")

            name = name.strip()
            character = character.strip()

            if not name or not character:
                raise GameError("Name and character are required.")

            player = Player(
                id=token_urlsafe(9),
                name=name,
                character=character
            )

            room.players[player.id] = player
            return player.public()

    # =================================
    # PLAYER PRESENCE
    # =================================

    def set_player_online(self, rid, pid, online):
        room = self.get_room(rid)

        with room.lock:
            player = room.players.get(pid)

            if not player:
                return False

            player.online = bool(online)
            return True

    # =================================
    # KICK PLAYER
    # =================================

    def remove_player(self, rid, pid, host_token):
        room = self.get_room(rid)

        with room.lock:
            if host_token != room.host_token:
                raise GameError("Akses host ditolak.")

            if room.started:
                raise GameError(
                    "Players cannot be removed after the game starts."
                )

            player = room.players.get(pid)

            if not player:
                raise GameError("Player not found.")

            del room.players[pid]

            return {
                "success": True,
                "player_id": pid,
                "message": f"{player.name} has been removed from the room."
            }

    # =================================
    # START GAME
    # =================================

    def start(self, rid, host_token):
        room = self.get_room(rid)

        with room.lock:
            if host_token != room.host_token:
                raise GameError("Invalid host token.")

            if not room.players:
                raise GameError("There are no players yet.")

            if room.started:
                return self.state(rid)

            room.started = True
            room.started_at = datetime.now(
                timezone.utc
            ).isoformat()

            return self.state(rid)

    # =================================
    # GAME STATE
    # =================================

    def state(self, rid):
        room = self.get_room(rid)

        with room.lock:
            players = [
                p.public()
                for p in room.players.values()
            ]

            online_count = sum(
                1 for p in room.players.values()
                if p.online
            )

            return {
                "room_id": room.id,
                "started": room.started,
                "winner_id": room.winner_id,
                "finished_order": room.finished_order.copy(),
                "game_finished": room.winner_id is not None,
                "started_at": room.started_at,
                "finished_at": room.finished_at,
                "total_players": len(players),
                "online_players": online_count,
                "offline_players": len(players) - online_count,
                "players": players,
                "snakes": SNAKES,
                "ladders": LADDERS
            }

    # =================================
    # RESUME PLAYER
    # =================================

    def resume_player(self, rid, pid):
        room = self.get_room(rid)

        with room.lock:
            player = room.players.get(pid)

            if not player:
                raise GameError(
                    "Player session not found. "
                    "You may have been removed from the room."
                )

            pending = None

            if player.pending_question_id:
                question = next(
                    (
                        q for q in room.questions
                        if q.id == player.pending_question_id
                    ),
                    None
                )

                if question:
                    pending = {
                        "id": question.id,
                        "prompt": question.prompt,
                        "options": question.options
                    }

            return {
                "room_id": room.id,
                "started": room.started,
                "winner_id": room.winner_id,
                "game_finished": room.winner_id is not None,
                "player": player.public(),
                "pending_question": pending
            }

    # =================================
    # GET QUESTION
    # =================================

    def get_question(self, rid, pid):
        room = self.get_room(rid)

        with room.lock:
            if not room.started or room.winner_id:
                raise GameError(
                    "The game is not active or has ended."
                )

            player = room.players.get(pid)

            if not player:
                raise GameError("Player not found.")

            if player.finished:
                raise GameError("This player has already finished.")

            if player.can_roll:
                raise GameError(
                    "Roll the dice first."
                )

            if player.pending_question_id:
                raise GameError(
                    "A question is still active."
                )

            question = room.next_question()
            player.pending_question_id = question.id

            return {
                "id": question.id,
                "prompt": question.prompt,
                "options": question.options
            }

    # =================================
    # ANSWER
    # =================================

    def answer(self, rid, pid, qid, answer_index):
        room = self.get_room(rid)

        with room.lock:
            if not room.started or room.winner_id:
                raise GameError(
                    "The game is not active or has ended."
                )

            player = room.players.get(pid)

            if not player:
                raise GameError("Player not found.")

            if player.finished:
                raise GameError("This player has already finished.")

            if player.pending_question_id != qid:
                raise GameError(
                    "The question was already answered or is inactive."
                )

            question = next(
                (q for q in room.questions if q.id == qid),
                None
            )

            if question is None:
                raise GameError("Question not found.")

            if (
                not isinstance(answer_index, int)
                or isinstance(answer_index, bool)
                or not 0 <= answer_index < len(question.options)
            ):
                raise GameError("Invalid answer.")

            correct = answer_index == question.correct_index

            player.pending_question_id = None
            player.can_roll = correct

            if correct:
                player.correct_answers += 1
            else:
                player.wrong_answers += 1

            return {
                "correct": correct,
                "can_roll": player.can_roll,
                "explanation": question.explanation,
                "player": player.public()
            }

    # =================================
    # ROLL DICE
    # =================================

    def roll(self, rid, pid):
        room = self.get_room(rid)

        with room.lock:
            if not room.started or room.winner_id:
                raise GameError(
                    "The game is not active or has ended."
                )

            player = room.players.get(pid)

            if not player:
                raise GameError("Player not found.")

            if player.finished:
                raise GameError("This player has already finished.")

            if not player.can_roll:
                raise GameError(
                    "Dice already rolled, or the answer is not correct yet."
                )

            dice = randbelow(6) + 1

            old = player.position
            target = old + dice

            new = old
            event = "move"

            if target > 100:
                event = "overshoot"
            elif target in LADDERS:
                new = LADDERS[target]
                event = "ladder"
            elif target in SNAKES:
                new = SNAKES[target]
                event = "snake"
            else:
                new = target

            player.position = new
            player.rolls += 1
            player.can_roll = False

            if new == 100:
                player.finished = True
                player.finish_order = len(room.finished_order) + 1
                player.finished_at = datetime.now(
                    timezone.utc
                ).isoformat()

                room.finished_order.append(player.id)
                room.winner_id = player.id
                room.finished_at = player.finished_at
                event = "win"

            return {
                "dice": dice,
                "from": old,
                "landed_on": target if target <= 100 else old,
                "to": new,
                "event": event,
                "winner_id": room.winner_id,
                "game_finished": room.winner_id is not None,
                "player": player.public()
            }

    # =================================
    # LEADERBOARD
    # =================================

    def leaderboard(self, rid, host_token):
        room = self.get_room(rid)

        with room.lock:
            if host_token != room.host_token:
                raise GameError(
                    "Akses leaderboard host ditolak."
                )

            ranked = sorted(
                room.players.values(),
                key=lambda p: (
                    not p.finished,
                    p.finish_order if p.finished else 999999,
                    -p.position,
                    -p.correct_answers,
                    p.wrong_answers
                )
            )

            return {
                "room_id": room.id,
                "started": room.started,
                "winner_id": room.winner_id,
                "game_finished": room.winner_id is not None,
                "started_at": room.started_at,
                "finished_at": room.finished_at,
                "finished_order": room.finished_order.copy(),
                "players": [
                    {
                        **p.public(),
                        "rank": i + 1
                    }
                    for i, p in enumerate(ranked)
                ]
            }

    # =================================
    # GAME HISTORY
    # =================================

    def game_history(self, rid, host_token):
        room = self.get_room(rid)

        with room.lock:
            if host_token != room.host_token:
                raise GameError(
                    "Access to host history denied."
                )

            ranked = sorted(
                room.players.values(),
                key=lambda p: (
                    not p.finished,
                    p.finish_order if p.finished else 999999,
                    -p.position,
                    -p.correct_answers,
                    p.wrong_answers
                )
            )

            players = []

            for index, player in enumerate(ranked, start=1):
                players.append({
                    **player.public(),
                    "rank": index,
                    "result": (
                        "Winner"
                        if player.finished
                        else "Not finished"
                    )
                })

            return {
                "room_id": room.id,
                "started": room.started,
                "game_finished": room.winner_id is not None,
                "winner_id": room.winner_id,
                "finished_order": room.finished_order.copy(),
                "started_at": room.started_at,
                "finished_at": room.finished_at,
                "total_players": len(room.players),
                "total_correct_answers": sum(
                    p.correct_answers for p in room.players.values()
                ),
                "total_wrong_answers": sum(
                    p.wrong_answers for p in room.players.values()
                ),
                "total_rolls": sum(
                    p.rolls for p in room.players.values()
                ),
                "players": players
            }
