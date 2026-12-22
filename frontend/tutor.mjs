const STOP_WORDS = new Set([
  "a", "about", "an", "and", "are", "as", "at", "be", "can", "could", "do", "does",
  "for", "from", "how", "i", "if", "in", "is", "it", "me", "of", "on", "or", "please",
  "should", "so", "t", "that", "the", "this", "to", "was", "what", "when", "where",
  "which", "who", "with", "would", "you", "your", "learn", "lesson", "lessons", "say",
  "show", "sign", "signs", "teach", "teaching",
]);

const QUERY_EXPANSIONS = {
  again: "repeat another time",
  confused: "understand unclear",
  gratitude: "thank thanks",
  greet: "hello greeting",
  greeting: "hello greet",
  grateful: "thank thanks",
  help: "assistance support",
  hi: "hello greeting",
  introduce: "introduction myself name",
  introduction: "introduce myself name",
  morning: "good day greeting",
  myself: "introduce introduction name",
  repeat: "again another time",
  thanks: "thank gratitude",
  understand: "confused unclear",
};

const LESSON_ALIASES = {
  "again-repeat": "repeat say again another time",
  "good-morning": "morning greeting greet",
  "hello": "hi greeting greet",
  "help": "assistance support need",
  "i-dont-understand": "confused unclear did not follow",
  "i-me": "myself self identity",
  "my-name-is": "introduce introduction myself self name",
  "nice-to-meet-you": "pleased introduction meeting greeting",
  "sorry": "apology apologize",
  "thank-you": "thanks gratitude grateful",
  "what-is-your-name": "ask name introduce yourself who are you",
  "welcome-reply": "you are welcome reply gratitude thanks",
};

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen", "twenty", "twenty one",
];

function tokens(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !STOP_WORDS.has(token));
}

function queryTokens(text) {
  const words = tokens(text);
  const expanded = [...words];
  for (const word of words) {
    if (QUERY_EXPANSIONS[word]) expanded.push(...tokens(QUERY_EXPANSIONS[word]));
    const number = NUMBER_WORDS.indexOf(word);
    if (number >= 0) expanded.push(String(number));
  }
  return expanded;
}

function vectorize(words, documentFrequencies, documentCount) {
  const frequencies = new Map();
  for (const word of words) frequencies.set(word, (frequencies.get(word) || 0) + 1);
  const vector = new Map();
  let lengthSquared = 0;
  for (const [word, frequency] of frequencies) {
    const documentFrequency = documentFrequencies.get(word) || 0;
    const inverseDocumentFrequency = Math.log((documentCount + 1) / (documentFrequency + 1)) + 1;
    const weight = (1 + Math.log(frequency)) * inverseDocumentFrequency;
    vector.set(word, weight);
    lengthSquared += weight * weight;
  }
  const length = Math.sqrt(lengthSquared);
  if (length) {
    for (const [word, weight] of vector) vector.set(word, weight / length);
  }
  return vector;
}

function similarity(left, right) {
  let score = 0;
  for (const [word, weight] of left) score += weight * (right.get(word) || 0);
  return score;
}

function chartName(lesson) {
  if (lesson.chart === "alphabet") return "A–Z fingerspelling";
  if (lesson.chart === "numbers") return "numbers";
  return "phrases";
}

function lessonDocument(lesson) {
  const alias = LESSON_ALIASES[lesson.id] || "";
  const numberAlias = lesson.chart === "numbers"
    ? NUMBER_WORDS[Number(lesson.word)] || ""
    : "";
  return {
    id: lesson.id,
    kind: "lesson",
    lesson,
    text: `${lesson.word} ${lesson.category} ${lesson.chart} ${lesson.tip} ${lesson.sourceLabel} ${alias} ${numberAlias}`,
  };
}

function conversationDocuments(conversations, lessonsById) {
  return conversations.flatMap((conversation) =>
    conversation.turns.map((turn, index) => {
      const relatedLessons = [turn.partnerSign, turn.correct, ...(turn.options || [])]
        .map((id) => lessonsById.get(id))
        .filter(Boolean);
      return {
        id: `${conversation.id}-${index}`,
        kind: "conversation",
        conversation,
        turn,
        relatedLessons,
        text: [
          conversation.title,
          conversation.summary,
          turn.prompt,
          turn.feedback,
          ...relatedLessons.map((lesson) => `${lesson.word} ${lesson.category}`),
        ].join(" "),
      };
    }),
  );
}

function answerFor(document) {
  if (document.kind === "lesson") {
    const lesson = document.lesson;
    const visual = lesson.chart === "alphabet" ? "photo" : "dictionary animation";
    return {
      id: document.id,
      kind: document.kind,
      text: `The built-in ${chartName(lesson)} lesson includes “${lesson.word}”. ${lesson.tip} Open Learn and select “${lesson.word}” to view its ${visual}. I only use SignPal’s supplied lesson content; follow the source demonstration for the movement.`,
      sourceUrl: lesson.sourceUrl,
      sourceLabel: lesson.sourceLabel,
    };
  }

  const correctLesson = document.relatedLessons.find(
    (lesson) => lesson.id === document.turn.correct,
  );
  const phrase = correctLesson ? `“${correctLesson.word}”` : "the matching built-in phrase";
  return {
    id: document.id,
    kind: document.kind,
    text: `In “${document.conversation.title}”: ${document.turn.prompt} The built-in answer is ${phrase}. ${document.turn.feedback} These examples practise turn-taking; they are not a complete ISL grammar course.`,
    sourceUrl: correctLesson?.sourceUrl,
    sourceLabel: correctLesson?.sourceLabel,
  };
}

const NO_MATCH = {
  id: null,
  kind: "fallback",
  text: "I can only teach material already included in SignPal, so I won't guess a sign. Try asking about an A–Z letter, an available number, a greeting, an introduction, thanking someone, asking them to repeat, or requesting help.",
};

export function createLocalTutor(lessons, conversations) {
  const lessonsById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  const documents = [
    ...lessons.map(lessonDocument),
    ...conversationDocuments(conversations, lessonsById),
  ];
  const documentFrequencies = new Map();
  for (const document of documents) {
    for (const word of new Set(tokens(document.text))) {
      documentFrequencies.set(word, (documentFrequencies.get(word) || 0) + 1);
    }
  }
  const vectors = documents.map((document) =>
    vectorize(tokens(document.text), documentFrequencies, documents.length),
  );

  return {
    reply(question) {
      const letterMatch = String(question).match(
        /^\s*(?:letter\s+|fingerspell(?:ing)?\s+|alphabet\s+)?([a-z])\s*$/i,
      );
      if (letterMatch) {
        const lesson = lessons.find(
          (item) => item.chart === "alphabet" && item.word.toUpperCase() === letterMatch[1].toUpperCase(),
        );
        if (lesson) return answerFor(lessonDocument(lesson));
      }

      const bestMatch = String(question).match(/\b([0-9]+)\b/);
      if (bestMatch) {
        const lesson = lessons.find(
          (item) => item.chart === "numbers" && item.word === bestMatch[1],
        );
        if (lesson) return answerFor(lessonDocument(lesson));
        return NO_MATCH;
      }

      const query = vectorize(queryTokens(question), documentFrequencies, documents.length);
      if (!query.size) return NO_MATCH;

      let bestIndex = -1;
      let bestScore = 0;
      for (let index = 0; index < vectors.length; index += 1) {
        const score = similarity(query, vectors[index]);
        if (score > bestScore) {
          bestIndex = index;
          bestScore = score;
        }
      }
      return bestIndex >= 0 && bestScore >= 0.1
        ? answerFor(documents[bestIndex])
        : NO_MATCH;
    },
  };
}
