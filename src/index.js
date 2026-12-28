import { Container, getContainer } from "@cloudflare/containers";

export class GameContainer extends Container {
  defaultPort = 8000;   // sama dengan port uvicorn di Dockerfile
  sleepAfter = "2h";    // tidur jika 2 jam tidak ada aktivitas
}

export default {
  fetch(request, env) {
    // Semua orang diarahkan ke SATU container, karena data room disimpan di memori
    return getContainer(env.GAME, "main").fetch(request);
  },
};
