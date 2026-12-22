# SignPal: learn Indian Sign Language with your camera

```
isl-learn/
├── backend/app.py            Flask server: local sign-model inference
├── frontend/
│   ├── index.html            page layout
│   ├── style.css             look and feel
│   ├── app.js                lessons, practice, quiz, tutor chat, XP
│   ├── camera.js             webcam + local MediaPipe hand-landmark capture
│   ├── lessons.js            the list of signs you teach
│   ├── conversations.js       guided, turn-by-turn practice scenarios
│   └── media/                your sign images or clips
├── ml/
│   ├── features.py           turns hand points into numbers (shared by train + server)
│   ├── extract_keypoints.py  labeled videos -> hand keypoints
│   └── train.py              trains the recogniser
├── data/                     local samples and generated training data (gitignored)
├── requirements.txt
```

## Setup (Python 3.11 recommended)
1. `py -3.11 -m venv venv311`, then activate it (`venv311\Scripts\activate` on Windows, `source venv311/bin/activate` on Mac/Linux)
2. `pip install -r requirements.txt`
3. Run `python backend/app.py`, then open http://localhost:5000

## Publish as a website

SignPal is a browser-based web app; `localhost` means it is only running on your own computer. It can be hosted on Render using the included `render.yaml` and a `*.onrender.com` address. Render's free web services may sleep when idle and take about a minute to wake, so this is for a demo rather than always-on production.

To publish, push the source to GitHub, connect that repository to Render, and create a Blueprint from `render.yaml`. The dataset archive stays out of the repository. A custom address such as `www.signpal.com` requires registering a domain; it is not included with the free hosting address.

When hosted publicly, camera video remains in the browser, but the extracted hand landmarks are sent to the hosted server for recognition. The page discloses this before camera use. No public deployment or domain has been created from this workspace.

## Good to know
- Camera practice captures hand landmarks in the browser and sends only those coordinates to the SignPal Flask server; it does not upload camera video or call an AI provider. Camera tracking works without an API key.
- The optional fingerspelling typer uses a separate local A–Z landmark model. To train it, download the [RealSign ISL alphabet dataset](https://github.com/RealSign62/RealSign-Indian-Sign-Language-Dataset) (CC0 1.0; its archive is about 657 MB) as `data/realsign-dataset.zip`, then run `python ml/train_letters.py`. The script uses the dataset's training split, selects a confidence threshold on its validation split, and checks accepted-letter precision on its held-out test split before saving `ml/letter_model.joblib`. The first CPU run can take a while; it caches extracted landmarks in `data/letter-keypoints.npz` for later runs. Restart Flask after training to load the model.
- The typer sends only current hand landmarks to the Flask server. It waits for a stable, high-confidence letter and requires the hand to be lifted before it types the next letter; spaces, backspace, and clear are manual controls. If the letter model is missing or fails its test quality gate, typing stays disabled instead of guessing.
- Tutor chat runs in the browser and uses TF-IDF retrieval over the included lesson and guided-conversation content. It does not generate new instruction or use an external AI service; if there is no relevant lesson, it says so rather than guessing.
- RealSign contains images from four signers. Its held-out test score is not a guarantee of accuracy for new signers, camera setups, or all ISL variants. Treat typing as experimental and review the output.
- General sign predictions use a different trained `ml/model.joblib` file. The existing video-based trainer expects labeled clips; the A–Z image classifier does not train that vocabulary model.
- The trainer expects videos grouped in labeled class folders. It produces `data/keypoints.npz`; run `python ml/train.py` to build `ml/model.joblib`, then restart the Flask server to load it. Do not treat results as valid until the training set includes enough varied examples and has been evaluated on signers excluded from training.
- The landmark-based trainer is for isolated signs, not full ISL conversation translation. Do not treat experimental model scores as reliable confidence; verify signs with ISLRTC or a Deaf teacher.
- Training videos and learned data are not uploaded automatically. Collect and review appropriately licensed, labeled examples before training. The public ISLRTC dictionary mirror is about 75 GB and mainly contains isolated demonstrations, so it is not downloaded wholesale or sufficient by itself for fluent conversation recognition.
- The Learn charts use A–Z fingerspelling photos from the [RealSign ISL alphabet dataset](https://github.com/RealSign62/RealSign-Indian-Sign-Language-Dataset), released under CC0 1.0.
- Animated number and vocabulary clips are derived from the [ISLRTC dictionary video mirror](https://huggingface.co/datasets/silentone0725/Indian_Sign_Language_Data.gov_Rencoded), whose dataset card declares an MIT license and identifies the [Government of India dictionary source](https://www.data.gov.in/resource/indian-sign-language-dictionary-till-january-2024). The available number clips cover 0–21, 30, 50, 60, 70, and 100; they do not teach every number from 10 to 100. “I / Me”, “Love”, and “You” are separate entries, not a verified phrase sequence.
- Learn includes a self-contained conversation starter with sourced clips for greetings, introductions, a reply to thanks, and conversation repair. These are exact phrase/entry demonstrations from the dictionary mirror; scenario choices practise turn-taking but are not a complete ISL grammar course. The user's name for fingerspelling is kept in the browser and is not sent to an API.
- Verify signs with ISLRTC or a Deaf teacher before relying on them as instruction.
