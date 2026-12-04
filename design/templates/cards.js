/* Template card: content, open/close animation, start action.
   Style switches on <body data-card="modal" | "sheet" | "bottom">. */

const TEMPLATES = {
  site: {
    name: "Сайт с формой заявки",
    kind: "site",
    lead: "Лендинг с разделами и приёмом заявок. Соберу страницы, подключу форму и покажу в браузере.",
    questions: [
      ["Для кого сайт и чем вы занимаетесь?", "Для кого сайт"],
      ["Какие разделы нужны?", "Разделы"],
      ["Куда присылать заявки?", "Куда заявки"],
    ],
  },
  shop: {
    name: "Интернет-магазин",
    kind: "shop",
    lead: "Каталог с товарами, корзиной и оформлением заказа. Оплату и доставку добавим следом.",
    questions: [
      ["Что продаём и сколько товаров?", "Что продаём"],
      ["Как принимаем оплату?", "Оплата"],
      ["Как доставляете заказы?", "Доставка"],
      ["Нужна ли корзина?", "Корзина"],
    ],
  },
  bot: {
    name: "Телеграм-бот",
    kind: "bot",
    lead: "Отвечает на сообщения и ведёт по шагам: заявки, запись, напоминания.",
    questions: [
      ["Что должен делать бот?", "Задачи бота"],
      ["Кто будет ему писать?", "Кто пишет"],
      ["Что отвечать на частые вопросы?", "Частые вопросы"],
    ],
  },
  game: {
    name: "Игра «Змейка»",
    kind: "game",
    lead: "Простая игра в браузере: стрелки, счёт и рекорд. Собираю за пару минут.",
    questions: [
      ["Какое управление — клавиши или свайпы?", "Управление"],
      ["Светлое оформление или тёмное?", "Оформление"],
    ],
  },
  board: {
    name: "Таблица учёта",
    kind: "board",
    lead: "Таблица с подсчётами: расходы, склад или список дел. Данные вносятся прямо на странице.",
    questions: [
      ["Что считаем?", "Что считаем"],
      ["Какие столбцы нужны?", "Столбцы"],
      ["Нужны ли итоги и фильтры?", "Итоги"],
    ],
  },
};

const overlay = document.getElementById("overlay");
const card = document.getElementById("card");
const style = document.body.dataset.card || "modal";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

let current = null;
let flip = null;

const plural = (n) => `${n} ${n >= 5 || n === 0 ? "вопросов" : "вопроса"}`;

function fill(template) {
  document.getElementById("c-name").textContent = template.name;
  document.getElementById("c-lead").textContent = template.lead;
  document.getElementById("c-count").textContent = plural(template.questions.length);

  const preview = document.getElementById("c-preview");
  preview.dataset.kind = template.kind;

  const list = document.getElementById("c-questions");
  list.replaceChildren(
    ...template.questions.map((question, index) => {
      const [full, short] = Array.isArray(question) ? question : [question, question];
      const li = document.createElement("li");
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = String(index + 1).padStart(2, "0");
      const label = document.createElement("span");
      label.className = "full";
      label.textContent = full;
      const chip = document.createElement("span");
      chip.className = "chip-text";
      chip.textContent = short;
      li.append(num, label, chip);
      return li;
    }),
  );

  if (window.paintThumbs) window.paintThumbs();
}

function startTransform(origin) {
  if (style === "bottom") return { transform: "translateY(calc(100% + 40px))" };
  if (style === "sheet") return { transform: "translateY(16px) scale(0.985)", opacity: "0", filter: "blur(5px)" };
  if (origin) {
    const target = card.getBoundingClientRect();
    const thumb = (origin.querySelector(".thumb") || origin).getBoundingClientRect();
    if (target.width && thumb.width) {
      const scale = Math.max(thumb.width / target.width, 0.25);
      const dx = thumb.left + thumb.width / 2 - (target.left + target.width / 2);
      const dy = thumb.top + thumb.height / 2 - (target.top + target.height / 2);
      return { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: "0", filter: "blur(2px)" };
    }
  }
  return { transform: "translateY(12px) scale(0.97)", opacity: "0" };
}

function restore(state) {
  card.style.transition = "none";
  card.style.transform = state.transform || "";
  card.style.opacity = state.opacity ?? "";
  card.style.filter = state.filter ?? "";
  card.getBoundingClientRect();
  card.style.transition = "";
}

function openCard(id, origin) {
  const template = TEMPLATES[id];
  if (!template) return;
  current = id;
  fill(template);

  overlay.hidden = false;
  overlay.classList.remove("is-open");

  const from = startTransform(origin);
  flip = from;
  if (reduced) {
    card.style.transform = "";
    card.style.opacity = "";
    card.style.filter = "";
  } else {
    restore(from);
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      overlay.classList.add("is-open");
      card.style.transform = "";
      card.style.opacity = "";
      card.style.filter = "";
    });
  });
}

function closeCard() {
  if (!current) return;
  current = null;
  overlay.classList.remove("is-open");
  if (!reduced && flip) restore(flip);
  const done = () => {
    overlay.hidden = true;
    card.style.transform = "";
    card.style.opacity = "";
    card.style.filter = "";
  };
  if (reduced) done();
  else setTimeout(done, 320);
}

function toast(text) {
  let node = document.querySelector(".toast");
  if (!node) {
    node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg><span></span>';
    document.body.append(node);
  }
  node.lastElementChild.textContent = text;
  node.classList.add("is-open");
  clearTimeout(node.timer);
  node.timer = setTimeout(() => node.classList.remove("is-open"), 3400);
}

function wire() {
  for (const node of document.querySelectorAll("[data-template]")) {
    node.addEventListener("click", (event) => {
      event.preventDefault();
      openCard(node.dataset.template, node);
    });
  }

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closeCard();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeCard();
  });

  document.querySelectorAll("[data-close]").forEach((node) => node.addEventListener("click", closeCard));

  const start = document.querySelector("[data-start]");
  start.addEventListener("click", () => {
    if (start.disabled) return;
    const name = TEMPLATES[current]?.name || "Проект";
    const back = start.textContent;
    start.disabled = true;
    start.replaceChildren(Object.assign(document.createElement("span"), { className: "spinner" }), document.createTextNode("Создаю"));
    setTimeout(() => {
      start.replaceChildren(document.createTextNode(back));
      start.disabled = false;
      closeCard();
      toast(`Проект «${name}» создан. Отвечаю на вопросы — они появятся в чате.`);
    }, 1400);
  });
}

wire();

/* Open the first template so the composition is visible on load. */
if (document.body.dataset.autoopen !== "0") {
  setTimeout(() => {
    const first = document.querySelector('[data-template="site"]');
    openCard("site", first);
  }, 420);
}
