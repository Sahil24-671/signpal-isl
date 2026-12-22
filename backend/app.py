"""SignPal server: serves the website, local sign checks, and tutor-provider failover."""
import logging
import os
import sys
from pathlib import Path

import joblib
import numpy as np
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.features import FRAME_DIM, frame_vec, sequence_features

load_dotenv(ROOT / ".env")

app = Flask(__name__, static_folder=str(ROOT / "frontend"), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024

logging.basicConfig(level=logging.INFO)

MODEL_PATH = ROOT / "ml" / "model.joblib"
sign_model = joblib.load(MODEL_PATH) if MODEL_PATH.is_file() else None
LETTER_MODEL_PATH = ROOT / "ml" / "letter_model.joblib"
letter_model = joblib.load(LETTER_MODEL_PATH) if LETTER_MODEL_PATH.is_file() else None

ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-haiku-5-5")
anthropic_client = None
anthropic_client_error = None
if os.getenv("ANTHROPIC_API_KEY"):
    try:
        from anthropic import Anthropic
    except ImportError as error:
        anthropic_client_error = error
        logging.error(
            "Anthropic SDK could not load; tutor will use its next configured provider: %s",
            error,
        )
    else:
        anthropic_client = Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"], max_retries=0)

OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-6-luna")
openai_client = None
openai_client_error = None
if os.getenv("OPENAI_API_KEY"):
    try:
        from openai import OpenAI
    except ImportError as error:
        openai_client_error = error
        logging.error(
            "OpenAI SDK could not load; tutor provider is unavailable: %s",
            error,
        )
    else:
        openai_client = OpenAI(api_key=os.environ["OPENAI_API_KEY"], max_retries=0)

SYSTEM = (
    "You are SignPal, a friendly, patient tutor helping a learner practise Indian Sign "
    "Language (ISL). The learner may be a child, so use short, simple, encouraging "
    "sentences and at most one emoji. Never invent how a sign is made; if you are not "
    "sure, say so and suggest the official ISLRTC dictionary or a Deaf teacher. Mention "
    "that ISL varies by region when it matters. When given a recogniser result, explain "
    "it kindly and give ONE concrete thing to try. The recogniser is experimental and can "
    "be wrong, so never blame the learner. Keep replies under 80 words."
)


@app.get("/")
def home():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/api/model-status")
def model_status():
    return jsonify(available=sign_model is not None)


@app.get("/api/letter-model-status")
def letter_model_status():
    if not isinstance(letter_model, dict):
        return jsonify(available=False)
    return jsonify(
        available=True,
        classes=letter_model.get("classes", []),
        confidence_threshold=letter_model.get("confidence_threshold"),
        test_accuracy=letter_model.get("test_accuracy"),
        test_coverage=letter_model.get("test_coverage"),
        test_accepted_precision=letter_model.get("test_accepted_precision"),
    )


@app.post("/api/predict-letter")
def predict_letter():
    if not isinstance(letter_model, dict):
        return jsonify(error="No validated local ISL letter model is installed yet."), 503
    if not request.is_json:
        return jsonify(error="Send the tracked hand landmarks as JSON."), 415
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="The tracked hand data is invalid."), 400

    try:
        hands = validate_landmark_hands(payload.get("hands"))
    except ValueError as error:
        return jsonify(error=str(error)), 400
    if not hands:
        return jsonify(error="Keep your signing hand clearly in view."), 422

    try:
        model = letter_model["model"]
        features = frame_vec(hands).reshape(1, -1)
        if features.shape != (1, FRAME_DIM):
            raise ValueError("The hand landmarks do not match the letter model.")
        probabilities = np.asarray(model.predict_proba(features), dtype=np.float64)
        classes = np.asarray(model.classes_)
        if (
            probabilities.shape != (1, len(classes))
            or not len(classes)
            or not np.isfinite(probabilities).all()
        ):
            raise ValueError("The letter model returned invalid prediction scores.")
        best = int(np.argmax(probabilities[0]))
        confidence = float(np.clip(probabilities[0, best], 0.0, 1.0))
        threshold = float(letter_model["confidence_threshold"])
        letter = str(classes[best]).strip().upper()
        if len(letter) != 1 or letter not in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
            raise ValueError("The local letter model returned an unknown class.")
        if not 0 <= threshold <= 1:
            raise ValueError("The local letter model has an invalid confidence threshold.")
    except (KeyError, AttributeError, TypeError, ValueError):
        logging.exception("Local ISL letter inference failed")
        return jsonify(error="The local letter model could not analyze these landmarks."), 500

    return jsonify(
        letter=letter,
        confidence=confidence,
        accepted=confidence >= threshold,
    )


@app.post("/api/predict")
def predict():
    if sign_model is None:
        return jsonify(error="No local sign model is trained yet. Camera tracking still works."), 503
    if not request.is_json:
        return jsonify(error="Send the camera landmarks as JSON."), 415
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="The camera landmark data is invalid."), 400

    try:
        frames = validate_landmark_frames(payload.get("frames"))
    except ValueError as error:
        return jsonify(error=str(error)), 400
    if sum(bool(frame) for frame in frames) < 3:
        return jsonify(error="Keep at least one hand in view while signing."), 422

    try:
        features = sequence_features(frames).reshape(1, -1)
        probabilities = np.asarray(sign_model.predict_proba(features), dtype=np.float64)
        classes = np.asarray(sign_model.classes_)
        if (
            probabilities.shape != (1, len(classes))
            or not len(classes)
            or not np.isfinite(probabilities).all()
        ):
            raise ValueError("The trained model returned invalid prediction scores.")
        best = int(np.argmax(probabilities[0]))
        label = str(classes[best]).strip()[:80]
        score = float(np.clip(probabilities[0, best], 0.0, 1.0))
    except (AttributeError, TypeError, ValueError):
        logging.exception("Local ISL model inference failed")
        return jsonify(error="The local sign model could not analyze these landmarks."), 500

    return jsonify(
        top=[{"label": label, "confidence": score}],
        note="Experimental model score; it is not a calibrated measure of correctness.",
    )


def validate_landmark_frames(raw_frames):
    if not isinstance(raw_frames, list) or not 3 <= len(raw_frames) <= 120:
        raise ValueError("Capture between 3 and 120 camera frames before checking a sign.")

    frames = []
    for frame in raw_frames:
        frames.append(validate_landmark_hands(frame))
    return frames


def validate_landmark_hands(raw_hands):
    if not isinstance(raw_hands, list) or len(raw_hands) > 2:
        raise ValueError("Camera data must contain at most two hands.")
    hands = []
    for hand in raw_hands:
        if not isinstance(hand, list) or len(hand) != 21:
            raise ValueError("Each detected hand must contain 21 landmarks.")
        points = []
        for point in hand:
            if not isinstance(point, list) or len(point) < 2:
                raise ValueError("Each hand landmark must contain x and y coordinates.")
            try:
                x, y = float(point[0]), float(point[1])
            except (TypeError, ValueError) as error:
                raise ValueError("Hand landmark coordinates must be numbers.") from error
            if not np.isfinite([x, y]).all() or not (-1 <= x <= 2 and -1 <= y <= 2):
                raise ValueError("Hand landmark coordinates are outside the supported range.")
            points.append([x, y])
        hands.append(points)
    return hands


def clean_messages(raw):
    msgs = []
    for m in (raw or [])[-10:]:
        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str):
            msgs.append({"role": m["role"], "content": m["content"][:1000]})
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    return msgs


def generate_anthropic_reply(messages):
    response = anthropic_client.messages.create(
        model=ANTHROPIC_MODEL,
        max_tokens=300,
        system=SYSTEM,
        messages=messages,
    )
    return "".join(
        block.text for block in response.content
        if getattr(block, "type", None) == "text"
    ).strip()


def generate_openai_reply(messages):
    response = openai_client.responses.create(
        model=OPENAI_MODEL,
        instructions=SYSTEM,
        input=messages,
        max_output_tokens=300,
    )
    return (response.output_text or "").strip()


def provider_status_code(error):
    for attribute in ("status_code", "status"):
        value = getattr(error, attribute, None)
        if value is not None:
            try:
                return int(value)
            except (TypeError, ValueError):
                continue
    return None


def can_fail_over(error):
    status_code = provider_status_code(error)
    if status_code in {408, 409, 425, 429, 500, 502, 503, 504, 529}:
        return True
    if status_code in {401, 403}:
        return True
    error_name = type(error).__name__.lower()
    return "timeout" in error_name or "connection" in error_name


@app.post("/api/tutor")
def tutor():
    msgs = clean_messages((request.get_json(silent=True) or {}).get("messages"))
    if not msgs:
        return jsonify(error="Send a message first."), 400
    provider_failures = []
    if os.getenv("ANTHROPIC_API_KEY") and anthropic_client is None:
        provider_failures.append("Anthropic SDK failed to load; check the server log")
    if os.getenv("OPENAI_API_KEY") and openai_client is None:
        provider_failures.append("OpenAI SDK failed to load; check the server log")

    providers = []
    if anthropic_client is not None:
        providers.append(("Anthropic", generate_anthropic_reply))
    if openai_client is not None:
        providers.append(("OpenAI", generate_openai_reply))
    if not providers:
        if provider_failures:
            return jsonify(error="No tutor providers are available: " + "; ".join(provider_failures)), 503
        return jsonify(
            error="Add ANTHROPIC_API_KEY and/or OPENAI_API_KEY to .env, then restart the server."
        ), 503

    for provider_name, generate_reply in providers:
        try:
            reply = generate_reply(msgs)
            if not reply:
                raise ValueError(f"{provider_name} returned an empty tutor response.")
            return jsonify(reply=reply)
        except Exception as error:
            status_code = provider_status_code(error)
            if can_fail_over(error):
                logging.warning(
                    "%s tutor provider unavailable (status=%s); trying the next provider",
                    provider_name,
                    status_code,
                    exc_info=True,
                )
                if status_code == 429:
                    reason = "rate-limited or out of API credits"
                elif status_code in {503, 529}:
                    reason = "temporarily overloaded"
                elif "timeout" in type(error).__name__.lower():
                    reason = "request timed out"
                elif "connection" in type(error).__name__.lower():
                    reason = "connection failed"
                else:
                    reason = "temporarily unavailable"
                provider_failures.append(f"{provider_name}: {reason}")
                continue
            logging.exception("%s tutor provider request failed", provider_name)
            return jsonify(
                error=f"{provider_name} tutor request failed. Check its API key and configured model."
            ), 502

    return jsonify(error="Tutor providers unavailable: " + "; ".join(provider_failures)), 503


if __name__ == "__main__":
    app.run(debug=True, port=5000)
