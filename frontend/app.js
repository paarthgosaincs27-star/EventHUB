const qrCode = document.querySelector("#qrCode");
const registrationForm = document.querySelector("#registrationForm");
const ticketTable = document.querySelector("#ticketTable");
const ticketName = document.querySelector("#ticketName");
const ticketEvent = document.querySelector("#ticketEvent");
const ticketType = document.querySelector("#ticketType");
const ticketId = document.querySelector("#ticketId");
const registrationStatus = document.querySelector("#registrationStatus");
const authModal = document.querySelector("#authModal");
const openLogin = document.querySelector("#openLogin");
const authForm = document.querySelector("#authForm");
const authStatus = document.querySelector("#authStatus");
const loginMode = document.querySelector("#loginMode");
const registerMode = document.querySelector("#registerMode");
const authNameField = document.querySelector("#authNameField");
const googleLogin = document.querySelector("#googleLogin");
const messageForm = document.querySelector("#messageForm");
const chatPanel = document.querySelector(".chat-panel");
const statTickets = document.querySelector("#statTickets");
const statMessages = document.querySelector("#statMessages");

const API_BASE = window.location.protocol === "file:" ? "http://localhost:5000" : window.location.origin;
let authMode = "login";
let authToken = localStorage.getItem("eventhubToken");
let currentUser = JSON.parse(localStorage.getItem("eventhubUser") || "null");
let eventsByName = new Map();
let issuedTickets = 5812;
let messages = 1048;

function authHeaders() {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || "Request failed.");
  }

  return data;
}

function setAuthMode(mode) {
  authMode = mode;
  const nameInput = authNameField.querySelector("input");
  loginMode.classList.toggle("active", mode === "login");
  registerMode.classList.toggle("active", mode === "register");
  authNameField.classList.toggle("hidden", mode === "login");
  nameInput.required = mode === "register";
  authForm.querySelector("h2").textContent = mode === "login" ? "Login to EVENTHUB" : "Create EVENTHUB Account";
  authForm.querySelector('button[value="default"]').textContent = mode === "login" ? "Authenticate" : "Create Account";
  authStatus.textContent = "";
}

function applyLogin(user, token) {
  currentUser = user;
  authToken = token;
  localStorage.setItem("eventhubUser", JSON.stringify(user));
  localStorage.setItem("eventhubToken", token);
  openLogin.textContent = user.role === "admin" ? "Admin Active" : user.name.split(" ")[0];
}

function generateTicketId() {
  return `EH-${new Date().getFullYear().toString().slice(-2)}${String(Date.now()).slice(-4)}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function renderQr(seed = "EVENTHUB") {
  qrCode.innerHTML = "";
  qrCode.classList.remove("real-qr");
  const hash = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0);

  for (let index = 0; index < 49; index += 1) {
    const block = document.createElement("span");
    const anchor =
      index < 2 ||
      index === 7 ||
      index === 8 ||
      index === 5 ||
      index === 6 ||
      index === 42 ||
      index === 43 ||
      index === 48;

    if ((index * 11 + hash) % 5 !== 0 || anchor) {
      qrCode.appendChild(block);
    } else {
      qrCode.appendChild(document.createElement("i"));
    }
  }
}

function renderQrImage(dataUrl, label) {
  qrCode.innerHTML = "";
  qrCode.classList.add("real-qr");
  const image = document.createElement("img");
  image.src = dataUrl;
  image.alt = label;
  qrCode.appendChild(image);
}

registrationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(registrationForm);
  const name = data.get("name").toString().trim();
  const email = data.get("email").toString().trim();
  const eventName = data.get("event").toString();
  const type = data.get("ticketType").toString();
  let id = generateTicketId();

  const backendEvent = eventsByName.get(eventName);

  ticketName.textContent = name;
  ticketEvent.textContent = eventName;
  ticketType.textContent = type;

  try {
    if (authToken && backendEvent) {
      registrationStatus.textContent = "Generating QR ticket...";
      const result = await apiRequest("/api/tickets/register", {
        method: "POST",
        body: JSON.stringify({ eventId: backendEvent.id, ticketType: type })
      });
      id = result.ticket.ticket_code;
      renderQrImage(result.qrDataUrl, `QR code for ticket ${id}`);
      registrationStatus.textContent = `Ticket ${id} saved in SQLite and QR generated.`;
    } else {
      renderQr(`${name}-${email}-${eventName}-${type}-${id}`);
      registrationStatus.textContent = authToken
        ? "Prototype QR generated. This event is not linked to the backend."
        : "Prototype QR generated. Login to save tickets in SQLite and generate a scannable backend QR.";
    }
  } catch (error) {
    renderQr(`${name}-${email}-${eventName}-${type}-${id}`);
    registrationStatus.textContent = `${error.message} Prototype QR shown instead.`;
  }

  ticketId.textContent = id;

  const row = document.createElement("tr");
  const cells = [name, eventName, type];

  cells.forEach((value) => {
    const cell = document.createElement("td");
    cell.textContent = value;
    row.appendChild(cell);
  });

  const statusCell = document.createElement("td");
  const status = document.createElement("span");
  status.className = "status-pill live";
  status.textContent = "Issued";
  statusCell.appendChild(status);
  row.appendChild(statusCell);
  ticketTable.prepend(row);

  issuedTickets += 1;
  statTickets.textContent = issuedTickets.toLocaleString("en-IN");
  registrationForm.reset();
});

openLogin.addEventListener("click", () => {
  authModal.showModal();
});

loginMode.addEventListener("click", () => setAuthMode("login"));
registerMode.addEventListener("click", () => setAuthMode("register"));

authForm.addEventListener("submit", (event) => {
  const submitter = event.submitter;
  if (submitter?.value === "cancel") {
    return;
  }

  event.preventDefault();
  const data = new FormData(authForm);
  const email = data.get("loginEmail").toString();
  const password = data.get("loginPassword").toString();
  const name = data.get("loginName").toString();
  const isAdmin = data.get("adminMode") === "on";
  const path = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
  const body =
    authMode === "login"
      ? { email, password }
      : { name, email, password, role: isAdmin ? "admin" : "customer" };

  authStatus.textContent = "Connecting to backend...";

  apiRequest(path, {
    method: "POST",
    body: JSON.stringify(body)
  })
    .then((result) => {
      applyLogin(result.user, result.token);
      authStatus.textContent = "Authenticated.";
      authModal.close();
      authForm.reset();
      setAuthMode("login");
    })
    .catch((error) => {
      authStatus.textContent = `${error.message} Make sure the backend is running.`;
    });
});

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(messageForm);
  const text = data.get("message").toString().trim();

  if (!text) {
    return;
  }

  const message = document.createElement("div");
  const label = document.createElement("span");
  const body = document.createElement("p");
  message.className = "message customer";
  label.textContent = "Customer";
  body.textContent = text;
  message.append(label, body);
  chatPanel.insertBefore(message, messageForm);
  messageForm.reset();

  messages += 1;
  statMessages.textContent = messages.toLocaleString("en-IN");
});

renderQr("Mira Kapoor-TechWave Summit 2026-VIP Pass-EH-2605-1842");
googleLogin.href = `${API_BASE}/api/auth/google`;

const googleToken = new URLSearchParams(window.location.search).get("token");
if (googleToken) {
  authToken = googleToken;
  localStorage.setItem("eventhubToken", googleToken);
  window.history.replaceState({}, document.title, window.location.pathname);
}

if (authToken && !currentUser) {
  apiRequest("/api/auth/me")
    .then((result) => applyLogin(result.user, authToken))
    .catch(() => localStorage.removeItem("eventhubToken"));
} else if (currentUser && authToken) {
  applyLogin(currentUser, authToken);
}

apiRequest("/api/events")
  .then((data) => {
    eventsByName = new Map(data.events.map((event) => [event.title, event]));
  })
  .catch(() => {
    eventsByName = new Map();
  });
