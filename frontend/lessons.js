const alphabetSource = {
  sourceUrl: "https://github.com/RealSign62/RealSign-Indian-Sign-Language-Dataset",
  sourceLabel: "RealSign ISL alphabet dataset · CC0 1.0",
};

const dictionarySource = {
  sourceUrl: "https://huggingface.co/datasets/silentone0725/Indian_Sign_Language_Data.gov_Rencoded",
  sourceLabel: "ISLRTC dictionary videos · MIT-licensed mirror",
};

const letters = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => ({
  id: `letter-${letter.toLowerCase()}`,
  word: letter,
  category: "Alphabet",
  chart: "alphabet",
  media: `media/alphabet/${letter}.jpg`,
  tip: "ISL fingerspelling letter. Hold the handshape shown in the photo.",
  ...alphabetSource,
}));

const numberValues = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 30, 50, 60, 70, 100,
];

const numbers = numberValues.map((number) => ({
  id: `number-${number}`,
  word: String(number),
  category: "Numbers",
  chart: "numbers",
  media: `media/numbers/${number}.gif`,
  tip: "Watch the full sign animation, including its number label.",
  ...dictionarySource,
}));

const everydaySigns = [
  ["hello", "Hello"],
  ["good-morning", "Good morning"],
  ["sorry", "Sorry"],
  ["thank-you", "Thank you"],
  ["welcome", "Welcome"],
  ["please", "Please"],
  ["i-me", "I / Me"],
  ["love", "Love"],
  ["you", "You"],
].map(([id, word]) => ({
  id,
  word,
  category: "Everyday signs",
  chart: "phrases",
  media: `media/phrases/${id}.gif`,
  tip: "Watch the dictionary demonstration. Some signs have regional variants.",
  ...dictionarySource,
}));

const conversationSigns = [
  ["help", "Help"],
  ["i-dont-understand", "I don't understand"],
  ["again-repeat", "Again / Repeat"],
  ["my-name-is", "My name is"],
  ["nice-to-meet-you", "Nice to meet you"],
  ["welcome-reply", "Welcome (reply to thank-you)"],
  ["what-is-your-name", "What is your name?"],
].map(([id, word]) => ({
  id,
  word,
  category: "Conversation phrases",
  chart: "phrases",
  media: `media/phrases/${id}.gif`,
  tip: "This complete phrase is shown in the dictionary video. Watch the signer’s hands, face, and movement.",
  ...dictionarySource,
}));

export const LESSONS = [...letters, ...numbers, ...everydaySigns, ...conversationSigns];
