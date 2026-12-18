(() => {
  'use strict';

  // ===== Константы и настройки по умолчанию =====
  const STORAGE_KEY = 'duet-chat:v1';
  const DEFAULT_BRIDGE_PORT = 8787;
  const LOCAL_BRIDGE = `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
  const AGENT_KEYS = ['a', 'b'];
  const MODES = ['parallel', 'sequential'];
  const KEY_REQUIRED = new Set(['openai', 'openrouter', 'groq', 'deepseek', 'mistral']);
  let hadSavedSettings = false;
  let legacySavedSettings = false;

  const MAX_FILES_PER_MESSAGE = 6;
  const MAX_FILE_SIZE = 10 * 1024 * 1024;
  const TOTAL_ATTACHMENT_LIMIT = 20 * 1024 * 1024;
  const MAX_TEXT_ATTACHMENT_CHARS = 30000;
  const MAX_TEXT_ATTACHMENT_TOTAL = 60000;

  const BROWSER_LANG = ((typeof navigator !== 'undefined' && (navigator.language || navigator.userLanguage)) || 'ru')
    .toLowerCase();
  const DEFAULT_LANG = BROWSER_LANG.startsWith('ru') ? 'ru' : 'en';

  function currentLang() {
    return state && state.settings && state.settings.lang === 'en' ? 'en' : 'ru';
  }

  function L(ru, en) {
    return currentLang() === 'en' ? en : ru;
  }

  const OC_AGENT_INFO = {
    build: {
      ru: {
        role: 'сборщик',
        description:
          'Основной рабочий агент OpenCode: читает и изменяет файлы, запускает команды в рамках настроенных прав.'
      },
      en: {
        role: 'builder',
        description: 'Core OpenCode coding agent: reads and edits files and runs commands within the configured permissions.'
      }
    },
    plan: {
      ru: {
        role: 'планировщик',
        description:
          'Изучает контекст и предлагает план, не изменяя файлы. Отлично подходит для дискуссий и анализа.'
      },
      en: {
        role: 'planner',
        description: 'Studies the context and proposes a plan without modifying files. Great for discussions and analysis.'
      }
    },
    explore: {
      ru: {
        role: 'исследователь',
        description: 'Быстро ищет по файлам и коду, ничего не меняет и отвечает фактами.'
      },
      en: {
        role: 'explorer',
        description: 'Fast search across files and code; makes no changes and answers with facts.'
      }
    },
    general: {
      ru: {
        role: 'универсал',
        description: 'Многошаговый агент для сложных задач и исследований; умеет пользоваться инструментами.'
      },
      en: {
        role: 'generalist',
        description: 'Multi-step agent for complex research and tasks; knows how to use tools.'
      }
    }
  };

  const AGENT_DEFAULT_NAMES = {
    ru: { a: 'Аналитик', b: 'Критик' },
    en: { a: 'Analyst', b: 'Critic' }
  };

  const AGENT_DEFAULT_PROMPTS = {
    ru: {
      a: 'Ты — аналитик: раскладываешь идеи на структуру, аргументы и критерии. Говоришь по делу, дружелюбно и конкретно.',
      b: 'Ты — критик: ищешь слабые места, риски и скрытые допущения. Споришь аргументированно, без грубости, и предлагаешь, как улучшить идею.'
    },
    en: {
      a: 'You are an analyst: you break ideas down into structure, arguments and criteria. You speak to the point, in a friendly and concrete way.',
      b: 'You are a critic: you look for weak spots, risks and hidden assumptions. You argue with evidence, without being rude, and suggest how to improve the idea.'
    }
  };

  const ICON_BASE =
    'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const SVG_ICONS = {
    play: `<svg ${ICON_BASE} width="16" height="16" fill="currentColor" stroke="none"><polygon points="7 4 20 12 7 20 7 4"/></svg>`,
    pause: `<svg ${ICON_BASE} width="16" height="16" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/></svg>`,
    stop: `<svg ${ICON_BASE} width="16" height="16" fill="currentColor" stroke="none"><rect x="6" y="6" width="12" height="12" rx="2.2"/></svg>`,
    refresh: `<svg ${ICON_BASE} width="16" height="16"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>`,
    sun: `<svg ${ICON_BASE} width="18" height="18"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
    moon: `<svg ${ICON_BASE} width="18" height="18"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>`,
    eye: `<svg ${ICON_BASE} width="15" height="15"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    eyeOff: `<svg ${ICON_BASE} width="15" height="15"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
    file: `<svg ${ICON_BASE} width="15" height="15"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2Z"/><polyline points="14 2 14 8 20 8"/></svg>`,
    close: `<svg ${ICON_BASE} width="13" height="13"><path d="M18 6 6 18M6 6l12 12"/></svg>`
  };

  function iconSvg(name) {
    return SVG_ICONS[name] || '';
  }

  const DEFAULT_TOPIC_RU =
    'Стоит ли небольшим командам переходить на четырёхдневную рабочую неделю? Взвесьте плюсы и риски.';
  const DEFAULT_TOPIC_EN =
    'Should small teams move to a four-day work week? Weigh the pros and cons.';
  const DEFAULT_TOPIC = DEFAULT_LANG === 'en' ? DEFAULT_TOPIC_EN : DEFAULT_TOPIC_RU;

  const PRESETS = {
    demo: { baseUrl: '', model: 'demo' },
    opencode: { baseUrl: '', model: '' },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
    groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
    deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    mistral: { baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
    ollama: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
    custom: { baseUrl: '', model: '' }
  };

  const DEFAULT_AGENTS = {
    a: {
      name: AGENT_DEFAULT_NAMES[DEFAULT_LANG].a,
      provider: 'demo',
      baseUrl: '',
      model: 'demo',
      apiKey: '',
      temperature: 0.8,
      systemPrompt: AGENT_DEFAULT_PROMPTS[DEFAULT_LANG].a,
      ocAgent: 'plan',
      ocModel: '',
      ocModelProvider: '',
      ocDirectory: ''
    },
    b: {
      name: AGENT_DEFAULT_NAMES[DEFAULT_LANG].b,
      provider: 'demo',
      baseUrl: '',
      model: 'demo',
      apiKey: '',
      temperature: 0.9,
      systemPrompt: AGENT_DEFAULT_PROMPTS[DEFAULT_LANG].b,
      ocAgent: 'general',
      ocModel: '',
      ocModelProvider: '',
      ocDirectory: ''
    }
  };

  // Шаблоны для демо-режима (работает без сети и ключей)
  const DEMO_OPENING_A = [
    'Начну с темы «{topic}». Если разложить её на составляющие, важны три вещи: выгода для людей, цена внедрения и критерии успеха. Мой тезис: потенциал здесь реальный, но только при пилоте и честных метриках. {other}, с чего предлагаешь начать проверку?',
    'Тема «{topic}» интересна тем, что у неё есть быстрый и долгий эффект, и их легко перепутать. Предлагаю сначала договориться, что считаем результатом, а уже потом спорить о способах. {other}, какие критерии успеха ты бы поставил на первое место?',
    'По теме «{topic}» у меня конструктивная позиция: идея заслуживает пилота, но не слепого внедрения. Ключевой вопрос — где проходит граница между разумным экспериментом и лишней нагрузкой. {other}, что для тебя здесь главный риск?'
  ];

  const DEMO_OPENING_B = [
    'Посмотрю на тему «{topic}» скептически. На бумаге всё выглядит стройно, а на практике всё решают детали внедрения и человеческие привычки. Главный вопрос к {other}: чем мы измеряем эффект и что заранее считаем провалом?',
    'Тема «{topic}» звучит красиво, но я бы сначала спросил: какую проблему мы на самом деле решаем и не появится ли новых? Оптимизм полезен, однако без плана Б любой пилот превращается в лозунг. {other}, где твоя точка невозврата?',
    'Начну с возражения по теме «{topic}»: универсальных решений не бывает, а цена ошибки обычно ложится на самых загруженных. Я за эксперимент, но только с ограниченным масштабом и понятными метриками. {other}, что ты предлагаешь измерять в первую очередь?'
  ];

  const DEMO_REPLY_A = [
    'Опираюсь на мысль, которую высказал {other}, про «{quote}». С направлением согласен, но предлагаю разделить эффект на быстрый и долгий: первый проверяется за месяц, второй — за квартал. Иначе легко оптимизировать не то, что важно.',
    'Мне близко то, что заметил {other}: «{quote}». Добавлю к этому практический шаг: зафиксировать метрику, точку старта и правило остановки пилота. Тогда спор о вкусах превращается в проверяемый эксперимент.',
    '{other} верно поднимает вопрос: «{quote}». Я бы ответил так: начнём с малого сегмента, где эффект заметнее всего, и сравним результат с контрольной группой. Это дешевле, чем внедрять решение сразу для всех.',
    'Согласен с акцентом, который делает {other}: «{quote}». Но хочу усилить его цифрами: без базового замера до старта мы не отличим реальный прогресс от эффекта новизны. Предлагаю договориться о трёх метриках и смотреть на них раз в две недели.'
  ];

  const DEMO_REPLY_B = [
    '{other} замечает: «{quote}». Но здесь не хватает главного — цены ошибки. Предлагаю сразу назвать бюджет пилота, срок и условие выхода. Если через месяц метрики не растут, мы честно сворачиваем эксперимент без поиска виноватых.',
    '{other} предлагает разумное направление, но я бы проверил его на прочность. Мысль про «{quote}» звучит убедительно ровно до момента масштабирования: там появляются издержки, которых пилот не показывает. Что будем делать с ними?',
    'С тезисом, который озвучил {other}, про «{quote}» спорить не буду, но замечу риск подмены цели: легко улучшить удобную метрику и не заметить, что основная задача просела. Нужен набор из ведущей и сдерживающих метрик, иначе картина будет однобокой.',
    '{other} говорит: «{quote}». Звучит логично, однако я бы добавил проверку на худший сценарий. Что если ключевой участник выпадет или нагрузка вырастет вдвое? Устойчивость решения важнее его средней эффективности.'
  ];

  const DEMO_HUMAN_A = [
    'Принято, модератор: «{quote}». Отвечу по существу — это помогает сузить спор. Предлагаю зафиксировать этот пункт как отдельный критерий и проверить его на следующем шаге. {other}, как ты на это смотришь?',
    'Хороший акцент, модератор: «{quote}». С моей стороны ответ такой: да, этот фактор меняет приоритеты, но не отменяет пилот. Важно только заранее договориться, какой результат мы примем как достаточный.'
  ];

  const DEMO_HUMAN_B = [
    'Отвечаю на реплику модератора: «{quote}». Это как раз тот случай, где оптимизм нужно проверить расчётом. Предлагаю назвать конкретный срок и ресурс, который мы готовы потратить, и не выходить за них.',
    'Модератор справедливо замечает: «{quote}». Добавлю, что именно на таких ограничениях чаще всего и ломаются красивые планы. Поэтому мой ответ — да, двигаемся, но маленькими шагами и с правом остановиться.'
  ];

  // English demo-mode templates
  const DEMO_EN = {
    openingA: [
      'Let us start with the topic “{topic}”. Three things matter here: value for people, the cost of implementation and clear success criteria. My thesis: the potential is real, but only with a pilot and honest metrics. {other}, where would you start testing?',
      'The topic “{topic}” is interesting because it has both a quick and a long-term effect, and the two are easy to confuse. I suggest agreeing on the outcome first and arguing about methods later. {other}, which success criteria would you put first?',
      'On “{topic}” my position is constructive: the idea deserves a pilot, not blind rollout. The key question is where a reasonable experiment ends and unnecessary workload begins. {other}, what is the main risk for you here?'
    ],
    openingB: [
      'Let me look at “{topic}” with a skeptic’s eye. On paper everything looks neat, but in practice implementation details and human habits decide the outcome. My main question to {other}: how do we measure the effect and what counts as failure in advance?',
      '“{topic}” sounds nice, but I would first ask: what problem are we actually solving, and could new ones appear? Optimism helps, yet without a plan B any pilot turns into a slogan. {other}, where is your point of no return?',
      'Let me start with an objection on “{topic}”: there are no universal solutions, and the cost of mistakes usually lands on the busiest people. I support an experiment, but only with a limited scope and clear metrics. {other}, what would you measure first?'
    ],
    replyA: [
      'Building on {other}’s point about “{quote}”, I agree with the direction, but suggest splitting the effect into quick and long-term: the first is tested within a month, the second within a quarter. Otherwise we may optimise the wrong thing.',
      'I like what {other} noticed about “{quote}”. Let me add a practical step: fix the metric, the baseline and a stop rule for the pilot. Then a debate about taste becomes a testable experiment.',
      '{other} rightly raises the question: “{quote}”. I would answer by starting with a small segment where the effect is most visible and comparing it with a control group. That is cheaper than rolling the change out to everyone at once.',
      'I agree with the emphasis {other} puts on “{quote}”, but let us back it with numbers: without a baseline we cannot tell real progress from novelty. I suggest agreeing on three metrics and reviewing them every two weeks.'
    ],
    replyB: [
      '{other} notes: “{quote}”. But the main thing is missing — the cost of a mistake. I suggest naming the pilot budget, the deadline and the exit condition right away. If the metrics do not grow in a month, we shut the experiment down honestly, without looking for someone to blame.',
      '{other} suggests a sensible direction, but I would stress-test it. The idea about “{quote}” sounds convincing until scaling starts: costs appear that a pilot never shows. What will we do about them?',
      'I will not argue with the thesis {other} voiced about “{quote}”, but I will point out the risk of goal substitution: it is easy to improve a convenient metric and miss that the main task got worse. We need a leading metric plus guardrail metrics, otherwise the picture will be one-sided.',
      '{other} says: “{quote}”. It sounds logical, yet I would add a worst-case check. What if a key participant drops out or the workload doubles? A resilient solution matters more than average efficiency.'
    ],
    humanA: [
      'Understood, moderator: “{quote}”. Let me answer to the point — this helps narrow the debate. I suggest treating this as a separate criterion and checking it at the next step. {other}, how do you see it?',
      'A good point, moderator: “{quote}”. My answer: yes, this factor changes priorities, but it does not cancel the pilot. We just need to agree in advance what result we consider sufficient.'
    ],
    humanB: [
      'Replying to the moderator: “{quote}”. This is exactly the case where optimism needs a reality check. Let us name a concrete deadline and the resources we are willing to spend, and stay within them.',
      'The moderator rightly notes: “{quote}”. I would add that beautiful plans most often break on exactly such constraints. So my answer is yes, let us move — but in small steps and with the right to stop.'
    ],
    extrasA: [
      'If reduced to one step: a short two-week pilot first, then a decision on scaling.',
      'My bottom line: the experiment is justified, but only with metrics agreed in advance.',
      'Practical takeaway: record the baseline, run the pilot and compare the result with a control group.'
    ],
    extrasB: [
      'Bottom line: I support a pilot, but facts keep the right of veto.',
      'Summary: test on a small scale first, argue about the big picture later.',
      'My condition for support: a clear exit point and honest numbers before the start.'
    ]
  };

  function demoTexts() {
    if (currentLang() === 'en') {
      return {
        openingA: DEMO_EN.openingA,
        openingB: DEMO_EN.openingB,
        replyA: DEMO_EN.replyA,
        replyB: DEMO_EN.replyB,
        humanA: DEMO_EN.humanA,
        humanB: DEMO_EN.humanB,
        extrasA: DEMO_EN.extrasA,
        extrasB: DEMO_EN.extrasB
      };
    }
    return {
      openingA: DEMO_OPENING_A,
      openingB: DEMO_OPENING_B,
      replyA: DEMO_REPLY_A,
      replyB: DEMO_REPLY_B,
      humanA: DEMO_HUMAN_A,
      humanB: DEMO_HUMAN_B,
      extrasA: [
        'Если свести к одному шагу: сначала короткий пилот на две недели, потом решение о масштабе.',
        'Итог по моей позиции: эксперимент оправдан, но только с заранее согласованными метриками.',
        'Практический вывод: фиксируем базу, запускаем пилот и сверяем результат с контрольной группой.'
      ],
      extrasB: [
        'Итог: я за пилот, но с правом вето у фактов.',
        'Резюме: сначала проверяем на малом, потом спорим о большом.',
        'Условие моей поддержки: понятная точка выхода и честные цифры до старта.'
      ]
    };
  }

  // ===== Вспомогательные функции =====
  const $ = (selector, root = document) => root.querySelector(selector);

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createDefaultSettings() {
    return {
      agents: {
        a: { ...DEFAULT_AGENTS.a },
        b: { ...DEFAULT_AGENTS.b }
      },
      topic: DEFAULT_TOPIC,
      rounds: 3,
      delay: 1,
      mode: 'parallel',
      theme: '',
      lang: DEFAULT_LANG
    };
  }

  function loadSettings() {
    const base = createDefaultSettings();
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (_) {
      saved = null;
    }
    hadSavedSettings = Boolean(saved && typeof saved === 'object');
    if (!hadSavedSettings) return base;
    legacySavedSettings = !(
      saved.agents &&
      saved.agents.b &&
      Object.prototype.hasOwnProperty.call(saved.agents.b, 'ocModel')
    );

    if (saved.agents && typeof saved.agents === 'object') {
      for (const key of AGENT_KEYS) {
        const source = saved.agents[key];
        if (!source || typeof source !== 'object') continue;
        const agent = base.agents[key];
        if (typeof source.name === 'string') agent.name = source.name.trim() || agent.name;
        if (typeof source.provider === 'string' && PRESETS[source.provider]) agent.provider = source.provider;
        if (typeof source.baseUrl === 'string') agent.baseUrl = source.baseUrl;
        if (typeof source.model === 'string') agent.model = source.model;
        if (typeof source.apiKey === 'string') agent.apiKey = source.apiKey;
        if (typeof source.systemPrompt === 'string') agent.systemPrompt = source.systemPrompt;
        if (typeof source.temperature === 'number' && Number.isFinite(source.temperature)) {
          agent.temperature = clamp(Math.round(source.temperature * 10) / 10, 0, 1.5);
        }
        if (typeof source.ocAgent === 'string' && source.ocAgent.trim()) agent.ocAgent = source.ocAgent.trim();
        if (typeof source.ocModel === 'string') agent.ocModel = source.ocModel.trim();
        if (typeof source.ocModelProvider === 'string') agent.ocModelProvider = source.ocModelProvider.trim();
        if (typeof source.ocDirectory === 'string') agent.ocDirectory = source.ocDirectory;
        if (agent.provider === 'demo') {
          agent.model = 'demo';
          agent.baseUrl = '';
        } else if (agent.provider === 'opencode') {
          agent.model = '';
          agent.baseUrl = '';
        }
      }
    }

    if (typeof saved.topic === 'string') base.topic = saved.topic;
    if (typeof saved.rounds === 'number' && Number.isFinite(saved.rounds)) {
      base.rounds = clamp(Math.round(saved.rounds), 1, 30);
    }
    if (typeof saved.delay === 'number' && Number.isFinite(saved.delay)) {
      base.delay = clamp(saved.delay, 0, 30);
    }
    if (MODES.includes(saved.mode)) base.mode = saved.mode;
    if (saved.theme === 'dark' || saved.theme === 'light') base.theme = saved.theme;
    if (saved.lang === 'en' || saved.lang === 'ru') base.lang = saved.lang;
    return base;
  }

  // ===== DOM-ссылки =====
  const el = {
    sidebar: $('#sidebar'),
    sidebarBackdrop: $('#sidebarBackdrop'),
    sidebarClose: $('#sidebarClose'),
    settingsToggle: $('#settingsToggle'),
    themeToggle: $('#themeToggle'),
    langToggle: $('#langToggle'),
    statusPill: $('#statusPill'),
    statusText: $('#statusText'),
    topic: $('#topic'),
    rounds: $('#rounds'),
    delay: $('#delay'),
    modeGroup: $('#modeGroup'),
    modeButtons: Array.from(document.querySelectorAll('#modeGroup .seg-btn')),
    startBtn: $('#startBtn'),
    pauseBtn: $('#pauseBtn'),
    stopBtn: $('#stopBtn'),
    exportBtn: $('#exportBtn'),
    clearBtn: $('#clearBtn'),
    feed: $('#feed'),
    emptyState: $('#emptyState'),
    messageForm: $('#messageForm'),
    humanInput: $('#humanMessage'),
    sendBtn: $('#sendBtn'),
    toast: $('#toast'),
    ocStatus: $('#ocStatus'),
    ocStatusTitle: $('#ocStatusTitle'),
    ocStatusDetail: $('#ocStatusDetail'),
    ocRetry: $('#ocRetry'),
    helpBtn: $('#helpBtn'),
    helpModal: $('#helpModal'),
    helpClose: $('#helpClose'),
    chatArea: $('#chatArea'),
    dropOverlay: $('#dropOverlay'),
    topicAttachBtn: $('#topicAttachBtn'),
    topicFileInput: $('#topicFileInput'),
    topicFiles: $('#topicFiles'),
    attachBtn: $('#attachBtn'),
    humanFileInput: $('#humanFileInput'),
    humanFiles: $('#humanFiles')
  };

  const cards = {
    a: $('.agent-card[data-agent="a"]'),
    b: $('.agent-card[data-agent="b"]')
  };

  // ===== Состояние =====
  const state = {
    settings: loadSettings(),
    messages: [],
    msgSeq: 0,
    status: 'idle', // idle | running | paused | done | stopped | error
    round: 0,
    totalRounds: 0,
    remainingRounds: 0,
    pauseRequested: false,
    stopRequested: false,
    fatalError: null,
    betweenRounds: false,
    loopActive: false,
    typing: { a: false, b: false },
    controllers: new Set(),
    savedProviders: {},
    opencode: {
      available: false,
      checked: false,
      version: '',
      agents: [],
      models: [],
      defaultModel: null,
      defaultDirectory: '',
      error: ''
    },
    ocSessions: { a: null, b: null },
    ocActive: new Set(),
    openCodeAutoPreferred: false
  };

  let feedPinned = true;
  let saveTimer = null;
  let toastTimer = null;
  let bridgeBase = null;
  let topicQueue = [];
  let humanQueue = [];
  let attachmentSeq = 0;
  let dragDepth = 0;

  // ===== Тема и сохранение =====
  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    state.settings.theme = next;
    const label =
      next === 'dark'
        ? L('Включить светлую тему', 'Switch to light theme')
        : L('Включить тёмную тему', 'Switch to dark theme');
    el.themeToggle.innerHTML = iconSvg(next === 'dark' ? 'sun' : 'moon');
    el.themeToggle.title = label;
    el.themeToggle.setAttribute('aria-label', label);
  }

  function applyLanguage(lang, options = {}) {
    const next = lang === 'en' ? 'en' : 'ru';
    const en = next === 'en';
    state.settings.lang = next;
    document.documentElement.lang = next;

    document.querySelectorAll('[data-en]').forEach((node) => {
      if (node.dataset.ruText === undefined) node.dataset.ruText = node.textContent;
      node.textContent = en ? node.dataset.en : node.dataset.ruText;
    });
    document.querySelectorAll('[data-en-placeholder]').forEach((node) => {
      if (node.dataset.ruPlaceholder === undefined) {
        node.dataset.ruPlaceholder = node.getAttribute('placeholder') || '';
      }
      node.setAttribute('placeholder', en ? node.dataset.enPlaceholder : node.dataset.ruPlaceholder);
    });
    document.querySelectorAll('[data-en-title]').forEach((node) => {
      if (node.dataset.ruTitle === undefined) node.dataset.ruTitle = node.getAttribute('title') || '';
      node.setAttribute('title', en ? node.dataset.enTitle : node.dataset.ruTitle);
    });
    document.querySelectorAll('[data-en-aria]').forEach((node) => {
      if (node.dataset.ruAria === undefined) node.dataset.ruAria = node.getAttribute('aria-label') || '';
      node.setAttribute('aria-label', en ? node.dataset.enAria : node.dataset.ruAria);
    });
    document.querySelectorAll('[data-lang-block]').forEach((node) => {
      node.hidden = node.dataset.langBlock !== next;
    });
    document.querySelectorAll('.chip[data-topic-ru]').forEach((chip) => {
      chip.dataset.topic = en ? chip.dataset.topicEn || chip.dataset.topicRu : chip.dataset.topicRu;
    });

    if (el.topic) {
      const currentTopic = el.topic.value;
      if (currentTopic === DEFAULT_TOPIC_RU || currentTopic === DEFAULT_TOPIC_EN) {
        const localizedTopic = en ? DEFAULT_TOPIC_EN : DEFAULT_TOPIC_RU;
        el.topic.value = localizedTopic;
        state.settings.topic = localizedTopic;
      }
      autoGrow(el.topic, 220);
    }

    for (const key of AGENT_KEYS) {
      const agent = state.settings.agents[key];
      const card = cards[key];
      if (!card) continue;
      const nameInput = card.querySelector('[data-field="name"]');
      const promptInput = card.querySelector('[data-field="systemPrompt"]');
      const names = [AGENT_DEFAULT_NAMES.ru[key], AGENT_DEFAULT_NAMES.en[key]];
      if (nameInput && names.includes(nameInput.value.trim())) {
        const nextName = AGENT_DEFAULT_NAMES[next][key];
        nameInput.value = nextName;
        agent.name = nextName;
      }
      const prompts = [AGENT_DEFAULT_PROMPTS.ru[key], AGENT_DEFAULT_PROMPTS.en[key]];
      if (promptInput && prompts.includes(promptInput.value.trim())) {
        const nextPrompt = AGENT_DEFAULT_PROMPTS[next][key];
        promptInput.value = nextPrompt;
        agent.systemPrompt = nextPrompt;
      }
      updateAgentVisual(key);
    }

    if (el.langToggle) {
      el.langToggle.textContent = en ? 'RU' : 'EN';
      const langLabel = en ? 'Switch to Russian' : 'Switch to English';
      el.langToggle.title = langLabel;
      el.langToggle.setAttribute('aria-label', langLabel);
    }

    document.title = L('Дуэт — чат двух ИИ-агентов', 'Duet — two AI agents chat');
    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) {
      metaDescription.setAttribute(
        'content',
        L(
          'Веб-чат, в котором два ИИ-агента одновременно обсуждают тему друг с другом под управлением модератора.',
          'A web chat where two AI agents discuss a topic together under a human moderator.'
        )
      );
    }

    applyTheme(state.settings.theme || document.documentElement.dataset.theme || 'dark');

    if (!options.beforeInit) {
      populateOcSelects();
      AGENT_KEYS.forEach((key) => {
        syncProviderUI(key);
        updateOcDescription(key);
      });
      setOcStatus(el.ocStatus.dataset.state || 'checking');
      updateUI();
      updateStatus();
      renderAttachmentTray('topic');
      renderAttachmentTray('human');
    }
    if (!options.skipSave) saveSettings();
  }

  function saveSettings() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
      } catch (_) {
        /* localStorage может быть недоступен */
      }
    }, 200);
  }

  // ===== Вложения =====
  const TEXT_EXTENSIONS = new Set([
    'txt', 'md', 'markdown', 'json', 'jsonc', 'csv', 'tsv', 'log', 'xml', 'yaml', 'yml', 'toml', 'ini',
    'cfg', 'conf', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'rb', 'php', 'java', 'kt', 'kts', 'c', 'h',
    'cpp', 'hpp', 'cs', 'go', 'rs', 'swift', 'html', 'htm', 'css', 'scss', 'less', 'vue', 'svelte', 'sql',
    'sh', 'bash', 'ps1', 'bat', 'cmd', 'env', 'gitignore', 'dockerfile'
  ]);
  const MIME_BY_EXT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown',
    json: 'application/json', csv: 'text/csv', html: 'text/html', css: 'text/css',
    js: 'text/javascript', ts: 'text/plain', py: 'text/plain', zip: 'application/zip',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  };

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} ${L('Б', 'B')}`;
    if (value < 1024 * 1024) {
      return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} ${L('КБ', 'KB')}`;
    }
    return `${(value / (1024 * 1024)).toFixed(1)} ${L('МБ', 'MB')}`;
  }

  function isTextLikeFile(file) {
    const type = (file.type || '').toLowerCase();
    if (type.startsWith('text/')) return true;
    if (/(json|xml|javascript|x-sh|x-python|yaml|toml|csv|sql)/.test(type)) return true;
    const name = (file.name || '').toLowerCase();
    const ext = name.includes('.') ? name.split('.').pop() : name;
    return TEXT_EXTENSIONS.has(ext);
  }

  function readFileAsAttachment(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const ext = ((file.name || '').split('.').pop() || '').toLowerCase();
      const mime = file.type || MIME_BY_EXT[ext] || 'application/octet-stream';
      reader.onerror = () =>
        reject(new Error(L(`Не удалось прочитать файл «${file.name}»`, `Could not read file “${file.name}”`)));
      reader.onload = async () => {
        let textContent = '';
        if (isTextLikeFile(file)) {
          try {
            let text = await file.text();
            if (text.length > MAX_TEXT_ATTACHMENT_CHARS) {
              text = `${text.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n… ${L(
                `[файл обрезан: показаны первые ${MAX_TEXT_ATTACHMENT_CHARS} символов]`,
                `[file truncated: showing the first ${MAX_TEXT_ATTACHMENT_CHARS} characters]`
              )}`;
            }
            textContent = text;
          } catch (_) {
            textContent = '';
          }
        }
        resolve({
          id: `att_${++attachmentSeq}`,
          name: file.name || L('файл', 'file'),
          mime,
          size: file.size || 0,
          dataUrl: String(reader.result || ''),
          textContent
        });
      };
      reader.readAsDataURL(file);
    });
  }

  function renderAttachmentTray(target) {
    const queue = target === 'topic' ? topicQueue : humanQueue;
    const container = target === 'topic' ? el.topicFiles : el.humanFiles;
    if (!container) return;
    container.innerHTML = '';
    container.hidden = queue.length === 0;
    for (const att of queue) {
      const chip = h('div', 'file-chip');
      if (att.mime && att.mime.startsWith('image/') && att.dataUrl) {
        const img = document.createElement('img');
        img.className = 'file-thumb';
        img.src = att.dataUrl;
        img.alt = '';
        chip.appendChild(img);
      } else {
        const ico = h('span', 'file-ico');
        ico.innerHTML = iconSvg('file');
        chip.appendChild(ico);
      }
      const meta = h('div', 'file-meta');
      const name = h('strong', 'file-name', att.name);
      name.title = att.name;
      meta.append(name, h('span', 'file-info', formatBytes(att.size)));
      chip.appendChild(meta);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'file-remove';
      remove.dataset.id = att.id;
      remove.title = L('Убрать файл', 'Remove file');
      remove.setAttribute('aria-label', L(`Убрать файл ${att.name}`, `Remove file ${att.name}`));
      remove.innerHTML = iconSvg('close');
      chip.appendChild(remove);
      container.appendChild(chip);
    }
  }

  async function addFilesToQueue(target, files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    if (state.status === 'running') {
      showToast(
        L(
          'Дождитесь ответа агентов или нажмите «Стоп», чтобы прикрепить файлы.',
          'Wait for the agents to finish or press “Stop” before attaching files.'
        ),
        'error'
      );
      return;
    }
    const queue = target === 'topic' ? topicQueue : humanQueue;
    let changed = false;
    for (const file of list) {
      if (queue.length >= MAX_FILES_PER_MESSAGE) {
        showToast(
          L(
            `Можно прикрепить не больше ${MAX_FILES_PER_MESSAGE} файлов к одному сообщению.`,
            `You can attach at most ${MAX_FILES_PER_MESSAGE} files to one message.`
          ),
          'error'
        );
        break;
      }
      if ((file.size || 0) > MAX_FILE_SIZE) {
        showToast(
          L(`Файл «${file.name}» больше 10 МБ и не добавлен.`, `File “${file.name}” is larger than 10 MB and was not added.`),
          'error'
        );
        continue;
      }
      const total = queue.reduce((sum, item) => sum + item.size, 0) + (file.size || 0);
      if (total > TOTAL_ATTACHMENT_LIMIT) {
        showToast(
          L(
            'Суммарный размер вложений не должен превышать 20 МБ.',
            'The total size of attachments must not exceed 20 MB.'
          ),
          'error'
        );
        break;
      }
      try {
        const attachment = await readFileAsAttachment(file);
        queue.push(attachment);
        changed = true;
      } catch (error) {
        showToast(friendlyError(error), 'error');
      }
    }
    if (changed) renderAttachmentTray(target);
  }

  function removeAttachment(target, id) {
    if (target === 'topic') topicQueue = topicQueue.filter((att) => att.id !== id);
    else humanQueue = humanQueue.filter((att) => att.id !== id);
    renderAttachmentTray(target);
  }

  function hasDraggedFiles(event) {
    const dt = event.dataTransfer;
    if (!dt || !dt.types) return false;
    return Array.from(dt.types).includes('Files');
  }

  // ===== Окно инструкции =====
  function openHelp() {
    el.helpModal.hidden = false;
    el.helpClose.focus();
  }

  function closeHelp() {
    el.helpModal.hidden = true;
  }

  function isHelpOpen() {
    return Boolean(el.helpModal && !el.helpModal.hidden);
  }

  // ===== Локальный мост OpenCode =====
  function bridgeCandidates() {
    const candidates = [];
    if (bridgeBase) candidates.push(bridgeBase);
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      if (!candidates.includes(location.origin)) candidates.push(location.origin);
    }
    if (!candidates.includes(LOCAL_BRIDGE)) candidates.push(LOCAL_BRIDGE);
    return candidates;
  }

  async function bridgeFetch(path, options = {}) {
    let lastError = null;
    for (const base of bridgeCandidates()) {
      let response;
      try {
        response = await fetch(base + path, options);
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        lastError = error;
        continue;
      }
      const contentType = response.headers.get('content-type') || '';
      // Чужой статический сервер на том же адресе отвечает HTML-страницей 404.
      if (response.status === 404 && !contentType.includes('application/json')) {
        lastError = new Error(L(`Мост OpenCode не найден по адресу ${base}`, `OpenCode bridge not found at ${base}`));
        continue;
      }
      bridgeBase = base;
      return response;
    }
    const failure = new Error(L('Мост OpenCode недоступен', 'OpenCode bridge is unavailable'));
    failure.bridgeOffline = true;
    failure.cause = lastError;
    throw failure;
  }

  async function bridgeJson(path, body, options = {}) {
    let response;
    try {
      response = await bridgeFetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        ...options
      });
    } catch (error) {
      if (error && error.bridgeOffline) {
        throw new Error(
          L(
            'Локальный мост OpenCode недоступен. Запустите start-duet.bat из папки duet-ai-chat.',
            'The local OpenCode bridge is unavailable. Run start-duet.bat from the duet-ai-chat folder.'
          )
        );
      }
      throw error;
    }
    let data = null;
    try {
      data = await response.json();
    } catch (_) {
      data = null;
    }
    if (!response.ok) {
      throw new Error(
        (data && data.error) || L(`Мост OpenCode ответил ошибкой ${response.status}`, `OpenCode bridge returned error ${response.status}`)
      );
    }
    return data || {};
  }

  function postBridgeKeepalive(path, body) {
    const base = bridgeBase || (location.protocol.startsWith('http') ? location.origin : LOCAL_BRIDGE);
    try {
      fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true
      }).catch(() => {});
    } catch (_) {
      /* ignore */
    }
  }

  function ocAgentInfo(id) {
    return (state.opencode.agents || []).find((agent) => agent.id === id) || null;
  }

  function ocAgentName(id) {
    const info = ocAgentInfo(id);
    return info ? info.name : id || L('агент', 'agent');
  }

  function ocAgentRu(id) {
    const info = OC_AGENT_INFO[id];
    return info ? info[currentLang()] || null : null;
  }

  function ocModeLabel(mode) {
    if (mode === 'subagent') return L('субагент', 'subagent');
    if (mode === 'all') return L('универсальный', 'universal');
    return L('основной', 'primary');
  }

  function ocModeOrder(mode) {
    if (mode === 'primary') return 0;
    if (mode === 'all') return 1;
    return 2;
  }

  function pickDefaultOcAgent(key) {
    const preferred = key === 'a' ? 'plan' : 'general';
    if (ocAgentInfo(preferred)) return preferred;
    const agents = state.opencode.agents || [];
    return agents.length ? agents[0].id : '';
  }

  function ocProviderLabel(providerID) {
    if (providerID === 'opencode-go') return 'OpenCode Go';
    if (providerID === 'opencode') return L('OpenCode (общие модели)', 'OpenCode (shared models)');
    return providerID || L('Другое', 'Other');
  }

  function ocProviderRank(providerID) {
    if (providerID === 'opencode-go') return 0;
    if (providerID === 'opencode') return 1;
    return 2;
  }

  function ocModelKey(providerID, modelId) {
    return providerID && modelId ? `${providerID}::${modelId}` : '';
  }

  function ocModelOption(providerID, modelId) {
    return (
      (state.opencode.models || []).find(
        (model) => model.providerID === providerID && model.id === modelId
      ) || null
    );
  }

  function pickDefaultOcModel(key) {
    // Агент A по умолчанию использует модель из OpenCode, а для B при первом запуске
    // подбираем другую доступную модель, чтобы в диалоге встречались разные модели.
    if (key !== 'b') return { providerID: '', id: '' };
    const defaultId = state.opencode.defaultModel && state.opencode.defaultModel.id;
    const preferred = ['glm-5.3-flash', 'glm-5.4', 'claude-haiku-5-5', 'minimax-m3.1-flash', 'mimo-v2.6-flash'];
    for (const id of preferred) {
      if (id === defaultId) continue;
      const goModel = (state.opencode.models || []).find(
        (model) => model.id === id && model.providerID === 'opencode-go'
      );
      if (goModel) return { providerID: goModel.providerID, id: goModel.id };
    }
    for (const id of preferred) {
      if (id === defaultId) continue;
      const anyModel = (state.opencode.models || []).find((model) => model.id === id);
      if (anyModel) return { providerID: anyModel.providerID, id: anyModel.id };
    }
    return { providerID: '', id: '' };
  }

  function ocModelDisplayName(agent) {
    if (agent.ocModel && agent.ocModelProvider) {
      const model = ocModelOption(agent.ocModelProvider, agent.ocModel);
      return model ? model.name : agent.ocModel;
    }
    const defaultModel = state.opencode.defaultModel;
    if (defaultModel && (defaultModel.name || defaultModel.id)) {
      return defaultModel.name || defaultModel.id;
    }
    return ocAgentName(agent.ocAgent);
  }

  function populateOcModelSelect(card, key) {
    const select = card.querySelector('[data-field="ocModel"]');
    if (!select) return;
    const agent = state.settings.agents[key];
    const oc = state.opencode;
    select.innerHTML = '';

    const defaultOption = document.createElement('option');
    defaultOption.value = '';
    const defaultId = oc.defaultModel && (oc.defaultModel.id || oc.defaultModel.name);
    defaultOption.textContent = L('По умолчанию OpenCode', 'OpenCode default');
    if (defaultId) {
      defaultOption.title = L(`Модель по умолчанию: ${defaultId}`, `Default model: ${defaultId}`);
    }
    select.appendChild(defaultOption);

    if (oc.available) {
      const models = Array.isArray(oc.models) ? oc.models : [];
      const groups = new Map();
      for (const model of models) {
        if (!groups.has(model.providerID)) groups.set(model.providerID, []);
        groups.get(model.providerID).push(model);
      }
      const providers = Array.from(groups.keys()).sort(
        (x, y) => ocProviderRank(x) - ocProviderRank(y) || x.localeCompare(y)
      );
      for (const providerID of providers) {
        const group = document.createElement('optgroup');
        group.label = ocProviderLabel(providerID);
        for (const model of groups.get(providerID)) {
          const option = document.createElement('option');
          option.value = ocModelKey(providerID, model.id);
          option.textContent = `${model.name}${model.free ? L(' · бесплатно', ' · free') : ''}`;
          option.title = `${providerID} / ${model.id}`;
          group.appendChild(option);
        }
        select.appendChild(group);
      }
      const exists = Boolean(
        agent.ocModel &&
          agent.ocModelProvider &&
          models.some(
            (model) => model.providerID === agent.ocModelProvider && model.id === agent.ocModel
          )
      );
      if (!exists) {
        agent.ocModel = '';
        agent.ocModelProvider = '';
      }
      select.value = exists ? ocModelKey(agent.ocModelProvider, agent.ocModel) : '';
    }

    select.disabled = !(agent.provider === 'opencode' && oc.available);
  }

  function updateOcDescription(key) {
    const card = cards[key];
    const descEl = card.querySelector('[data-oc-desc]');
    if (!descEl) return;
    const agent = state.settings.agents[key];
    if (agent.provider !== 'opencode') {
      descEl.textContent = '';
      return;
    }
    if (!state.opencode.available) {
      descEl.textContent = L(
        'OpenCode недоступен: запустите start-duet.bat и нажмите ↻.',
        'OpenCode is unavailable: run start-duet.bat and press ↻.'
      );
      return;
    }
    const info = ocAgentInfo(agent.ocAgent);
    if (!info) {
      descEl.textContent = '';
      return;
    }
    const ru = ocAgentRu(info.id);
    descEl.textContent = ru ? ru.description : info.description || '';
    descEl.title = info.description || descEl.textContent;
  }

  function setOcStatus(kind) {
    el.ocStatus.dataset.state = kind;
    if (kind === 'checking') {
      el.ocStatusTitle.textContent = L('OpenCode: проверка…', 'OpenCode: checking…');
      el.ocStatusDetail.textContent = L(
        'Ищем запущенный локальный OpenCode',
        'Looking for a running local OpenCode'
      );
      return;
    }
    if (kind === 'ok') {
      const oc = state.opencode;
      const modelId = oc.defaultModel && (oc.defaultModel.id || oc.defaultModel.name);
      el.ocStatusTitle.textContent = `${L('OpenCode на связи', 'OpenCode connected')}${oc.version ? ' · v' + oc.version : ''}`;
      el.ocStatusDetail.textContent = `${L('Агентов: ', 'Agents: ')}${oc.agents.length}${
        modelId ? L(' · модель по умолчанию: ', ' · default model: ') + modelId : ''
      }`;
      return;
    }
    if (kind === 'unavailable') {
      el.ocStatusTitle.textContent = L('OpenCode не найден', 'OpenCode not found');
      el.ocStatusDetail.textContent = L(
        'Запустите приложение OpenCode и нажмите ↻',
        'Start the OpenCode app and press ↻'
      );
      return;
    }
    el.ocStatusTitle.textContent = L('Мост OpenCode не запущен', 'OpenCode bridge is not running');
    el.ocStatusDetail.textContent = L(
      'Запустите start-duet.bat в папке duet-ai-chat и нажмите ↻',
      'Run start-duet.bat from the duet-ai-chat folder and press ↻'
    );
  }

  function populateOcSelects() {
    const oc = state.opencode;
    for (const key of AGENT_KEYS) {
      const card = cards[key];
      const agent = state.settings.agents[key];
      const select = card.querySelector('[data-field="ocAgent"]');
      if (!select) continue;
      select.innerHTML = '';

      if (!oc.available) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = L('OpenCode недоступен', 'OpenCode unavailable');
        select.appendChild(option);
        select.value = '';
      } else {
        const sorted = [...oc.agents].sort(
          (x, y) => ocModeOrder(x.mode) - ocModeOrder(y.mode) || x.name.localeCompare(y.name, 'ru')
        );
        for (const info of sorted) {
          const option = document.createElement('option');
          const ru = ocAgentRu(info.id);
          option.value = info.id;
          option.textContent = `${info.name} · ${ru ? ru.role : ocModeLabel(info.mode)}`;
          option.title = `${info.description || ''}\n${L('Режим в OpenCode: ', 'OpenCode mode: ')}${ocModeLabel(info.mode)}`.trim();
          select.appendChild(option);
        }
        let exists = sorted.find((info) => info.id === agent.ocAgent);
        if (!exists) {
          const fallbackId = pickDefaultOcAgent(key);
          const fallback = sorted.find((info) => info.id === fallbackId) || sorted[0];
          if (fallback) {
            agent.ocAgent = fallback.id;
            exists = fallback;
            if (agent.provider === 'opencode') {
              agent.name = fallback.name;
              const nameInput = card.querySelector('[data-field="name"]');
              if (nameInput) nameInput.value = fallback.name;
              updateAgentVisual(key);
            }
          }
        }
        select.value = agent.ocAgent || '';
      }

      select.disabled = !(agent.provider === 'opencode' && oc.available);
      populateOcModelSelect(card, key);
      updateOcDescription(key);
    }
  }

  function atDemoDefaults() {
    const a = state.settings.agents.a;
    const b = state.settings.agents.b;
    const aName = (a.name || '').trim();
    const bName = (b.name || '').trim();
    return (
      a.provider === 'demo' &&
      b.provider === 'demo' &&
      [AGENT_DEFAULT_NAMES.ru.a, AGENT_DEFAULT_NAMES.en.a].includes(aName) &&
      [AGENT_DEFAULT_NAMES.ru.b, AGENT_DEFAULT_NAMES.en.b].includes(bName)
    );
  }

  function applyOpenCodeDefaults() {
    for (const key of AGENT_KEYS) {
      const agent = state.settings.agents[key];
      const agentId = pickDefaultOcAgent(key);
      if (!agentId) continue;
      const info = ocAgentInfo(agentId);
      agent.provider = 'opencode';
      agent.ocAgent = agentId;
      agent.model = '';
      agent.baseUrl = '';
      const modelChoice = pickDefaultOcModel(key);
      agent.ocModel = modelChoice.id;
      agent.ocModelProvider = modelChoice.providerID;
      if (info) agent.name = info.name;
    }
    applySettingsToInputs();
    updateUI();
    saveSettings();
  }

  async function refreshOpenCode(opts = {}) {
    setOcStatus('checking');
    try {
      const response = await bridgeFetch('/api/opencode/status', { method: 'GET' });
      let data = null;
      try {
        data = await response.json();
      } catch (_) {
        data = null;
      }
      if (!response.ok || !data) {
        const failure = new Error(L('Мост OpenCode вернул некорректный ответ', 'OpenCode bridge returned an invalid response'));
        failure.bridgeBad = true;
        throw failure;
      }
      if (!data.available) {
        const failure = new Error(data.error || L('OpenCode недоступен', 'OpenCode is unavailable'));
        failure.openCodeDown = true;
        throw failure;
      }
      const agents = Array.isArray(data.agents)
        ? data.agents
            .filter((agent) => agent && agent.id)
            .map((agent) => ({
              id: String(agent.id),
              name: String(agent.name || agent.id),
              description: String(agent.description || ''),
              mode: String(agent.mode || 'primary')
            }))
        : [];
      const models = Array.isArray(data.models)
        ? data.models
            .filter((model) => model && model.id && model.providerID)
            .map((model) => ({
              id: String(model.id),
              modelID: String(model.modelID || model.id),
              providerID: String(model.providerID),
              name: String(model.name || model.id),
              variants: Array.isArray(model.variants) ? model.variants.map(String) : [],
              free: Boolean(model.free)
            }))
        : [];
      state.opencode = {
        available: true,
        checked: true,
        version: data.version || '',
        agents,
        models,
        defaultModel: data.defaultModel || null,
        defaultDirectory: data.defaultDirectory || '',
        error: ''
      };
      populateOcSelects();
      setOcStatus('ok');

      if (legacySavedSettings) {
        legacySavedSettings = false;
        const agentB = state.settings.agents.b;
        if (agentB.provider === 'opencode' && !agentB.ocModel) {
          const choice = pickDefaultOcModel('b');
          if (choice.id) {
            agentB.ocModel = choice.id;
            agentB.ocModelProvider = choice.providerID;
          }
        }
        AGENT_KEYS.forEach((key) => {
          populateOcModelSelect(cards[key], key);
          syncProviderUI(key);
        });
        saveSettings();
      }

      if (!hadSavedSettings) {
        state.openCodeAutoPreferred = false;
        applyOpenCodeDefaults();
      } else if (state.openCodeAutoPreferred && atDemoDefaults()) {
        state.openCodeAutoPreferred = false;
        applyOpenCodeDefaults();
      } else {
        AGENT_KEYS.forEach((key) => {
          syncProviderUI(key);
          updateOcDescription(key);
        });
        updateUI();
        saveSettings();
      }
    } catch (error) {
      const offline = Boolean(error && error.bridgeOffline);
      state.opencode = {
        available: false,
        checked: true,
        version: '',
        agents: [],
        models: [],
        defaultModel: null,
        defaultDirectory: '',
        error: friendlyError(error)
      };
      populateOcSelects();
      setOcStatus(offline ? 'offline' : 'unavailable');
      if (!hadSavedSettings) state.openCodeAutoPreferred = true;
      AGENT_KEYS.forEach((key) => {
        syncProviderUI(key);
        updateOcDescription(key);
      });
      updateUI();
    }
  }

  function interruptOcSession(sessionID) {
    if (!sessionID) return;
    bridgeJson('/api/opencode/interrupt', { sessionID }).catch(() => {});
  }

  function deleteOcSession(sessionID) {
    if (!sessionID) return;
    bridgeJson('/api/opencode/session/delete', { sessionID }).catch(() => {});
  }

  function destroyOcSessions() {
    const sessions = state.ocSessions || {};
    for (const key of AGENT_KEYS) {
      const session = sessions[key];
      if (session && session.id) deleteOcSession(session.id);
    }
    state.ocSessions = { a: null, b: null };
    state.ocActive = new Set();
  }

  // ===== Имена, карточки агентов =====
  function displayName(key) {
    const raw = (state.settings.agents[key].name || '').trim();
    return raw || L(`Агент ${key.toUpperCase()}`, `Agent ${key.toUpperCase()}`);
  }

  function firstLetter(name) {
    const first = Array.from((name || '').trim())[0];
    return first ? first.toUpperCase() : '•';
  }

  function agentProviderLabel(key) {
    const agent = state.settings.agents[key];
    if (agent.provider === 'demo') return L('демо', 'demo');
    if (agent.provider === 'opencode') {
      const modelLabel =
        agent.ocModel && agent.ocModelProvider
          ? ocModelDisplayName(agent)
          : L('модель OpenCode по умолчанию', 'OpenCode default model');
      return `OpenCode: ${ocAgentName(agent.ocAgent)} / ${modelLabel}`;
    }
    return (agent.model || '').trim() || '—';
  }

  function updateAgentBadge(key) {
    const card = cards[key];
    const badge = card.querySelector('[data-badge]');
    const typing = Boolean(state.typing[key]);
    if (badge) {
      badge.textContent = typing
        ? L('печатает…', 'typing…')
        : L(`Агент ${key.toUpperCase()}`, `Agent ${key.toUpperCase()}`);
      badge.classList.toggle('typing', typing);
    }
    card.classList.toggle('is-typing', typing);
  }

  function updateAgentVisual(key) {
    const agent = state.settings.agents[key];
    const name = displayName(key);
    const letter = firstLetter(name);
    const avatar = cards[key].querySelector('[data-avatar]');
    if (avatar) {
      avatar.textContent = letter;
      avatar.title = name;
    }
    const tempOut = cards[key].querySelector('[data-temp-out]');
    if (tempOut) tempOut.textContent = Number(agent.temperature).toFixed(1);
    const emptyAvatar = el.feed.querySelector(`[data-empty-avatar="${key}"]`);
    if (emptyAvatar) emptyAvatar.textContent = letter;
    updateAgentBadge(key);
  }

  function setAgentTyping(key, typing) {
    state.typing[key] = Boolean(typing);
    updateAgentBadge(key);
    if (state.status === 'running') updateStatus();
  }

  function readCardToSettings(key) {
    const card = cards[key];
    const get = (field) => card.querySelector(`[data-field="${field}"]`);
    const agent = state.settings.agents[key];
    agent.name = get('name').value;
    agent.provider = get('provider').value;
    agent.model = get('model').value;
    agent.baseUrl = get('baseUrl').value;
    agent.apiKey = get('apiKey').value;
    agent.systemPrompt = get('systemPrompt').value;
    const ocSelect = get('ocAgent');
    if (ocSelect && ocSelect.value) agent.ocAgent = ocSelect.value;
    const ocModelSelect = get('ocModel');
    if (ocModelSelect && state.opencode.available) {
      const rawModel = ocModelSelect.value;
      if (!rawModel) {
        agent.ocModel = '';
        agent.ocModelProvider = '';
      } else {
        const separator = rawModel.indexOf('::');
        if (separator > 0) {
          agent.ocModelProvider = rawModel.slice(0, separator);
          agent.ocModel = rawModel.slice(separator + 2);
        }
      }
    }
    const ocDir = get('ocDirectory');
    if (ocDir) agent.ocDirectory = ocDir.value;
    const temperature = Number(get('temperature').value);
    agent.temperature = Number.isFinite(temperature) ? temperature : 0.8;
  }

  function syncProviderUI(key) {
    const card = cards[key];
    const agent = state.settings.agents[key];
    const preset = PRESETS[agent.provider] || PRESETS.custom;
    const demo = agent.provider === 'demo';
    const isOc = agent.provider === 'opencode';
    card.dataset.provider = agent.provider;
    card.classList.toggle('demo-mode', demo);

    const modelInput = card.querySelector('[data-field="model"]');
    const baseInput = card.querySelector('[data-field="baseUrl"]');
    const keyInput = card.querySelector('[data-field="apiKey"]');
    const keyBtn = card.querySelector('.key-toggle');
    const ocSelect = card.querySelector('[data-field="ocAgent"]');
    const ocModelSelect = card.querySelector('[data-field="ocModel"]');
    const ocDirInput = card.querySelector('[data-field="ocDirectory"]');

    modelInput.disabled = demo || isOc;
    modelInput.placeholder = demo ? 'demo' : preset.model || L('например, gpt-4o-mini', 'e.g. gpt-4o-mini');
    card.querySelectorAll('.api-only input').forEach((input) => {
      input.disabled = demo || isOc;
    });
    baseInput.placeholder = preset.baseUrl || 'https://api.example.com/v1';
    keyInput.placeholder = agent.provider === 'ollama' ? L('не требуется', 'not required') : 'sk-...';
    if (keyBtn) keyBtn.disabled = demo || isOc;
    if (ocSelect) ocSelect.disabled = !(isOc && state.opencode.available);
    if (ocModelSelect) ocModelSelect.disabled = !(isOc && state.opencode.available);
    if (ocDirInput) ocDirInput.disabled = !isOc;
    updateOcDescription(key);
  }

  function applySettingsToInputs() {
    const settings = state.settings;
    el.topic.value = settings.topic;
    el.rounds.value = settings.rounds;
    el.delay.value = settings.delay;
    updateModeUI();

    for (const key of AGENT_KEYS) {
      const agent = settings.agents[key];
      const card = cards[key];
      const get = (field) => card.querySelector(`[data-field="${field}"]`);
      get('name').value = agent.name;
      get('provider').value = agent.provider;
      get('model').value = agent.model;
      get('baseUrl').value = agent.baseUrl;
      get('apiKey').value = agent.apiKey;
      get('systemPrompt').value = agent.systemPrompt;
      get('temperature').value = String(agent.temperature);
      const ocSelect = get('ocAgent');
      if (ocSelect) ocSelect.value = agent.ocAgent || '';
      const ocModel = get('ocModel');
      if (ocModel) ocModel.value = ocModelKey(agent.ocModelProvider, agent.ocModel);
      const ocDir = get('ocDirectory');
      if (ocDir) ocDir.value = agent.ocDirectory || '';
      syncProviderUI(key);
      updateAgentVisual(key);
    }
  }

  function updateModeUI() {
    el.modeButtons.forEach((button) => {
      button.setAttribute('aria-checked', String(button.dataset.mode === state.settings.mode));
    });
  }

  function readScenarioInputs() {
    state.settings.topic = el.topic.value;

    let rounds = Math.round(Number(el.rounds.value));
    if (!Number.isFinite(rounds) || rounds < 1) rounds = 1;
    rounds = clamp(rounds, 1, 30);
    el.rounds.value = String(rounds);
    state.settings.rounds = rounds;

    let delay = Number(el.delay.value);
    if (!Number.isFinite(delay) || delay < 0) delay = 0;
    delay = clamp(delay, 0, 30);
    el.delay.value = String(delay);
    state.settings.delay = delay;
  }

  // ===== Тосты =====
  function showToast(message, type = 'info') {
    clearTimeout(toastTimer);
    el.toast.textContent = message;
    el.toast.className = type === 'error' ? 'toast error' : type === 'success' ? 'toast success' : 'toast';
    el.toast.hidden = false;
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 4500);
  }

  // ===== Боковая панель =====
  function openSidebar() {
    el.sidebar.classList.add('open');
    el.sidebarBackdrop.classList.add('show');
    el.settingsToggle.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    el.sidebar.classList.remove('open');
    el.sidebarBackdrop.classList.remove('show');
    el.settingsToggle.setAttribute('aria-expanded', 'false');
  }

  // ===== Форматирование текста сообщений =====
  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        default:
          return '&#39;';
      }
    });
  }

  function formatInline(text) {
    return escapeHtml(text)
      .split(/(`[^`\n]+`)/g)
      .map((segment) => {
        if (/^`[^`\n]+`$/.test(segment)) return `<code>${segment.slice(1, -1)}</code>`;
        return segment
          .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
          .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,!?):;]|$)/g, '$1<em>$2</em>');
      })
      .join('');
  }

  function formatText(text) {
    const normalized = String(text).replace(/\r\n/g, '\n');
    const fence = /```([^\n`]*)\n?([\s\S]*?)```/g;
    let out = '';
    let lastIndex = 0;
    let match;
    while ((match = fence.exec(normalized))) {
      out += formatInline(normalized.slice(lastIndex, match.index));
      const lang = match[1].trim();
      const code = match[2].replace(/\n$/, '');
      out += `<pre class="code-block"${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}><code>${escapeHtml(code)}</code></pre>`;
      lastIndex = fence.lastIndex;
    }
    out += formatInline(normalized.slice(lastIndex));
    return out;
  }

  function formatTime(date) {
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function shorten(text, max) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, max).replace(/\s+\S*$/, '') + '…';
  }

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ===== Лента =====
  function scrollToBottom(force = false) {
    if (force) feedPinned = true;
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function paintMessageText(msg, formatted) {
    if (formatted && msg.text) {
      msg.el.text.innerHTML = formatText(msg.text);
    } else {
      msg.el.text.textContent = msg.text;
    }
  }

  function renderMessageAttachments(msg) {
    const refs = msg.el;
    if (!refs || !refs.attachments) return;
    const list = msg.attachments || [];
    refs.attachments.innerHTML = '';
    if (!list.length) {
      refs.attachments.hidden = true;
      return;
    }
    refs.attachments.hidden = false;
    for (const att of list) {
      const isImage = Boolean(att.mime && att.mime.startsWith('image/') && att.dataUrl);
      const chip = h('div', `msg-file${isImage ? ' preview' : ''}`);
      const meta = h('div', 'msg-file-meta');
      const name = h('span', 'msg-file-name', att.name || L('файл', 'file'));
      name.title = att.name || '';
      meta.append(name, h('span', 'msg-file-size', formatBytes(att.size)));
      if (isImage) {
        const img = document.createElement('img');
        img.className = 'msg-file-thumb';
        img.src = att.dataUrl;
        img.alt = att.name || '';
        img.loading = 'lazy';
        chip.append(img, meta);
      } else {
        const ico = h('span', 'msg-file-ico');
        ico.innerHTML = iconSvg('file');
        chip.append(ico, meta);
      }
      refs.attachments.appendChild(chip);
    }
  }

  function renderMessageDom(msg) {
    const isModerator = msg.role === 'moderator';
    const root = h('article', `msg ${isModerator ? 'msg-moderator' : 'msg-' + msg.key}`);

    let avatar = null;
    if (!isModerator) {
      avatar = h('div', 'msg-avatar', firstLetter(msg.name));
      avatar.setAttribute('aria-hidden', 'true');
    }

    const main = h('div', 'msg-main');
    const meta = h('div', 'msg-meta');
    const name = h(
      'span',
      'msg-name',
      isModerator ? (msg.opening ? L('Тема диалога', 'Topic') : L('Модератор', 'Moderator')) : msg.name
    );
    meta.appendChild(name);

    let modelEl = null;
    let durationEl = null;
    let noteEl = null;
    if (!isModerator) {
      if (msg.model) {
        modelEl = h('span', 'msg-model', msg.model);
        meta.appendChild(modelEl);
      }
      if (msg.demo) meta.appendChild(h('span', 'msg-demo', L('демо', 'demo')));
      durationEl = h('span', 'msg-duration');
      durationEl.hidden = true;
      meta.appendChild(durationEl);
      noteEl = h('span', 'msg-note');
      noteEl.hidden = true;
      meta.appendChild(noteEl);
    }

    const time = h('time', 'msg-time', formatTime(msg.ts));
    time.dateTime = msg.ts.toISOString();
    meta.appendChild(time);

    const bubble = h('div', 'msg-bubble');
    let thinkingEl = null;
    let thinkingTextEl = null;
    let toolsEl = null;
    let toolsSummary = null;
    let toolsList = null;
    let permsEl = null;
    if (!isModerator) {
      thinkingEl = document.createElement('details');
      thinkingEl.className = 'thinking';
      thinkingEl.hidden = true;
      const summary = document.createElement('summary');
      summary.textContent = L('Размышления модели', 'Model reasoning');
      thinkingTextEl = h('div', 'thinking-text');
      thinkingEl.append(summary, thinkingTextEl);

      toolsEl = document.createElement('details');
      toolsEl.className = 'msg-tools';
      toolsEl.hidden = true;
      toolsSummary = document.createElement('summary');
      toolsList = h('ul', 'tools-list');
      toolsEl.append(toolsSummary, toolsList);

      permsEl = h('div', 'perms');

      bubble.append(thinkingEl, toolsEl, permsEl);
    }

    let attachmentsEl = null;
    if (isModerator) {
      attachmentsEl = h('div', 'msg-attachments');
      attachmentsEl.hidden = true;
      bubble.appendChild(attachmentsEl);
    }

    const textEl = h('div', 'msg-text');
    const errorEl = h('div', 'msg-error');
    errorEl.hidden = true;
    bubble.append(textEl, errorEl);
    main.append(meta, bubble);
    if (avatar) root.append(avatar, main);
    else root.append(main);

    msg.el = {
      root,
      text: textEl,
      bubble,
      error: errorEl,
      thinking: thinkingEl,
      thinkingText: thinkingTextEl,
      tools: toolsEl,
      toolsSummary,
      toolsList,
      perms: permsEl,
      attachments: attachmentsEl,
      duration: durationEl,
      note: noteEl,
      model: modelEl
    };
  }

  function createMessage(opts) {
    const msg = {
      id: ++state.msgSeq,
      role: opts.role,
      key: opts.key || null,
      name: opts.name || '',
      text: opts.text || '',
      thinking: '',
      streaming: false,
      aborted: false,
      error: null,
      duration: null,
      model: opts.model || '',
      demo: Boolean(opts.demo),
      opening: Boolean(opts.opening),
      round: opts.round || 0,
      ts: new Date(),
      tools: [],
      attachments: Array.isArray(opts.attachments) ? opts.attachments.slice() : [],
      statusNote: '',
      el: null
    };
    state.messages.push(msg);
    renderMessageDom(msg);
    if (msg.text) paintMessageText(msg, msg.role === 'moderator');
    if (msg.attachments.length) renderMessageAttachments(msg);
    el.emptyState.hidden = true;
    el.feed.appendChild(msg.el.root);
    scrollToBottom(true);
    return msg;
  }

  function createAgentMessage(key, round) {
    const agent = state.settings.agents[key];
    const demo = agent.provider === 'demo';
    let modelLabel = '';
    if (agent.provider === 'opencode') modelLabel = `OpenCode · ${ocModelDisplayName(agent)}`;
    else if (!demo) modelLabel = (agent.model || '').trim() || L('модель не задана', 'model not set');
    return createMessage({
      role: 'agent',
      key,
      name: displayName(key),
      model: modelLabel,
      demo,
      round
    });
  }

  function addModeratorMessage(text, opening, attachments = []) {
    return createMessage({ role: 'moderator', text, opening, attachments });
  }

  function addRoundDivider(round) {
    el.emptyState.hidden = true;
    el.feed.appendChild(h('div', 'round-divider', L(`Раунд ${round}`, `Round ${round}`)));
    scrollToBottom(true);
  }

  function appendDelta(msg, chunk) {
    if (!chunk) return;
    msg.text += chunk;
    msg.el.text.textContent = msg.text;
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function appendThinking(msg, chunk) {
    if (!chunk) return;
    if (!msg.thinking) msg.el.thinking.hidden = false;
    msg.thinking += chunk;
    msg.el.thinkingText.textContent = msg.thinking;
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function renderTools(msg) {
    const refs = msg.el;
    if (!refs || !refs.tools) return;
    if (!msg.tools || !msg.tools.length) {
      refs.tools.hidden = true;
      return;
    }
    refs.tools.hidden = false;
    const names = Array.from(new Set(msg.tools.map((tool) => tool.name))).slice(0, 4).join(', ');
    refs.toolsSummary.textContent = L(
      `Инструменты (${msg.tools.length}): ${names}`,
      `Tools (${msg.tools.length}): ${names}`
    );
    refs.toolsList.innerHTML = '';
    const labels = {
      started: L('подготовка…', 'preparing…'),
      called: L('выполняется…', 'running…'),
      success: L('готово', 'done'),
      failed: L('ошибка', 'failed'),
      done: L('завершено', 'finished')
    };
    for (const tool of msg.tools) {
      const item = h('li', `tool-item tool-${tool.status}`, `${tool.name} — ${labels[tool.status] || tool.status}`);
      if (tool.error) item.title = tool.error;
      refs.toolsList.appendChild(item);
    }
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function handleToolEvent(msg, event) {
    if (!msg.tools) msg.tools = [];
    let tool = msg.tools.find((item) => item.id === event.id);
    if (!tool) {
      tool = {
        id: event.id || `tool-${msg.tools.length + 1}`,
        name: event.name || L('инструмент', 'tool'),
        status: event.status || 'called',
        error: ''
      };
      msg.tools.push(tool);
    }
    if (event.name) tool.name = event.name;
    if (event.status) tool.status = event.status;
    if (event.error) tool.error = event.error;
    renderTools(msg);
  }

  function removePermissionBox(msg, requestID) {
    if (!msg.el || !msg.el.perms) return;
    msg.el.perms.querySelectorAll('.permission-box').forEach((box) => {
      if (!requestID || box.dataset.requestId === requestID) box.remove();
    });
  }

  async function replyPermission(msg, perm, decision, box) {
    if (!box || box.dataset.busy === '1') return;
    box.dataset.busy = '1';
    const buttons = Array.from(box.querySelectorAll('button'));
    buttons.forEach((button) => {
      button.disabled = true;
    });
    try {
      await bridgeJson('/api/opencode/permission', {
        sessionID: perm.sessionID,
        requestID: perm.id,
        decision
      });
      removePermissionBox(msg, perm.id);
    } catch (error) {
      box.dataset.busy = '0';
      buttons.forEach((button) => {
        button.disabled = false;
      });
      let errorEl = box.querySelector('.permission-error');
      if (!errorEl) {
        errorEl = h('div', 'permission-error');
        box.appendChild(errorEl);
      }
      errorEl.textContent = friendlyError(error);
    }
  }

  function addPermissionBox(msg, perm) {
    if (!msg.el || !msg.el.perms || !perm || !perm.id) return;
    removePermissionBox(msg, perm.id);
    const box = h('div', 'permission-box');
    box.dataset.requestId = perm.id;
    box.appendChild(h('div', 'permission-title', L('Агент просит разрешение', 'Agent requests permission')));

    const desc = h('div', 'permission-desc');
    const resources = Array.isArray(perm.resources) ? perm.resources.join(', ') : String(perm.resources || '');
    let text = L(
      `Действие «${perm.action || 'не указано'}»: ${resources || '—'}`,
      `Action “${perm.action || 'unspecified'}”: ${resources || '—'}`
    );
    if (perm.message) text += `\n${perm.message}`;
    desc.textContent = text;
    box.appendChild(desc);

    const actions = h('div', 'permission-actions');
    const makeButton = (label, className, decision, title) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `perm-btn ${className}`;
      button.textContent = label;
      button.title = title;
      button.addEventListener('click', () => replyPermission(msg, perm, decision, box));
      return button;
    };
    actions.append(
      makeButton(
        L('Разрешить', 'Allow'),
        'perm-allow',
        'once',
        L('Разрешить это действие один раз', 'Allow this action once')
      ),
      makeButton(
        L('Всегда', 'Always'),
        'perm-always',
        'always',
        L(
          'Разрешить это действие и запомнить правило в OpenCode',
          'Allow this action and remember the rule in OpenCode'
        )
      ),
      makeButton(
        L('Отклонить', 'Deny'),
        'perm-reject',
        'reject',
        L('Отклонить действие', 'Deny this action')
      )
    );
    box.appendChild(actions);
    msg.el.perms.appendChild(box);
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  function finalizeMessage(msg) {
    const refs = msg.el;
    refs.root.classList.remove('streaming');

    if (refs.perms) {
      refs.perms.querySelectorAll('.permission-box').forEach((box) => box.remove());
    }
    if (msg.tools && msg.tools.length) {
      msg.tools.forEach((tool) => {
        if (tool.status === 'started' || tool.status === 'called') tool.status = 'done';
      });
      renderTools(msg);
    }
    if (msg.statusNote && refs.note) {
      refs.note.hidden = true;
      msg.statusNote = '';
    }

    if (msg.text) {
      refs.text.classList.remove('msg-text-muted');
      refs.text.innerHTML = formatText(msg.text);
    } else if (msg.aborted && !msg.error) {
      refs.text.textContent = L('Ответ прерван.', 'Response interrupted.');
      refs.text.classList.add('msg-text-muted');
    } else if (!msg.error && msg.thinking) {
      refs.text.textContent = L(
        'Модель не выдала финальный текст ответа.',
        'The model did not produce a final text response.'
      );
      refs.text.classList.add('msg-text-muted');
    }

    if (msg.aborted && msg.text) {
      refs.note.hidden = false;
      refs.note.textContent = L('остановлено', 'stopped');
    }

    if (msg.error) {
      refs.bubble.classList.add('has-error');
      refs.error.hidden = false;
      refs.error.textContent = msg.error;
    }

    if (refs.duration && typeof msg.duration === 'number') {
      refs.duration.hidden = false;
      refs.duration.textContent = `${Math.max(0.1, msg.duration).toFixed(1)} ${L('с', 's')}`;
      refs.duration.title = L('Время ответа', 'Response time');
    }

    if (msg.thinking) refs.thinking.hidden = false;
    if (feedPinned) el.feed.scrollTop = el.feed.scrollHeight;
  }

  // ===== Статус и кнопки =====
  function statusInfo() {
    const roundWord = (n) => L(`раунд ${n}`, `round ${n}`);
    switch (state.status) {
      case 'running': {
        const round = Math.max(1, state.round);
        if (state.stopRequested) {
          return { text: L('Останавливаю диалог…', 'Stopping the dialogue…'), state: 'paused' };
        }
        if (state.pauseRequested) {
          return {
            text: L(`Завершаю раунд ${round} из ${state.totalRounds}…`, `Finishing round ${round} of ${state.totalRounds}…`),
            state: 'running'
          };
        }
        if (state.betweenRounds) {
          return {
            text: L(
              `Раунд ${round} из ${state.totalRounds} · пауза ${state.settings.delay} с`,
              `Round ${round} of ${state.totalRounds} · pause ${state.settings.delay} s`
            ),
            state: 'running'
          };
        }
        const typingNames = AGENT_KEYS.filter((key) => state.typing[key]).map(displayName);
        if (typingNames.length === 0) {
          return {
            text: L(`Раунд ${round} из ${state.totalRounds} · подготовка…`, `Round ${round} of ${state.totalRounds} · preparing…`),
            state: 'running'
          };
        }
        if (typingNames.length === 1) {
          return {
            text: L(
              `Раунд ${round} из ${state.totalRounds} · печатает ${typingNames[0]}…`,
              `Round ${round} of ${state.totalRounds} · ${typingNames[0]} is typing…`
            ),
            state: 'running'
          };
        }
        return {
          text: L(
            `Раунд ${round} из ${state.totalRounds} · печатают ${typingNames.join(' и ')}…`,
            `Round ${round} of ${state.totalRounds} · ${typingNames.join(' and ')} are typing…`
          ),
          state: 'running'
        };
      }
      case 'paused':
        return {
          text: L(`Пауза · осталось раундов: ${state.remainingRounds}`, `Paused · rounds remaining: ${state.remainingRounds}`),
          state: 'paused'
        };
      case 'done':
        return { text: L('Диалог завершён', 'Dialogue complete'), state: 'done' };
      case 'stopped':
        return { text: L('Остановлено', 'Stopped'), state: 'idle' };
      case 'error':
        return { text: L('Ошибка API — проверьте настройки', 'API error — check the settings'), state: 'error' };
      default:
        return { text: L('Готов к диалогу', 'Ready to chat'), state: 'idle' };
    }
  }

  function updateStatus() {
    const info = statusInfo();
    el.statusText.textContent = info.text;
    el.statusPill.dataset.state = info.state;
  }

  function lockSidebar(locked) {
    for (const key of AGENT_KEYS) {
      cards[key].querySelectorAll('input, select, textarea, .key-toggle').forEach((node) => {
        node.disabled = locked;
      });
    }
    if (!locked) AGENT_KEYS.forEach(syncProviderUI);
  }

  function updateUI() {
    const status = state.status;
    const active = status === 'running' || status === 'paused';
    const running = status === 'running';

    el.startBtn.hidden = active;
    el.pauseBtn.hidden = !active;
    el.stopBtn.hidden = !active;
    el.startBtn.disabled = active;
    el.startBtn.innerHTML = state.messages.length
      ? `${iconSvg('refresh')}<span>${L('Новый диалог', 'New dialogue')}</span>`
      : `${iconSvg('play')}<span>${L('Старт', 'Start')}</span>`;

    if (status === 'paused') {
      el.pauseBtn.disabled = false;
      el.pauseBtn.innerHTML = `${iconSvg('play')}<span>${L('Продолжить', 'Resume')}</span>`;
    } else {
      el.pauseBtn.disabled = state.pauseRequested;
      el.pauseBtn.innerHTML = state.pauseRequested
        ? `${iconSvg('pause')}<span>${L('Завершаю раунд…', 'Finishing round…')}</span>`
        : `${iconSvg('pause')}<span>${L('Пауза', 'Pause')}</span>`;
    }
    el.stopBtn.disabled = state.stopRequested;
    el.stopBtn.innerHTML = `${iconSvg('stop')}<span>${L('Стоп', 'Stop')}</span>`;

    el.clearBtn.disabled = running;
    el.exportBtn.disabled = state.messages.length === 0;

    el.topic.disabled = active;
    el.rounds.disabled = active;
    el.delay.disabled = active;
    if (el.topicAttachBtn) el.topicAttachBtn.disabled = active;
    if (el.topicFileInput) el.topicFileInput.disabled = active;
    el.modeButtons.forEach((button) => {
      button.disabled = active;
    });
    lockSidebar(active);

    el.humanInput.disabled = running;
    el.sendBtn.disabled = running;
    if (el.attachBtn) el.attachBtn.disabled = running;
    if (el.humanFileInput) el.humanFileInput.disabled = running;
    if (running) {
      el.humanInput.placeholder = L(
        'Агенты печатают… дождитесь ответа или нажмите «Стоп»',
        'Agents are typing… wait for a reply or press “Stop”'
      );
    } else if (status === 'paused') {
      el.humanInput.placeholder = L(
        'Продолжить диалог репликой модератора…',
        'Continue the dialogue as the moderator…'
      );
    } else {
      el.humanInput.placeholder = L(
        'Вмешаться в диалог как модератор…',
        'Join the dialogue as the moderator…'
      );
    }

    updateStatus();
  }

  // ===== Валидация =====
  function focusField(key, field) {
    if (window.innerWidth <= 1180) openSidebar();
    const target = cards[key].querySelector(`[data-field="${field}"]`);
    if (!target) return;
    requestAnimationFrame(() => {
      target.focus();
      if (typeof target.select === 'function' && target.type !== 'range') target.select();
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  }

  function validateAgents() {
    AGENT_KEYS.forEach(readCardToSettings);
    for (const key of AGENT_KEYS) {
      const agent = state.settings.agents[key];
      if (agent.provider === 'demo') continue;
      const who = L(`Агент «${displayName(key)}»`, `Agent “${displayName(key)}”`);
      if (agent.provider === 'opencode') {
        if (!state.opencode.available) {
          showToast(
            L(
              `${who}: OpenCode недоступен. Запустите start-duet.bat и приложение OpenCode, затем нажмите ↻ в панели агентов.`,
              `${who}: OpenCode is unavailable. Run start-duet.bat and the OpenCode app, then press ↻ in the agents panel.`
            ),
            'error'
          );
          focusField(key, 'ocAgent');
          return false;
        }
        if (!agent.ocAgent || !ocAgentInfo(agent.ocAgent)) {
          showToast(L(`${who}: выберите агента OpenCode.`, `${who}: select an OpenCode agent.`), 'error');
          focusField(key, 'ocAgent');
          return false;
        }
        continue;
      }
      if (!agent.baseUrl.trim()) {
        showToast(L(`${who}: укажите Base URL провайдера.`, `${who}: specify the provider Base URL.`), 'error');
        focusField(key, 'baseUrl');
        return false;
      }
      if (!agent.model.trim()) {
        showToast(L(`${who}: укажите название модели.`, `${who}: specify the model name.`), 'error');
        focusField(key, 'model');
        return false;
      }
      if (KEY_REQUIRED.has(agent.provider) && !agent.apiKey.trim()) {
        showToast(
          L(`${who}: укажите API-ключ для выбранного провайдера.`, `${who}: specify an API key for the selected provider.`),
          'error'
        );
        focusField(key, 'apiKey');
        return false;
      }
    }
    return true;
  }

  // ===== Сброс и очистка =====
  function resetRuntime() {
    state.messages = [];
    state.round = 0;
    state.totalRounds = 0;
    state.remainingRounds = 0;
    state.pauseRequested = false;
    state.stopRequested = false;
    state.fatalError = null;
    state.betweenRounds = false;
    state.loopActive = false;
    state.controllers.clear();
    destroyOcSessions();
    state.typing = { a: false, b: false };
    AGENT_KEYS.forEach(updateAgentBadge);
  }

  function clearFeedDom() {
    el.feed.querySelectorAll('.msg, .round-divider').forEach((node) => node.remove());
    el.emptyState.hidden = false;
    el.feed.scrollTop = 0;
    feedPinned = true;
  }

  function clearConversation() {
    if (state.status === 'running') return;
    resetRuntime();
    state.status = 'idle';
    clearFeedDom();
    updateUI();
    el.topic.focus({ preventScroll: true });
  }

  // ===== Сценарий диалога =====
  function startDialogue() {
    if (state.status === 'running' || state.status === 'paused') return;
    readScenarioInputs();
    const topic = state.settings.topic.trim();
    if (!topic) {
      showToast(
        L('Напишите тему диалога — хотя бы одно предложение.', 'Enter a dialogue topic — at least one sentence.'),
        'error'
      );
      el.topic.focus();
      return;
    }
    if (!validateAgents()) return;

    resetRuntime();
    clearFeedDom();
    state.totalRounds = state.settings.rounds;
    state.remainingRounds = state.totalRounds;
    const openingAttachments = topicQueue.slice();
    addModeratorMessage(topic, true, openingAttachments);
    if (openingAttachments.length) {
      topicQueue = [];
      renderAttachmentTray('topic');
    }
    closeSidebar();
    runLoop();
  }

  function resumeDialogue() {
    if (state.status !== 'paused') return;
    state.pauseRequested = false;
    runLoop();
  }

  function stopDialogue() {
    if (state.status === 'running') {
      const activeOcSessions = Array.from(state.ocActive || []);
      state.stopRequested = true;
      state.controllers.forEach((controller) => controller.abort());
      activeOcSessions.forEach((sessionID) => interruptOcSession(sessionID));
      updateUI();
    } else if (state.status === 'paused') {
      state.pauseRequested = false;
      state.remainingRounds = 0;
      state.stopRequested = false;
      state.status = 'stopped';
      updateUI();
    }
  }

  function submitHumanMessage(event) {
    if (event) event.preventDefault();
    if (state.status === 'running') return;
    const attachments = humanQueue.slice();
    let text = el.humanInput.value.trim();
    if (!text && !attachments.length) {
      el.humanInput.focus();
      return;
    }
    if (!text) text = L('Посмотрите прикреплённые файлы.', 'Please take a look at the attached files.');
    if (!validateAgents()) return;

    el.humanInput.value = '';
    autoGrow(el.humanInput);
    if (attachments.length) {
      humanQueue = [];
      renderAttachmentTray('human');
    }

    if (state.remainingRounds <= 0) {
      state.remainingRounds = 1;
      state.totalRounds = state.round + 1;
    }
    state.stopRequested = false;
    state.fatalError = null;
    state.pauseRequested = false;
    state.betweenRounds = false;

    addModeratorMessage(text, false, attachments);
    closeSidebar();
    runLoop();
  }

  function sleepInterruptible(ms) {
    return new Promise((resolve) => {
      const started = performance.now();
      const tick = () => {
        if (state.stopRequested || state.pauseRequested || performance.now() - started >= ms) {
          resolve();
          return;
        }
        setTimeout(tick, Math.min(80, Math.max(10, ms - (performance.now() - started))));
      };
      tick();
    });
  }

  async function runLoop() {
    state.status = 'running';
    state.pauseRequested = false;
    state.stopRequested = false;
    state.fatalError = null;
    state.betweenRounds = false;
    state.loopActive = true;
    updateUI();

    try {
      while (state.remainingRounds > 0) {
        if (state.stopRequested || state.pauseRequested) break;

        state.round += 1;
        state.betweenRounds = false;
        addRoundDivider(state.round);
        updateStatus();

        if (state.settings.mode === 'sequential') {
          const ctxA = state.messages.slice();
          const msgA = createAgentMessage('a', state.round);
          await runAgent('a', ctxA, msgA);

          if (!state.stopRequested) {
            const ctxB = state.messages.slice();
            const msgB = createAgentMessage('b', state.round);
            await runAgent('b', ctxB, msgB);
          }
        } else {
          const ctx = state.messages.slice();
          const msgA = createAgentMessage('a', state.round);
          const msgB = createAgentMessage('b', state.round);
          await Promise.all([runAgent('a', ctx, msgA), runAgent('b', ctx, msgB)]);
        }

        state.remainingRounds -= 1;
        if (state.stopRequested) break;

        if (state.remainingRounds > 0 && state.settings.delay > 0 && !state.pauseRequested) {
          state.betweenRounds = true;
          updateStatus();
          await sleepInterruptible(state.settings.delay * 1000);
        }
      }
    } catch (error) {
      state.fatalError = friendlyError(error);
      state.stopRequested = true;
    } finally {
      state.loopActive = false;
      state.betweenRounds = false;
      if (state.stopRequested) {
        state.remainingRounds = 0;
        state.status = state.fatalError ? 'error' : 'stopped';
      } else if (state.pauseRequested && state.remainingRounds > 0) {
        state.status = 'paused';
      } else {
        state.remainingRounds = 0;
        state.status = 'done';
      }
      updateUI();
    }
  }

  // ===== Запросы к агентам =====
  function friendlyError(error) {
    if (!error) return L('Неизвестная ошибка.', 'Unknown error.');
    if (typeof error === 'string') return error;
    return error.message || String(error);
  }

  function abortableDelay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function extractText(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      return value
        .map((part) => {
          if (typeof part === 'string') return part;
          if (part && typeof part.text === 'string') return part.text;
          return '';
        })
        .join('');
    }
    return '';
  }

  function resolveEndpoint(baseUrl) {
    let url = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (/\/chat\/completions$/i.test(url)) return url;
    return `${url}/chat/completions`;
  }

  function buildSystemPrompt(key, otherKey) {
    const agent = state.settings.agents[key];
    const otherName = displayName(otherKey);
    if (currentLang() === 'en') {
      const role = (agent.systemPrompt || '').trim() || 'You are a thoughtful discussion participant.';
      return [
        role,
        `You are taking part in a text dialogue between two AI agents moderated by a human. Your interlocutor is an agent named “${otherName}”.`,
        'Rules:',
        '- Address the topic and the latest message; move the discussion forward.',
        '- Do not repeat what has already been said: if you agree, add something new; if not, argue on the merits.',
        '- Write 2–5 sentences unless the topic clearly requires more.',
        '- Do not write replies for the other agent and do not start with your own or their name.',
        '- Reply in the language of the topic (English by default).'
      ].join('\n');
    }
    const role = (agent.systemPrompt || '').trim() || 'Ты — вдумчивый участник дискуссии.';
    return [
      role,
      `Ты участвуешь в текстовом диалоге двух ИИ-агентов под управлением модератора-человека. Твой собеседник — агент по имени «${otherName}».`,
      'Правила:',
      '- Отвечай по существу темы и последней реплики, двигай обсуждение вперёд.',
      '- Не повторяй уже сказанное: если согласен — добавляй новое, если нет — возражай по аргументам.',
      '- Пиши 2–5 предложений, если только тема не требует большего.',
      '- Не пиши реплики за собеседника и не начинай ответ со своего имени или имени собеседника.',
      '- Отвечай на языке темы (по умолчанию — на русском).'
    ].join('\n');
  }

  function buildApiMessages(key, otherKey, context) {
    const otherName = displayName(otherKey);
    const result = [];
    const push = (role, content) => {
      if (!content) return;
      const last = result[result.length - 1];
      if (last && last.role === role) last.content += `\n\n${content}`;
      else result.push({ role, content });
    };

    let attachmentBudget = MAX_TEXT_ATTACHMENT_TOTAL;
    for (const msg of context) {
      if (msg.role === 'moderator') {
        const text = (msg.text || '').trim();
        const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
        let bodyText = text;
        if (attachments.length) {
          const chunks = [];
          for (const att of attachments) {
            const label = L(
              `--- Вложение: ${att.name} (${att.mime || 'файл'}, ${formatBytes(att.size)}) ---`,
              `--- Attachment: ${att.name} (${att.mime || 'file'}, ${formatBytes(att.size)}) ---`
            );
            let content;
            if (att.textContent && attachmentBudget > 0) {
              const piece = att.textContent.slice(0, Math.min(attachmentBudget, att.textContent.length));
              attachmentBudget -= piece.length;
              content =
                piece +
                (piece.length < att.textContent.length ? L('\n… [содержимое обрезано]', '\n… [content truncated]') : '');
            } else if (att.textContent) {
              content = L(
                '[содержимое не включено: превышен лимит текста вложений]',
                '[content omitted: attachment text limit exceeded]'
              );
            } else {
              content = L(
                '[бинарное вложение: текст не извлечён; OpenCode-агенты получают такие файлы напрямую]',
                '[binary attachment: no text extracted; OpenCode agents receive such files directly]'
              );
            }
            chunks.push(`${label}\n${content}`);
          }
          bodyText = `${text || L('Прикреплённые файлы:', 'Attached files:')}\n\n${chunks.join('\n\n')}`;
        }
        if (bodyText) push('user', L(`Модератор: ${bodyText}`, `Moderator: ${bodyText}`));
      } else if (msg.role === 'agent') {
        if (msg.error || !(msg.text || '').trim()) continue;
        if (msg.key === key) push('assistant', msg.text.trim());
        else push('user', `${msg.name || otherName}: ${msg.text.trim()}`);
      }
    }
    return result;
  }

  async function streamProviderReply(key, otherKey, context, signal, onDelta, onThinking) {
    const agent = state.settings.agents[key];
    const endpoint = resolveEndpoint(agent.baseUrl);
    if (!endpoint) throw new Error(L('Не указан Base URL API.', 'API Base URL is not specified.'));
    const model = (agent.model || '').trim();
    if (!model) throw new Error(L('Не указана модель.', 'Model is not specified.'));

    const headers = { 'Content-Type': 'application/json' };
    const apiKey = (agent.apiKey || '').trim();
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const temperature = Number(agent.temperature);
    const payload = {
      model,
      messages: [
        { role: 'system', content: buildSystemPrompt(key, otherKey) },
        ...buildApiMessages(key, otherKey, context)
      ],
      temperature: Number.isFinite(temperature) ? temperature : 0.8,
      stream: true
    };

    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal
      });
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      throw new Error(
        L(
          'Не удалось связаться с API. Проверьте Base URL, соединение и CORS: запрос идёт напрямую из браузера.',
          'Could not reach the API. Check the Base URL, connection and CORS: the request goes directly from the browser.'
        )
      );
    }

    if (!response.ok) {
      let raw = '';
      try {
        raw = await response.text();
      } catch (_) {
        /* ignore */
      }
      let detail = raw.trim();
      try {
        const data = JSON.parse(raw);
        detail =
          (data && data.error && (data.error.message || data.error)) ||
          (data && (data.message || data.detail)) ||
          detail;
      } catch (_) {
        /* ignore */
      }
      if (typeof detail !== 'string') {
        try {
          detail = JSON.stringify(detail);
        } catch (_) {
          detail = String(detail);
        }
      }
      detail = detail.replace(/\s+/g, ' ').slice(0, 320);
      throw new Error(
        detail
          ? L(`API ответил ошибкой ${response.status}: ${detail}`, `API returned error ${response.status}: ${detail}`)
          : L(`API ответил ошибкой ${response.status}`, `API returned error ${response.status}`)
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    // Провайдер проигнорировал stream и вернул обычный JSON
    if (!response.body || contentType.includes('application/json')) {
      const raw = await response.text();
      let data;
      try {
        data = JSON.parse(raw);
      } catch (_) {
        throw new Error(L('API вернул некорректный JSON.', 'API returned invalid JSON.'));
      }
      if (data && data.error) {
        const msg =
          typeof data.error === 'string' ? data.error : data.error.message || JSON.stringify(data.error);
        throw new Error(String(msg).slice(0, 320));
      }
      const choice = data && data.choices && data.choices[0];
      const message = (choice && (choice.message || choice.delta)) || {};
      const reasoning = extractText(
        message.reasoning_content != null ? message.reasoning_content : message.reasoning
      );
      const text = extractText(message.content);
      if (!text && !reasoning) throw new Error(L('Модель вернула пустой ответ.', 'The model returned an empty response.'));
      if (reasoning) onThinking(reasoning);
      if (text) onDelta(text);
      return;
    }

    // Потоковый ответ (SSE)
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let gotText = false;
    let gotAnyContent = false;

    const handlePayload = (payloadText) => {
      const trimmed = payloadText.trim();
      if (!trimmed || trimmed === '[DONE]') return;
      let data;
      try {
        data = JSON.parse(trimmed);
      } catch (_) {
        return;
      }
      if (data && data.error) {
        const msg =
          typeof data.error === 'string' ? data.error : data.error.message || JSON.stringify(data.error);
        throw new Error(String(msg).slice(0, 320));
      }
      const choice = data && data.choices && data.choices[0];
      if (!choice) return;
      const delta = choice.delta || choice.message || {};
      const reasoning = extractText(
        delta.reasoning_content != null ? delta.reasoning_content : delta.reasoning
      );
      if (reasoning) {
        gotAnyContent = true;
        onThinking(reasoning);
      }
      const content = extractText(delta.content);
      if (content) {
        gotText = true;
        gotAnyContent = true;
        onDelta(content);
      }
    };

    const handleLine = (rawLine) => {
      const line = rawLine.replace(/\r$/, '');
      if (!line || line.startsWith(':')) return;
      if (line.startsWith('data:')) {
        handlePayload(line.slice(5));
        return;
      }
      const trimmed = line.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) handlePayload(trimmed);
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex;
        while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
          handleLine(buffer.slice(0, newlineIndex));
          buffer = buffer.slice(newlineIndex + 1);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
    } finally {
      try {
        reader.cancel().catch(() => {});
      } catch (_) {
        /* ignore */
      }
    }

    if (!gotText && !gotAnyContent) {
      throw new Error(L('Модель вернула пустой ответ.', 'The model returned an empty response.'));
    }
  }

  function makeDemoReply(key, context) {
    const otherKey = key === 'a' ? 'b' : 'a';
    const otherName = displayName(otherKey);
    const agentMessages = context.filter((m) => m.role === 'agent' && !m.error && (m.text || '').trim());
    const ownCount = agentMessages.filter((m) => m.key === key).length;
    const lastCtx = context[context.length - 1];
    const opening = agentMessages.length === 0;
    const humanTurn = !opening && lastCtx && lastCtx.role === 'moderator';
    const lastOther = [...agentMessages].reverse().find((m) => m.key === otherKey);
    const topicSource = context.find((m) => m.role === 'moderator');
    const texts = demoTexts();
    const topicFallback = L('тема обсуждения', 'the topic');
    const topic = shorten(topicSource ? topicSource.text : el.topic.value, 90) || topicFallback;
    const quoteSource = humanTurn ? lastCtx : lastOther || lastCtx || topicSource;
    const cleanQuote = shorten(quoteSource ? quoteSource.text : topic, 78)
      .replace(/[«»"]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.,;:!?…]+$/u, '');
    const quote = cleanQuote || topicFallback;

    const pick = (list) => list[(ownCount + (humanTurn ? 1 : 0)) % list.length];
    let template;
    if (opening) {
      template = pick(key === 'a' ? texts.openingA : texts.openingB);
    } else if (humanTurn) {
      template = pick(key === 'a' ? texts.humanA : texts.humanB);
    } else {
      template = pick(key === 'a' ? texts.replyA : texts.replyB);
    }

    let text = template
      .replaceAll('{other}', otherName)
      .replaceAll('{topic}', topic)
      .replaceAll('{quote}', quote);

    if (!opening && !humanTurn && ownCount >= 2) {
      const extras = key === 'a' ? texts.extrasA : texts.extrasB;
      text += ' ' + extras[ownCount % extras.length];
    }
    return text;
  }

  async function streamDemoReply(key, context, signal, onDelta) {
    await abortableDelay(350 + Math.random() * 450, signal);
    const text = makeDemoReply(key, context);
    const tokens = text.match(/\S+\s*/g) || [text];
    for (const token of tokens) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      onDelta(token);
      await abortableDelay(14 + Math.random() * 26, signal);
    }
  }

  async function ensureOcSession(key) {
    const agent = state.settings.agents[key];
    if (agent.provider !== 'opencode') {
      throw new Error(L('Агент не использует OpenCode.', 'This agent does not use OpenCode.'));
    }
    if (!state.opencode.available) {
      throw new Error(
        L(
          'OpenCode недоступен. Запустите start-duet.bat и приложение OpenCode.',
          'OpenCode is unavailable. Run start-duet.bat and the OpenCode app.'
        )
      );
    }
    const ocAgent = agent.ocAgent;
    if (!ocAgent) throw new Error(L('Не выбран агент OpenCode.', 'No OpenCode agent selected.'));
    const directory = (agent.ocDirectory || '').trim();
    const modelId = (agent.ocModel || '').trim();
    const modelProvider = (agent.ocModelProvider || '').trim();
    const existing = state.ocSessions[key];
    if (
      existing &&
      existing.id &&
      existing.agent === ocAgent &&
      (existing.directory || '') === directory &&
      (existing.modelId || '') === modelId &&
      (existing.modelProvider || '') === modelProvider
    ) {
      return existing;
    }
    if (existing && existing.id) deleteOcSession(existing.id);

    const topicSource = state.messages.find((message) => message.role === 'moderator');
    const titleTopic = shorten(topicSource ? topicSource.text : state.settings.topic, 46);
    const title = `${L('Дуэт', 'Duet')} · ${displayName(key)}${titleTopic ? ' · ' + titleTopic : ''}`;
    const createPayload = { agent: ocAgent, title, directory: directory || undefined };
    if (modelId && modelProvider) {
      createPayload.model = { providerID: modelProvider, id: modelId };
    }
    let data;
    try {
      data = await bridgeJson('/api/opencode/session', createPayload);
    } catch (error) {
      if (error && error.bridgeOffline) {
        throw new Error(
          L(
            'Локальный мост OpenCode недоступен. Запустите start-duet.bat из папки duet-ai-chat.',
            'The local OpenCode bridge is unavailable. Run start-duet.bat from the duet-ai-chat folder.'
          )
        );
      }
      throw error;
    }
    if (!data || !data.id) {
      throw new Error(L('OpenCode не вернул идентификатор сессии.', 'OpenCode did not return a session id.'));
    }
    const session = { id: data.id, agent: ocAgent, directory, modelId, modelProvider, seenCount: 0 };
    state.ocSessions[key] = session;
    return session;
  }

  function buildOpenCodePrompt(key, otherKey, session, contextSnapshot) {
    const en = currentLang() === 'en';
    const otherName = displayName(otherKey);
    const isInitial = session.seenCount === 0;
    const fresh = contextSnapshot.slice(session.seenCount);
    const moderatorTag = en ? '[Moderator]' : '[Модератор]';
    const lines = [];
    for (const message of fresh) {
      if (message.role === 'moderator') {
        const text = (message.text || '').trim();
        const attachments = Array.isArray(message.attachments) ? message.attachments : [];
        const attNote = attachments.length
          ? ` (${en ? 'attachments' : 'вложения'}: ${attachments
              .map((att) => att.name || (en ? 'file' : 'файл'))
              .join(', ')})`
          : '';
        if (text || attNote) {
          lines.push(`${moderatorTag}: ${text || (en ? 'attached files' : 'прикреплённые файлы')}${attNote}`);
        }
      } else if (message.role === 'agent') {
        if (message.error || !(message.text || '').trim()) continue;
        if (message.key === key) {
          if (isInitial) lines.push(`[${en ? 'You' : 'Ты'}]: ${message.text.trim()}`);
        } else {
          lines.push(`[${message.name || displayName(otherKey)}]: ${message.text.trim()}`);
        }
      }
    }
    if (en) {
      const rules =
        'You are taking part in a text discussion between two AI agents. Reply like a chat interlocutor: to the point, 2–5 sentences, without greetings or repetition. Do not write replies for the other agent. Use tools only if you really cannot answer without them.';
      if (isInitial) {
        const history = lines.length
          ? lines.join('\n\n')
          : `${moderatorTag}: ${(state.settings.topic || '').trim()}`;
        return [
          rules,
          `Your interlocutor is ${otherName}.`,
          '',
          'Dialogue history so far:',
          history,
          '',
          'Reply to the latest message and continue the discussion.'
        ].join('\n');
      }
      const update = lines.length
        ? lines.join('\n\n')
        : '(no new messages — develop your thought and move the discussion forward)';
      return [
        'New messages in the dialogue:',
        update,
        '',
        'Reply to the latest messages and continue the discussion. Do not repeat what has already been said.'
      ].join('\n');
    }
    const rules =
      'Ты участвуешь в текстовой дискуссии двух ИИ-агентов. Отвечай как собеседник в чате: по существу, 2–5 предложений, без приветствий и повторений. Не пиши реплики за собеседника. Инструменты используй только если без них действительно не обойтись.';
    if (isInitial) {
      const history = lines.length
        ? lines.join('\n\n')
        : `${moderatorTag}: ${(state.settings.topic || '').trim()}`;
      return [
        rules,
        `Твой собеседник — ${otherName}.`,
        '',
        'История диалога к этому моменту:',
        history,
        '',
        'Ответь на последнюю реплику и продолжи обсуждение.'
      ].join('\n');
    }
    const update = lines.length
      ? lines.join('\n\n')
      : '(новых реплик нет — продолжи мысль и двигай обсуждение вперёд)';
    return [
      'Новые реплики в диалоге:',
      update,
      '',
      'Ответь на последние реплики и продолжи обсуждение. Не повторяй уже сказанное.'
    ].join('\n');
  }

  function collectOpenCodeAttachmentFiles(contextSnapshot, session) {
    const fresh = contextSnapshot.slice(session.seenCount);
    const files = [];
    for (const message of fresh) {
      if (message.role !== 'moderator' || !Array.isArray(message.attachments)) continue;
      for (const att of message.attachments) {
        if (att && att.dataUrl) files.push({ uri: att.dataUrl, name: att.name || L('файл', 'file') });
      }
    }
    return files;
  }

  async function streamOpenCodeReply(key, otherKey, contextSnapshot, msg, signal, handlers) {
    const { onDelta, onThinking, onMeta, onTool, onPermission, onPermissionResolved } = handlers;
    const session = await ensureOcSession(key);
    const promptText = buildOpenCodePrompt(key, otherKey, session, contextSnapshot);
    const ocFiles = collectOpenCodeAttachmentFiles(contextSnapshot, session);
    const turnPayload = { sessionID: session.id, text: promptText };
    if (ocFiles.length) turnPayload.files = ocFiles;
    state.ocActive.add(session.id);
    let accepted = false;
    let done = false;
    let response;

    try {
      response = await bridgeFetch('/api/opencode/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(turnPayload),
        signal
      });
    } catch (error) {
      state.ocActive.delete(session.id);
      if (error && error.name === 'AbortError') throw error;
      throw new Error(
        L(
          'Не удалось подключиться к локальному мосту OpenCode. Запустите start-duet.bat из папки duet-ai-chat.',
          'Could not connect to the local OpenCode bridge. Run start-duet.bat from the duet-ai-chat folder.'
        )
      );
    }

    if (!response.ok) {
      state.ocActive.delete(session.id);
      let detail = '';
      try {
        const data = await response.json();
        detail = data && data.error ? data.error : '';
      } catch (_) {
        detail = '';
      }
      throw new Error(
        detail ||
          L(`Мост OpenCode ответил ошибкой ${response.status}`, `OpenCode bridge returned error ${response.status}`)
      );
    }

    try {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      const handleEvent = (event) => {
        if (!event || typeof event !== 'object') return;
        switch (event.type) {
          case 'accepted':
            accepted = true;
            break;
          case 'start':
            onMeta(event);
            break;
          case 'delta':
            onDelta(event.text || '');
            break;
          case 'thinking':
            onThinking(event.text || '');
            break;
          case 'tool':
            onTool(event);
            break;
          case 'permission':
            if (event.request) onPermission(event.request);
            break;
          case 'permission_resolved':
            onPermissionResolved(event.requestID);
            break;
          case 'status':
            msg.statusNote = event.message || '';
            if (msg.el && msg.el.note) {
              msg.el.note.hidden = !msg.statusNote;
              msg.el.note.textContent = msg.statusNote;
            }
            break;
          case 'done':
            done = true;
            if (!event.ok) {
              if (event.aborted) throw new DOMException('Aborted', 'AbortError');
              throw new Error(event.error || L('Ошибка выполнения в OpenCode', 'OpenCode execution error'));
            }
            break;
          default:
            break;
        }
      };

      try {
        while (true) {
          const { value, done: streamDone } = await reader.read();
          if (streamDone) break;
          buffer += decoder.decode(value, { stream: true });
          let newlineIndex;
          while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newlineIndex).replace(/\r$/, '').trim();
            buffer = buffer.slice(newlineIndex + 1);
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            let event;
            try {
              event = JSON.parse(payload);
            } catch (_) {
              continue;
            }
            handleEvent(event);
          }
        }
        buffer += decoder.decode();
        const tail = buffer.trim();
        if (tail.startsWith('data:')) {
          try {
            handleEvent(JSON.parse(tail.slice(5).trim()));
          } catch (error) {
            if (error && error.name === 'AbortError') throw error;
            if (error instanceof Error && !(error instanceof SyntaxError)) throw error;
          }
        }
        if (!done && !(signal && signal.aborted)) {
          throw new Error(
            accepted
              ? L(
                  'Соединение с мостом OpenCode прервалось до завершения ответа.',
                  'The connection to the OpenCode bridge was lost before the response finished.'
                )
              : L('Мост OpenCode не прислал ответа.', 'The OpenCode bridge sent no response.')
          );
        }
      } finally {
        try {
          reader.cancel().catch(() => {});
        } catch (_) {
          /* ignore */
        }
      }
    } finally {
      state.ocActive.delete(session.id);
      if (accepted) session.seenCount = contextSnapshot.length;
    }
  }

  async function runAgent(key, contextSnapshot, msg) {
    const agent = state.settings.agents[key];
    const otherKey = key === 'a' ? 'b' : 'a';
    const controller = new AbortController();
    state.controllers.add(controller);
    setAgentTyping(key, true);
    msg.streaming = true;
    msg.el.root.classList.add('streaming');
    const startedAt = performance.now();

    try {
      const onDelta = (chunk) => appendDelta(msg, chunk);
      const onThinking = (chunk) => appendThinking(msg, chunk);
      const onMeta = (meta) => {
        if (!meta || !msg.el || !msg.el.model) return;
        if (meta.model && meta.model.id) {
          msg.el.model.textContent = `OpenCode · ${meta.model.id}`;
          const parts = [];
          if (meta.agent) parts.push(`${L('агент', 'agent')}: ${meta.agent}`);
          if (meta.model.providerID) parts.push(`${L('провайдер', 'provider')}: ${meta.model.providerID}`);
          if (parts.length) msg.el.model.title = parts.join(' · ');
        }
      };
      if (agent.provider === 'demo') {
        await streamDemoReply(key, contextSnapshot, controller.signal, onDelta);
      } else if (agent.provider === 'opencode') {
        await streamOpenCodeReply(key, otherKey, contextSnapshot, msg, controller.signal, {
          onDelta,
          onThinking,
          onMeta,
          onTool: (event) => handleToolEvent(msg, event),
          onPermission: (request) => addPermissionBox(msg, request),
          onPermissionResolved: (requestID) => removePermissionBox(msg, requestID)
        });
      } else {
        await streamProviderReply(key, otherKey, contextSnapshot, controller.signal, onDelta, onThinking);
      }
    } catch (error) {
      if (error && error.name === 'AbortError') {
        msg.aborted = true;
      } else {
        const message = friendlyError(error);
        msg.error = message;
        state.fatalError = message;
        state.stopRequested = true;
      }
    } finally {
      state.controllers.delete(controller);
      setAgentTyping(key, false);
      msg.streaming = false;
      msg.duration = (performance.now() - startedAt) / 1000;
      finalizeMessage(msg);
    }
  }

  // ===== Экспорт =====
  function exportMarkdown() {
    if (!state.messages.length) return;
    const settings = state.settings;
    const en = currentLang() === 'en';
    const modeLabel =
      settings.mode === 'sequential' ? L('по очереди', 'sequential') : L('одновременно', 'simultaneous');
    const lines = [
      en
        ? `# Dialogue: ${shorten(settings.topic || 'untitled', 120)}`
        : `# Диалог: ${shorten(settings.topic || 'без темы', 120)}`,
      '',
      en
        ? `- Date: ${new Date().toLocaleString('en-US')}`
        : `- Дата: ${new Date().toLocaleString('ru-RU')}`,
      en ? `- Agent A: ${displayName('a')} (${agentProviderLabel('a')})` : `- Агент A: ${displayName('a')} (${agentProviderLabel('a')})`,
      en ? `- Agent B: ${displayName('b')} (${agentProviderLabel('b')})` : `- Агент B: ${displayName('b')} (${agentProviderLabel('b')})`,
      en ? `- Mode: ${modeLabel}` : `- Режим: ${modeLabel}`,
      ''
    ];

    let lastRound = 0;
    for (const msg of state.messages) {
      if (msg.round && msg.round !== lastRound) {
        lines.push(en ? `## Round ${msg.round}` : `## Раунд ${msg.round}`, '');
        lastRound = msg.round;
      }
      if (msg.role === 'moderator') {
        const label = msg.opening ? L('Тема', 'Topic') : L('Модератор', 'Moderator');
        lines.push(`**${label}:** ${msg.text}`, '');
      } else {
        let body = msg.text || '';
        if (msg.error) {
          body = `${body ? body + '\n\n' : ''}${L('Ошибка:', 'Error:')} ${msg.error}`;
        }
        if (!body) body = L('*(пустой ответ)*', '*(empty response)*');
        if (msg.aborted) body += ` ${L('*(остановлено)*', '*(stopped)*')}`;
        lines.push(`**${msg.name}:** ${body}`, '');
      }
    }

    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duet-dialog-${stamp}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(L('Диалог сохранён в Markdown.', 'Dialogue saved as Markdown.'), 'success');
  }

  // ===== Авторазмер поля ввода =====
  function autoGrow(textarea, maxHeight = 160) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  }

  // ===== Обработчики настроек =====
  function handleSidebarInput(event) {
    const target = event.target;
    if (!target || target.tagName === 'SELECT') return;
    const card = target.closest && target.closest('.agent-card');
    if (!card) return;
    const key = card.dataset.agent;
    if (!key) return;
    readCardToSettings(key);
    updateAgentVisual(key);
    saveSettings();
  }

  function handleProviderChange(card) {
    if (!card) return;
    const key = card.dataset.agent;
    const agent = state.settings.agents[key];
    const oldProvider = agent.provider;
    const get = (field) => card.querySelector(`[data-field="${field}"]`);
    const select = get('provider');
    const newProvider = PRESETS[select.value] ? select.value : 'custom';
    if (newProvider === oldProvider) return;

    const baseInput = get('baseUrl');
    const modelInput = get('model');
    const keyInput = get('apiKey');
    const nameInput = get('name');
    const ocSelect = get('ocAgent');
    const ocDirInput = get('ocDirectory');
    const saved = state.savedProviders[key] || {};

    if (oldProvider !== 'demo' && oldProvider !== 'opencode') {
      saved.provider = oldProvider;
      saved.baseUrl = baseInput.value;
      saved.model = modelInput.value;
      saved.apiKey = keyInput.value;
      state.savedProviders[key] = saved;
    } else if (oldProvider === 'opencode') {
      saved.provider = 'opencode';
      saved.ocAgent = agent.ocAgent;
      saved.ocModel = agent.ocModel;
      saved.ocModelProvider = agent.ocModelProvider;
      saved.ocDirectory = agent.ocDirectory;
      state.savedProviders[key] = saved;
    }

    if (newProvider === 'demo') {
      baseInput.value = '';
      modelInput.value = 'demo';
    } else if (newProvider === 'opencode') {
      baseInput.value = '';
      modelInput.value = '';
      let agentId = agent.ocAgent;
      if (!ocAgentInfo(agentId)) {
        agentId = saved.ocAgent && ocAgentInfo(saved.ocAgent) ? saved.ocAgent : pickDefaultOcAgent(key);
      }
      if (agentId) {
        agent.ocAgent = agentId;
        const info = ocAgentInfo(agentId);
        if (info) {
          agent.name = info.name;
          if (nameInput) nameInput.value = info.name;
        }
        if (ocSelect) ocSelect.value = agentId;
      }
      let modelId = agent.ocModel;
      let modelProvider = agent.ocModelProvider;
      if (!(modelId && modelProvider && ocModelOption(modelProvider, modelId))) {
        if (
          saved.provider === 'opencode' &&
          saved.ocModel &&
          saved.ocModelProvider &&
          ocModelOption(saved.ocModelProvider, saved.ocModel)
        ) {
          modelId = saved.ocModel;
          modelProvider = saved.ocModelProvider;
        } else {
          modelId = '';
          modelProvider = '';
        }
      }
      agent.ocModel = modelId;
      agent.ocModelProvider = modelProvider;
      const ocModelSelect = get('ocModel');
      if (ocModelSelect) ocModelSelect.value = ocModelKey(modelProvider, modelId);
      if (saved.provider === 'opencode' && saved.ocDirectory && !agent.ocDirectory) {
        agent.ocDirectory = saved.ocDirectory;
        if (ocDirInput) ocDirInput.value = saved.ocDirectory;
      }
    } else if (newProvider !== 'custom' && saved.provider === newProvider) {
      baseInput.value = saved.baseUrl || PRESETS[newProvider].baseUrl;
      modelInput.value = saved.model || PRESETS[newProvider].model;
      if (saved.apiKey) keyInput.value = saved.apiKey;
    } else if (newProvider === 'custom') {
      if (oldProvider === 'demo' || oldProvider === 'opencode') {
        baseInput.value = saved.provider === 'custom' ? saved.baseUrl || '' : '';
        modelInput.value = saved.provider === 'custom' ? saved.model || '' : '';
        if (saved.provider === 'custom' && saved.apiKey) keyInput.value = saved.apiKey;
      }
    } else {
      baseInput.value = PRESETS[newProvider].baseUrl;
      modelInput.value = PRESETS[newProvider].model;
    }

    select.value = newProvider;
    readCardToSettings(key);
    syncProviderUI(key);
    updateAgentVisual(key);
    updateOcDescription(key);
    saveSettings();
  }

  function handleOcAgentChange(card) {
    if (!card) return;
    const key = card.dataset.agent;
    const agent = state.settings.agents[key];
    const select = card.querySelector('[data-field="ocAgent"]');
    const value = select ? select.value : '';
    if (!value) return;
    agent.ocAgent = value;
    const info = ocAgentInfo(value);
    if (info) {
      agent.name = info.name;
      const nameInput = card.querySelector('[data-field="name"]');
      if (nameInput) nameInput.value = info.name;
    }
    updateAgentVisual(key);
    updateOcDescription(key);
    saveSettings();
  }

  function handleOcModelChange(card) {
    if (!card) return;
    const key = card.dataset.agent;
    if (!state.opencode.available) return;
    readCardToSettings(key);
    saveSettings();
  }

  // ===== События =====
  function bindEvents() {
    el.themeToggle.addEventListener('click', () => {
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      saveSettings();
    });

    if (el.langToggle) {
      el.langToggle.addEventListener('click', () => {
        applyLanguage(currentLang() === 'en' ? 'ru' : 'en');
      });
    }

    el.settingsToggle.addEventListener('click', () => {
      if (el.sidebar.classList.contains('open')) closeSidebar();
      else openSidebar();
    });
    el.sidebarClose.addEventListener('click', closeSidebar);
    el.sidebarBackdrop.addEventListener('click', closeSidebar);
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (isHelpOpen()) {
        closeHelp();
        return;
      }
      if (el.sidebar.classList.contains('open')) closeSidebar();
    });

    el.sidebar.addEventListener('input', handleSidebarInput);
    el.sidebar.addEventListener('change', (event) => {
      const target = event.target;
      if (target && target.matches && target.matches('select[data-field="provider"]')) {
        handleProviderChange(target.closest('.agent-card'));
      } else if (target && target.matches && target.matches('select[data-field="ocAgent"]')) {
        handleOcAgentChange(target.closest('.agent-card'));
      } else if (target && target.matches && target.matches('select[data-field="ocModel"]')) {
        handleOcModelChange(target.closest('.agent-card'));
      }
    });
    el.sidebar.addEventListener('click', (event) => {
      const toggle = event.target.closest && event.target.closest('.key-toggle');
      if (!toggle) return;
      const card = toggle.closest('.agent-card');
      const input = card.querySelector('[data-field="apiKey"]');
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      toggle.innerHTML = iconSvg(reveal ? 'eyeOff' : 'eye');
      const label = reveal ? L('Скрыть ключ', 'Hide key') : L('Показать ключ', 'Show key');
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
    });

    el.modeGroup.addEventListener('click', (event) => {
      const button = event.target.closest && event.target.closest('.seg-btn');
      if (!button || button.disabled) return;
      state.settings.mode = button.dataset.mode === 'sequential' ? 'sequential' : 'parallel';
      updateModeUI();
      saveSettings();
    });

    el.topic.addEventListener('input', () => {
      state.settings.topic = el.topic.value;
      autoGrow(el.topic, 220);
      saveSettings();
    });
    window.addEventListener('resize', () => {
      autoGrow(el.topic, 220);
      autoGrow(el.humanInput);
    });
    el.rounds.addEventListener('change', () => {
      readScenarioInputs();
      saveSettings();
    });
    el.delay.addEventListener('change', () => {
      readScenarioInputs();
      saveSettings();
    });

    el.feed.addEventListener(
      'scroll',
      () => {
        feedPinned = el.feed.scrollHeight - el.feed.scrollTop - el.feed.clientHeight < 90;
      },
      { passive: true }
    );

    el.feed.addEventListener('click', (event) => {
      const chip = event.target.closest && event.target.closest('.chip[data-topic]');
      if (!chip) return;
      if (state.status === 'running' || state.status === 'paused') return;
      el.topic.value = chip.dataset.topic;
      state.settings.topic = chip.dataset.topic;
      autoGrow(el.topic, 220);
      saveSettings();
      el.topic.focus();
    });

    el.startBtn.addEventListener('click', startDialogue);
    el.pauseBtn.addEventListener('click', () => {
      if (state.status === 'paused') {
        resumeDialogue();
      } else if (state.status === 'running' && !state.pauseRequested) {
        state.pauseRequested = true;
        updateUI();
      }
    });
    el.stopBtn.addEventListener('click', stopDialogue);
    el.clearBtn.addEventListener('click', clearConversation);
    el.exportBtn.addEventListener('click', exportMarkdown);

    el.messageForm.addEventListener('submit', submitHumanMessage);
    el.humanInput.addEventListener('input', () => autoGrow(el.humanInput));
    el.humanInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (typeof el.messageForm.requestSubmit === 'function') el.messageForm.requestSubmit();
        else el.messageForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    });

    el.ocRetry.addEventListener('click', () => {
      refreshOpenCode({ fromRetry: true });
    });

    // Окно с инструкцией
    el.helpBtn.addEventListener('click', openHelp);
    el.helpClose.addEventListener('click', closeHelp);
    el.helpModal.addEventListener('click', (event) => {
      if (event.target === el.helpModal) closeHelp();
    });

    // Вложения: тема, сообщение модератора, drag&drop, вставка из буфера
    if (el.topicAttachBtn) {
      el.topicAttachBtn.addEventListener('click', () => {
        if (!el.topicAttachBtn.disabled) el.topicFileInput.click();
      });
    }
    if (el.topicFileInput) {
      el.topicFileInput.addEventListener('change', async () => {
        await addFilesToQueue('topic', el.topicFileInput.files);
        el.topicFileInput.value = '';
      });
    }
    if (el.attachBtn) {
      el.attachBtn.addEventListener('click', () => {
        if (!el.attachBtn.disabled) el.humanFileInput.click();
      });
    }
    if (el.humanFileInput) {
      el.humanFileInput.addEventListener('change', async () => {
        await addFilesToQueue('human', el.humanFileInput.files);
        el.humanFileInput.value = '';
      });
    }
    if (el.topicFiles) {
      el.topicFiles.addEventListener('click', (event) => {
        const button = event.target.closest && event.target.closest('.file-remove');
        if (button) removeAttachment('topic', button.dataset.id);
      });
    }
    if (el.humanFiles) {
      el.humanFiles.addEventListener('click', (event) => {
        const button = event.target.closest && event.target.closest('.file-remove');
        if (button) removeAttachment('human', button.dataset.id);
      });
    }
    if (el.humanInput) {
      el.humanInput.addEventListener('paste', async (event) => {
        const files = event.clipboardData && event.clipboardData.files;
        if (files && files.length && state.status !== 'running') {
          event.preventDefault();
          await addFilesToQueue('human', files);
        }
      });
    }
    if (el.chatArea) {
      el.chatArea.addEventListener('dragenter', (event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        if (state.status === 'running') return;
        dragDepth += 1;
        el.dropOverlay.classList.add('show');
      });
      el.chatArea.addEventListener('dragover', (event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = state.status === 'running' ? 'none' : 'copy';
      });
      el.chatArea.addEventListener('dragleave', (event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) el.dropOverlay.classList.remove('show');
      });
      el.chatArea.addEventListener('drop', async (event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth = 0;
        el.dropOverlay.classList.remove('show');
        if (state.status === 'running') {
          showToast(
            L(
              'Дождитесь ответа агентов или нажмите «Стоп», чтобы прикрепить файлы.',
              'Wait for the agents to finish or press “Stop” before attaching files.'
            ),
            'error'
          );
          return;
        }
        await addFilesToQueue('human', event.dataTransfer.files);
      });
    }

    window.addEventListener('pagehide', () => {
      const activeSessions = Array.from(state.ocActive || []);
      activeSessions.forEach((sessionID) => postBridgeKeepalive('/api/opencode/interrupt', { sessionID }));
      for (const key of AGENT_KEYS) {
        const session = state.ocSessions && state.ocSessions[key];
        if (session && session.id) postBridgeKeepalive('/api/opencode/session/delete', { sessionID: session.id });
      }
    });
  }

  // ===== Инициализация =====
  function init() {
    const preferredTheme =
      state.settings.theme ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    applyTheme(preferredTheme);
    applySettingsToInputs();
    applyLanguage(state.settings.lang || DEFAULT_LANG, { skipSave: true, beforeInit: true });
    autoGrow(el.topic, 220);
    autoGrow(el.humanInput);
    bindEvents();
    updateUI();
    refreshOpenCode({ firstRun: true });
  }

  init();
})();
