const includedPhotos = Array.from({ length: 25 }, (_, index) =>
  "photos/" + String(index + 1).padStart(2, "0") + ".jpg"
);
const pairsPerGame = 12;
const pageParams = new URLSearchParams(location.search);
const onlineMode = pageParams.has("room") || pageParams.has("online");
const board = document.querySelector("#board");
const status = document.querySelector("#status");
const scores = document.querySelector(".scores");
const progress = document.querySelector("#progress");
const playerBadges = [...scores.querySelectorAll(".player")];
const scoreValues = playerBadges.map(badge => badge.querySelector("strong"));
const nameLabels = playerBadges.map(badge => badge.querySelector("span"));
const setup = document.querySelector("#player-setup");
const nameFields = [...setup.querySelectorAll("input")];
const start = document.querySelector("#start");
const changePlayers = document.querySelector("#change-players");
const replay = document.querySelector("#replay");
const input = document.querySelector("#photos");
const pickerLabel = document.querySelector("#picker-label");
const photoStatus = document.querySelector("#photo-status");
const confetti = document.querySelector("#confetti");
const photoViewer = document.querySelector("#photo-viewer");
const fullPhoto = photoViewer.querySelector("img");

let photos = [];
let names = [];
let localPhotos = [];
let points = [0, 0];
let player = 0;
let first = null;
let hideTimer = null;
let finished = false;

function shuffled(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function updateScores() {
  playerBadges.forEach((badge, index) => {
    scoreValues[index].textContent = points[index];
    badge.classList.toggle("active", !finished && index === player);
  });
  progress.textContent = (points[0] + points[1]) + " / " + pairsPerGame + " parova";
  status.classList.toggle("finished", finished);
}

function startGame() {
  confetti.replaceChildren();
  clearTimeout(hideTimer);
  hideTimer = null;
  first = null;
  finished = false;
  points = [0, 0];
  player = 0;

  const selection = shuffled(photos).slice(0, pairsPerGame);
  const deck = shuffled([...selection, ...selection]);
  board.replaceChildren(...deck.map(makeCard));
  board.classList.remove("review");
  board.hidden = false;
  scores.hidden = false;
  progress.hidden = false;
  replay.hidden = false;
  replay.textContent = "Nova partija";
  changePlayers.hidden = false;
  status.textContent = "Na potezu: " + names[player] + ". Okreni dvije karte.";
  updateScores();
}

function createCardButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "card";
  button.innerHTML = `
    <span class="card-turn" aria-hidden="true">
      <span class="card-face card-cover">♥</span>
      <span class="card-face card-photo"><img alt="" draggable="false"><span class="match-mark">✓</span></span>
    </span>`;
  return button;
}

function openPhoto(photo) {
  fullPhoto.src = photo;
  photoViewer.showModal();
}

function makeCard(photo, index) {
  const button = createCardButton();
  button.querySelector("img").src = photo;
  const label = "Karta " + (index + 1);
  const card = { photo, button, label };
  showCard(card, false);
  button.addEventListener("click", () => {
    if (finished) {
      openPhoto(photo);
    } else {
      flip(card);
    }
  });
  return button;
}

function showCard(card, show) {
  card.button.classList.toggle("open", show);
  card.button.setAttribute("aria-label", card.label + (show ? ", otvorena" : ", zatvorena"));
}

function markMatched(card) {
  card.button.classList.add("matched");
  card.button.setAttribute("aria-label", card.label + ", pronađen par");
  card.button.disabled = true;
}

function flip(card) {
  if (hideTimer !== null || card === first || card.button.disabled) return;

  showCard(card, true);
  if (first === null) {
    first = card;
    status.textContent = "Okreni još jednu kartu.";
    return;
  }

  if (first.photo !== card.photo) {
    status.textContent = "Karte se ne podudaraju.";
    hideTimer = setTimeout(() => {
      showCard(first, false);
      showCard(card, false);
      first = null;
      hideTimer = null;
      player = 1 - player;
      status.textContent = "Na potezu: " + names[player] + ". Okreni dvije karte.";
      updateScores();
    }, 1200);
    return;
  }

  markMatched(first);
  markMatched(card);
  first = null;
  points[player]++;
  finished = points[0] + points[1] === pairsPerGame;
  if (finished) {
    if (points[0] === points[1]) {
      status.textContent = "Uff, close one! Time for a rematch.";
      replay.textContent = "Revanš";
    } else {
      status.textContent = "Pobjeda: " + names[points[0] > points[1] ? 0 : 1] + "!";
      celebrate();
    }
    status.textContent += " Dodirni kartu za cijelu fotografiju.";
    board.classList.add("review");
    for (const [index, button] of [...board.children].entries()) {
      button.disabled = false;
      button.setAttribute("aria-label", "Otvori fotografiju s karte " + (index + 1));
    }
  } else {
    status.textContent = "Pogodak! Još jedan potez za " + names[player] + ".";
  }
  updateScores();
}

function celebrate() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const colors = ["#f1b9bb", "#ffd082", "#a3d3b8", "#ddadff", "#fbede6"];
  const pieces = Array.from({ length: 42 }, (_, index) => {
    const piece = document.createElement("span");
    piece.style.setProperty("--left", Math.random() * 100 + "%");
    piece.style.setProperty("--drift", (Math.random() - .5) * 28 + "vw");
    piece.style.setProperty("--delay", Math.random() * .45 + "s");
    piece.style.setProperty("--duration", 1 + Math.random() * .75 + "s");
    piece.style.background = colors[index % colors.length];
    piece.addEventListener("animationend", () => piece.remove(), { once: true });
    return piece;
  });
  confetti.replaceChildren(...pieces);
}

async function checkPhotos(urls) {
  for (const url of urls) {
    const image = new Image();
    image.src = url;
    await image.decode();
  }
}

nameFields.forEach(field => {
  field.addEventListener("input", () => field.setCustomValidity(""));
});
setup.addEventListener("submit", event => {
  event.preventDefault();
  if (photos.length < pairsPerGame) return;

  const emptyField = nameFields.find(field => !field.value.trim());
  if (emptyField) {
    emptyField.setCustomValidity("Unesi ime igrača.");
    emptyField.reportValidity();
    return;
  }

  names = nameFields.map(field => field.value.trim());
  nameLabels.forEach((label, index) => { label.textContent = names[index]; });
  setup.hidden = true;
  startGame();
  board.firstElementChild.focus({ preventScroll: true });
});
changePlayers.addEventListener("click", () => {
  confetti.replaceChildren();
  clearTimeout(hideTimer);
  hideTimer = null;
  first = null;
  board.replaceChildren();
  setup.hidden = false;
  board.hidden = true;
  scores.hidden = true;
  progress.hidden = true;
  replay.hidden = true;
  changePlayers.hidden = true;
  status.classList.remove("finished");
  status.textContent = "Igrač 1 započinje partiju.";
  nameFields[0].focus();
});
photoViewer.addEventListener("close", () => fullPhoto.removeAttribute("src"));
photoViewer.addEventListener("click", event => {
  if (event.target === photoViewer) photoViewer.close();
});
replay.addEventListener("click", startGame);
input.addEventListener("change", async () => {
  const files = [...input.files];
  input.value = "";
  if (files.length === 0) return;
  if (files.length < pairsPerGame) {
    photoStatus.textContent = "Odaberi barem 12 fotografija odjednom.";
    return;
  }

  input.disabled = true;
  photoStatus.textContent = "Učitavam fotografije…";
  const urls = files.map(file => URL.createObjectURL(file));
  try {
    await checkPhotos(urls);
    const previousPhotos = localPhotos;
    localPhotos = urls;
    photos = urls;
    if (setup.hidden) {
      startGame();
    } else {
      start.disabled = false;
      status.textContent = "Igrač 1 započinje partiju.";
    }
    previousPhotos.forEach(url => URL.revokeObjectURL(url));
    pickerLabel.textContent = "Promijeni fotografije";
    photoStatus.textContent = "Učitano fotografija: " + photos.length + ".";
  } catch {
    urls.forEach(url => URL.revokeObjectURL(url));
    photoStatus.textContent = "Neke se fotografije ne mogu otvoriti. Pokušaj s JPG, PNG ili WebP slikama.";
  } finally {
    input.disabled = false;
  }
});

async function loadIncludedPhotos() {
  if (includedPhotos.length < pairsPerGame) return;

  input.disabled = true;
  status.textContent = "Učitavam fotografije…";
  try {
    await Promise.all(includedPhotos.map(url => checkPhotos([url])));
    photos = [...includedPhotos];
    start.disabled = false;
    status.textContent = "Igrač 1 započinje partiju.";
    pickerLabel.textContent = "Promijeni fotografije";
  } catch {
    status.textContent = "Fotografije se nisu učitale. Odaberi barem 12 slika sa svog uređaja.";
  } finally {
    input.disabled = false;
  }
}

if (!onlineMode) loadIncludedPhotos();
