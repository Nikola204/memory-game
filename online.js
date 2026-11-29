if (onlineMode) {
  const roomForm = document.querySelector("#room-setup");
  const roomName = document.querySelector("#room-name");
  const roomSubmit = document.querySelector("#room-submit");
  const invite = document.querySelector("#invite");
  const inviteLink = document.querySelector("#invite-link");
  const copyInvite = document.querySelector("#copy-invite");
  const onlineReplay = document.querySelector("#online-replay");
  const surrender = document.querySelector("#surrender");
  const connection = document.querySelector("#connection");
  let roomId = pageParams.get("room");
  let token = roomId ? sessionStorage.getItem("memory-room:" + roomId) : null;
  let current = null;
  let busy = false;
  let connected = false;
  let retryDelay = 500;

  setup.hidden = true;
  document.querySelector("#online-mode").hidden = true;
  document.querySelector(".file-picker").hidden = true;
  document.querySelector("#local-mode").hidden = false;
  roomForm.hidden = Boolean(token);
  roomSubmit.textContent = roomId ? "Pridruži se" : "Napravi sobu";
  status.textContent = token ? "Spajam se na sobu…" : "";

  async function request(path, data) {
    const headers = token ? { Authorization: "Bearer " + token } : {};
    if (data) headers["Content-Type"] = "application/json";
    const response = await fetch("/api/rooms" + path, {
      method: data ? "POST" : "GET", headers, body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(8000)
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      throw Object.assign(new Error(result?.error ?? "Otvori igru preko poslužitelja za online partiju."), {
        status: result ? response.status : 0
      });
    }
    return result;
  }

  function render(next) {
    if (current && next.revision <= current.revision) return;
    const previous = current;
    current = next;
    roomForm.hidden = true;
    invite.hidden = !next.waiting;
    board.hidden = next.waiting;
    scores.hidden = next.waiting;
    progress.hidden = next.waiting;
    onlineReplay.hidden = !next.finished;
    surrender.hidden = next.waiting || next.finished;
    if (next.waiting) {
      const link = new URL(location.pathname, location.origin);
      link.searchParams.set("room", roomId);
      inviteLink.value = link.href;
      status.textContent = "Pošalji link drugom igraču.";
      return;
    }

    if (!previous || previous.waiting || previous.round !== next.round) {
      if (photoViewer.open) photoViewer.close();
      confetti.replaceChildren();
      board.replaceChildren(...next.cards.map((_, index) => {
        const button = createCardButton();
        button.addEventListener("click", () => {
          if (current.finished) {
            openPhoto(includedPhotos[current.cards[index].photo - 1]);
          } else {
            move("flip", { index });
          }
        });
        return button;
      }));
    }

    board.classList.toggle("review", next.finished);
    next.cards.forEach(({ photo, matched }, index) => {
      const button = board.children[index];
      const image = button.querySelector("img");
      const source = photo === null ? "" : includedPhotos[photo - 1];
      if (source && image.getAttribute("src") !== source) image.src = source;
      showCard({ button, label: "Karta " + (index + 1) }, Boolean(source));
      button.classList.toggle("matched", matched);
      button.disabled = next.finished ? !matched :
        matched || next.mismatch || next.turn !== next.seat || next.open.includes(index);
      if (next.finished && matched) button.setAttribute("aria-label", "Otvori fotografiju s karte " + (index + 1));
    });

    names = next.names;
    points = next.points;
    player = next.turn;
    finished = next.finished;
    nameLabels.forEach((label, index) => { label.textContent = names[index]; });
    if (finished) {
      const tied = next.forfeited === null && points[0] === points[1];
      const winner = next.forfeited === null ? Number(points[1] > points[0]) : 1 - next.forfeited;
      status.textContent = tied ? "Uff, close one! Time for a rematch." : "Pobjeda: " + names[winner] + "!";
      if (next.forfeited !== null) status.textContent = "Predaja: " + names[next.forfeited] + ". " + status.textContent;
      if (next.cards.some(card => card.matched)) status.textContent += " Dodirni kartu za cijelu fotografiju.";
      if (!tied && previous && previous.round === next.round && !previous.finished) celebrate();
    } else if (next.mismatch) {
      status.textContent = "Karte se ne podudaraju.";
    } else if (next.turn !== next.seat) {
      status.textContent = "Na potezu: " + names[next.turn] + ".";
    } else {
      status.textContent = next.open.length ? "Okreni još jednu kartu." : "Ti si na potezu.";
    }
    updateScores();
  }

  function connect() {
    const url = new URL("/api/live", location.origin);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    const deadline = setTimeout(() => socket.close(), 8000);

    socket.addEventListener("open", () => socket.send(JSON.stringify({ id: roomId, token })));
    socket.addEventListener("message", event => {
      clearTimeout(deadline);
      if (!connected) connection.textContent = "";
      connected = true;
      retryDelay = 500;
      render(JSON.parse(event.data));
    });
    socket.addEventListener("close", event => {
      clearTimeout(deadline);
      connected = false;
      if (event.code === 4404 || event.code === 4401) {
        sessionStorage.removeItem("memory-room:" + roomId);
        board.querySelectorAll("button").forEach(button => { button.disabled = true; });
        onlineReplay.hidden = true;
        surrender.hidden = true;
        invite.hidden = true;
        status.textContent = "Soba više nije dostupna.";
        connection.textContent = "Vrati se na početak za novu sobu.";
        return;
      }
      connection.textContent = "Veza je prekinuta. Pokušavam ponovno…";
      setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 8000);
    });
  }

  async function move(action, data = {}) {
    if (busy || !connected) return;
    busy = true;
    try {
      render(await request("/" + roomId + "/" + action, { ...data, revision: current.revision, round: current.round }));
      if (connected) connection.textContent = "";
    } catch (error) {
      connection.textContent = error.message;
    } finally {
      busy = false;
    }
  }

  roomForm.addEventListener("submit", async event => {
    event.preventDefault();
    const name = roomName.value.trim();
    if (!name || busy) return;
    busy = true;
    roomSubmit.disabled = true;
    try {
      const result = await request(roomId ? "/" + roomId + "/join" : "", { name });
      ({ id: roomId, token } = result);
      sessionStorage.setItem("memory-room:" + roomId, token);
      const url = new URL(location.href);
      url.searchParams.delete("online");
      url.searchParams.set("room", roomId);
      history.replaceState(null, "", url);
      render(result.state);
      connection.textContent = "";
      connect();
    } catch (error) {
      connection.textContent = error.message;
    } finally {
      busy = false;
      roomSubmit.disabled = false;
    }
  });
  copyInvite.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(inviteLink.value);
      connection.textContent = "Pozivni link je kopiran.";
    } catch {
      inviteLink.select();
      connection.textContent = "Kopiraj označeni link.";
    }
  });
  onlineReplay.addEventListener("click", () => move("rematch"));
  surrender.addEventListener("click", () => {
    if (confirm("Predati trenutni meč?")) move("surrender");
  });
  if (token) connect();
}
