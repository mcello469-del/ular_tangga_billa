
async function post(url, data) {
    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.detail || "Something went wrong.");
    }

    return result;
}

// BUAT ROOM SEBAGAI HOST
document.querySelector("#create").onclick = async () => {
    const button = document.querySelector("#create");
    const message = document.querySelector("#created");

    try {
        button.disabled = true;
        message.textContent = "Creating room...";

        const data = await post("/api/rooms", {});

        sessionStorage.setItem("hostRoom", data.room_id);
        sessionStorage.setItem("hostToken", data.host_token);

        message.textContent = "Room created. Opening dashboard...";

        window.location.href = "/host";

    } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
    }
};

// GABUNG ROOM SEBAGAI PEMAIN
document.querySelector("#join").onclick = async () => {
    const button = document.querySelector("#join");
    const message = document.querySelector("#joined");

    try {
        const room = document.querySelector("#room").value.trim().toUpperCase();
        const name = document.querySelector("#name").value.trim();
        const character = document.querySelector("#character").value;

        if (!room) {
            throw new Error("Enter the room code first.");
        }

        if (!name) {
            throw new Error("Enter your name first.");
        }

        button.disabled = true;
        message.textContent = "Joining room...";

        const data = await post(`/api/rooms/${room}/players`, {
            name: name,
            character: character
        });

        sessionStorage.setItem("playerId", data.id);
        sessionStorage.setItem("playerRoom", room);

        message.textContent = "Joined. Opening the game...";

        window.location.href = "/play";

    } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
    }
};
