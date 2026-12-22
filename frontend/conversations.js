export const CONVERSATIONS = [
  {
    id: "first-meeting",
    title: "Meet someone",
    summary: "Greet someone, ask their name, and introduce yourself.",
    level: "Start here",
    turns: [
      {
        partnerSign: "hello",
        prompt: "They greet you with “Hello.” Choose a matching greeting.",
        correct: "hello",
        options: ["hello", "thank-you", "please"],
        feedback: "You returned the greeting with the same dictionary phrase.",
      },
      {
        partnerSign: "what-is-your-name",
        prompt: "They ask your name. Choose the phrase to introduce yourself.",
        correct: "my-name-is",
        options: ["my-name-is", "nice-to-meet-you", "help"],
        spellName: true,
        feedback: "Now add your name by fingerspelling it with the A–Z handshape cards.",
      },
    ],
  },
  {
    id: "thanks",
    title: "A polite exchange",
    summary: "Recognize a thank-you and choose its dictionary reply.",
    level: "Conversation 2",
    turns: [
      {
        partnerSign: "thank-you",
        prompt: "Someone signs “Thank you.” Choose the dictionary phrase specifically labeled as a reply.",
        correct: "welcome-reply",
        options: ["welcome-reply", "hello", "sorry"],
        feedback: "This dictionary entry is labeled as a reply to thanks.",
      },
    ],
  },
  {
    id: "repair",
    title: "When you miss a sign",
    summary: "Practise asking someone to repeat, saying you don't understand, and asking for help.",
    level: "Conversation 3",
    turns: [
      {
        prompt: "You missed what the other person signed. Choose the phrase that asks them to repeat it.",
        correct: "again-repeat",
        options: ["again-repeat", "thank-you", "good-morning"],
        feedback: "The dictionary entry “Again / Repeat” gives you a way to ask for another try.",
      },
      {
        prompt: "They repeat the sign, but you still don't understand. Which phrase tells them that?",
        correct: "i-dont-understand",
        options: ["i-dont-understand", "nice-to-meet-you", "please"],
        feedback: "This is a complete dictionary phrase, not a word-by-word sentence assembled by the app.",
      },
      {
        prompt: "You need assistance to continue the conversation. Choose a useful phrase.",
        correct: "help",
        options: ["help", "welcome-reply", "sorry"],
        feedback: "You practised a simple way to ask for help.",
      },
    ],
  },
];
